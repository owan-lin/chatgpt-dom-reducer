console.log("[popup] loaded");

const toggleBtn = document.getElementById("toggleBtn");
const restoreBtn = document.getElementById("restoreBtn");
const saveSettingsBtn = document.getElementById("saveSettingsBtn");
const replaceDistanceInput = document.getElementById("replaceDistanceInput");
const statusText = document.getElementById("statusText");

function renderEnabled(enabled) {
  if (enabled) {
    toggleBtn.textContent = "当前：已开启（点击关闭）";
    toggleBtn.classList.remove("off");
  } else {
    toggleBtn.textContent = "当前：已关闭（点击开启）";
    toggleBtn.classList.add("off");
  }
}

function renderStatus(text) {
  statusText.textContent = text;
}

chrome.storage.local.get(["extEnabled", "replaceDistanceScreens"], (result) => {
  const enabled = result.extEnabled !== false;
  const replaceDistanceScreens =
    typeof result.replaceDistanceScreens === "number"
      ? result.replaceDistanceScreens
      : 1.5;

  renderEnabled(enabled);
  replaceDistanceInput.value = String(replaceDistanceScreens);
  renderStatus(`当前替换距离：${replaceDistanceScreens} 屏`);
});

toggleBtn.addEventListener("click", () => {
  chrome.storage.local.get(["extEnabled"], (result) => {
    const current = result.extEnabled !== false;
    const next = !current;

    chrome.storage.local.set({ extEnabled: next }, () => {
      renderEnabled(next);
      renderStatus(next ? "占位化功能已开启" : "占位化功能已关闭");
    });
  });
});

restoreBtn.addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({
    active: true,
    currentWindow: true,
  });

  if (!tab || !tab.id) {
    console.warn("[popup] 没找到当前标签页");
    return;
  }

  chrome.tabs.sendMessage(tab.id, { type: "RESTORE_ALL_MESSAGES" }, (response) => {
    if (chrome.runtime.lastError) {
      console.warn("[popup] sendMessage error =", chrome.runtime.lastError.message);
      renderStatus("恢复失败：未连接到页面");
      return;
    }

    renderStatus(`已恢复 ${response?.restoredCount ?? 0} 条消息`);
  });
});

saveSettingsBtn.addEventListener("click", async () => {
  const raw = Number(replaceDistanceInput.value);

  if (!Number.isFinite(raw) || raw < 0.5 || raw > 5) {
    renderStatus("参数无效：请输入 0.5 到 5 之间的数字");
    return;
  }

  const value = Number(raw.toFixed(1));

  chrome.storage.local.set(
    { replaceDistanceScreens: value },
    async () => {
      renderStatus(`参数已保存：${value} 屏`);

      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });

      if (!tab || !tab.id) {
        return;
      }

      chrome.tabs.sendMessage(tab.id, { type: "SETTINGS_UPDATED" }, () => {
        if (chrome.runtime.lastError) {
          console.warn("[popup] SETTINGS_UPDATED sendMessage error =", chrome.runtime.lastError.message);
        }
      });
    }
  );
});