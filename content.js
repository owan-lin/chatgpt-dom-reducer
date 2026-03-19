let EXTENSION_ENABLED = true;
const EXTENSION_SETTINGS = {
  replaceDistanceScreens: 1.5,
  restoreDistanceScreens: 0.6,
};

function getReplaceBufferPx() {
  return window.innerHeight * EXTENSION_SETTINGS.replaceDistanceScreens;
}

function getRestoreBufferPx() {
  return window.innerHeight * EXTENSION_SETTINGS.restoreDistanceScreens;
}

console.log("[ChatGPT DOM Reducer] content script loaded");

console.log("[ChatGPT DOM Reducer] content script loaded");

// ========================================
// 基础侦察与存储
// ========================================

function getMessageCandidates() {
  const selectors = [
    "article",
    '[data-message-author-role]',
    "main article",
    "div[data-testid*='conversation'] article",
  ];

  const all = [];

  selectors.forEach((selector) => {
    const found = Array.from(document.querySelectorAll(selector));
    found.forEach((el) => {
      if (!all.includes(el)) {
        all.push(el);
      }
    });
  });

  return all;
}

function filterRealMessages(elements) {
  return elements.filter((el) => {
    const text = (el.innerText || "").trim();
    const rect = el.getBoundingClientRect();

    return text.length > 20 && rect.height > 40 && rect.width > 100;
  });
}

function markMessages(messages) {
  messages.forEach((el, index) => {
    el.dataset.extMessage = "1";
    el.dataset.extIndex = String(index);
    el.style.outline = "2px solid rgba(255, 200, 0, 0.20)";
    el.style.outlineOffset = "2px";
  });
}

const D1_STORE = {
  records: new Map(),
  nextId: 1,
  scrollContainer: null,
};

function getSavedRecordsInOrder() {
  return Array.from(D1_STORE.records.values()).sort((a, b) => a.id - b.id);
}

function saveOneMessageDirect(el) {
  if (!el) {
    console.warn("[D1] saveOneMessageDirect: el 不存在");
    return null;
  }

  if (el.dataset.extSavedId) {
    const oldId = Number(el.dataset.extSavedId);
    const oldRecord = D1_STORE.records.get(oldId);
    return oldRecord || null;
  }

  const id = D1_STORE.nextId++;
  const rect = el.getBoundingClientRect();

  const record = {
    id,
    el,
    parent: el.parentNode,
    nextSibling: el.nextSibling,
    height: rect.height,
    width: rect.width,
    outerHTML: el.outerHTML,
    textPreview: (el.innerText || "").slice(0, 100),
    isReplaced: false,
    placeholder: null,
  };

  el.dataset.extSavedId = String(id);
  D1_STORE.records.set(id, record);

  return record;
}

function runD1DebugPass() {
  const rawCandidates = getMessageCandidates();
  const messages = filterRealMessages(rawCandidates);

  console.log("[D1] raw candidate count =", rawCandidates.length);
  console.log("[D1] filtered message count =", messages.length);

  markMessages(messages);

  if (!messages.length) {
    console.warn("[D1] 没找到可用消息节点。");
    return null;
  }

  const first = messages[0];
  const record = saveOneMessageDirect(first);

  console.log(
    "[D1] 当前 records =",
    getSavedRecordsInOrder().map((item) => ({
      id: item.id,
      height: Math.round(item.height),
      width: Math.round(item.width),
      textPreview: item.textPreview,
    }))
  );

  return record;
}

function saveMoreMessages(count = Infinity) {
  const rawCandidates = getMessageCandidates();
  const messages = filterRealMessages(rawCandidates);

  console.log("[D4] 尝试补充保存更多消息，目标 count =", count);
  console.log("[D4] 当前过滤后消息数 =", messages.length);

  let processedCount = 0;
  const targetMessages = count === Infinity ? messages : messages.slice(0, count);

  targetMessages.forEach((el) => {
    const beforeSavedId = el.dataset.extSavedId || null;
    const result = saveOneMessageDirect(el);

    if (!beforeSavedId && result) {
      processedCount += 1;
    }
  });

  console.log("[D4] 补充保存完成，新增条数 =", processedCount);
  console.log(
    "[D4] 当前 records =",
    getSavedRecordsInOrder().map((r) => ({
      id: r.id,
      isReplaced: !!r.isReplaced,
      textPreview: r.textPreview,
    }))
  );

  return processedCount;
}

// ========================================
// placeholder 与替换恢复
// ========================================

function createPlaceholderFromRecord(record) {
  if (!record) {
    console.warn("[D2] createPlaceholderFromRecord: record 不存在");
    return null;
  }

  const placeholder = document.createElement("div");
  placeholder.className = "ext-placeholder";
  placeholder.dataset.extPlaceholder = "1";
  placeholder.dataset.extSourceId = String(record.id);

  placeholder.style.height = `${Math.max(record.height, 40)}px`;
  placeholder.style.width = "100%";
  placeholder.style.boxSizing = "border-box";
  placeholder.style.border = "2px dashed #f59e0b";
  placeholder.style.borderRadius = "12px";
  placeholder.style.background = "rgba(245, 158, 11, 0.10)";
  placeholder.style.margin = "8px 0";
  placeholder.style.display = "flex";
  placeholder.style.alignItems = "center";
  placeholder.style.justifyContent = "center";
  placeholder.style.color = "#f59e0b";
  placeholder.style.fontSize = "14px";
  placeholder.style.lineHeight = "1.4";
  placeholder.style.textAlign = "center";
  placeholder.style.padding = "8px";
  placeholder.textContent = `placeholder · id=${record.id} · h=${Math.round(record.height)}px`;

  return placeholder;
}

function previewPlaceholderForFirstRecord() {
  const firstRecord = getSavedRecordsInOrder()[0];

  if (!firstRecord) {
    console.warn("[D2] 还没有保存记录。");
    return null;
  }

  const existing = document.querySelector(
    `[data-ext-placeholder="1"][data-ext-source-id="${firstRecord.id}"]`
  );

  if (existing) {
    return existing;
  }

  const placeholder = createPlaceholderFromRecord(firstRecord);
  if (!placeholder) {
    return null;
  }

  firstRecord.el.insertAdjacentElement("afterend", placeholder);
  return placeholder;
}

function replaceRecordWithPlaceholder(record) {
  if (!record) {
    console.warn("[D4] replaceRecordWithPlaceholder: record 不存在");
    return null;
  }

  if (record.isReplaced) {
    return record;
  }

  let placeholder = document.querySelector(
    `[data-ext-placeholder="1"][data-ext-source-id="${record.id}"]`
  );

  if (!placeholder) {
    placeholder = createPlaceholderFromRecord(record);
  }

  if (!placeholder) {
    console.warn("[D4] placeholder 创建失败", record);
    return null;
  }

  if (placeholder.parentNode) {
    placeholder.parentNode.removeChild(placeholder);
  }

  if (!record.el || !record.el.isConnected) {
    console.warn("[D4] 原消息节点已不在页面中，无法替换", record);
    return null;
  }

  record.el.replaceWith(placeholder);
  record.placeholder = placeholder;
  record.isReplaced = true;

  return record;
}

function restoreRecord(record) {
  if (!record) {
    console.warn("[D4] restoreRecord: record 不存在");
    return null;
  }

  if (!record.isReplaced) {
    return record;
  }

  if (!record.placeholder || !record.placeholder.parentNode) {
    console.warn("[D4] 找不到 placeholder，无法恢复", record);
    return null;
  }

  record.placeholder.replaceWith(record.el);
  record.isReplaced = false;

  return record;
}

function replaceTopNMessages(count = 3) {
  const records = getSavedRecordsInOrder().slice(0, count);
  records.forEach((record) => replaceRecordWithPlaceholder(record));
}

function restoreTopNMessages(count = 3) {
  const records = getSavedRecordsInOrder().slice(0, count);
  records.forEach((record) => restoreRecord(record));
}

function restoreAllMessages() {
  const records = getSavedRecordsInOrder();
  let restoredCount = 0;

  records.forEach((record) => {
    if (record.isReplaced) {
      const result = restoreRecord(record);
      if (result) {
        restoredCount += 1;
      }
    }
  });

  console.log("[G2] restoreAllMessages done, restoredCount =", restoredCount);
  return restoredCount;
}



// ========================================
// E1：判断谁该保留
// ========================================

function getLiveNodeFromRecord(record) {
  if (!record) {
    return null;
  }

  if (!record.isReplaced && record.el && record.el.isConnected) {
    return record.el;
  }

  if (record.isReplaced && record.placeholder && record.placeholder.isConnected) {
    return record.placeholder;
  }

  return null;
}

function isElementWithinKeepRange(el, bufferPx = window.innerHeight * 1.5) {
  if (!el) {
    return false;
  }

  const rect = el.getBoundingClientRect();
  const keepTop = -bufferPx;
  const keepBottom = window.innerHeight + bufferPx;

  return rect.bottom >= keepTop && rect.top <= keepBottom;
}

function shouldRestoreRecord(record, bufferPx = getRestoreBufferPx()) {
  const liveNode = getLiveNodeFromRecord(record);
  if (!liveNode) {
    return false;
  }

  return isElementWithinKeepRange(liveNode, bufferPx);
}

function shouldReplaceRecord(record, bufferPx = getReplaceBufferPx()) {
  const liveNode = getLiveNodeFromRecord(record);
  if (!liveNode) {
    return false;
  }

  return !isElementWithinKeepRange(liveNode, bufferPx);
}

function shouldKeepRecord(record, bufferPx = getReplaceBufferPx()) {
  const liveNode = getLiveNodeFromRecord(record);
  if (!liveNode) {
    return false;
  }

  return isElementWithinKeepRange(liveNode, bufferPx);
}

function inspectKeepStateForAllRecords(bufferPx = getReplaceBufferPx()) {
  const records = getSavedRecordsInOrder();

  if (!records.length) {
    console.warn("[E1] 没有已保存的 records。");
    return [];
  }

  const result = records.map((record) => {
    const liveNode = getLiveNodeFromRecord(record);
    const rect = liveNode ? liveNode.getBoundingClientRect() : null;
    const keep = shouldKeepRecord(record, bufferPx);

    return {
      id: record.id,
      isReplaced: !!record.isReplaced,
      shouldKeep: keep,
      top: rect ? Math.round(rect.top) : null,
      bottom: rect ? Math.round(rect.bottom) : null,
      height: rect ? Math.round(rect.height) : null,
      textPreview: record.textPreview,
    };
  });

  console.log("[E1] 保留判断结果，bufferPx =", Math.round(bufferPx));
  console.table(result);

  return result;
}

function highlightKeepDecision() {
  const records = getSavedRecordsInOrder();

  const restoreBufferPx = getRestoreBufferPx();
  const replaceBufferPx = getReplaceBufferPx();

  records.forEach((record) => {
    const liveNode = getLiveNodeFromRecord(record);
    if (!liveNode) {
      return;
    }

    if (record.isReplaced) {
      const willRestore = shouldRestoreRecord(record, restoreBufferPx);

      if (willRestore) {
        liveNode.style.outline = "4px solid #22c55e";
        liveNode.style.outlineOffset = "4px";
        liveNode.style.backgroundColor = "rgba(34, 197, 94, 0.08)";
        liveNode.style.boxShadow = "0 0 0 4px rgba(34, 197, 94, 0.12)";
      } else {
        liveNode.style.outline = "4px solid #ef4444";
        liveNode.style.outlineOffset = "4px";
        liveNode.style.backgroundColor = "rgba(239, 68, 68, 0.08)";
        liveNode.style.boxShadow = "0 0 0 4px rgba(239, 68, 68, 0.12)";
      }

      return;
    }

    const willReplace = shouldReplaceRecord(record, replaceBufferPx);

    if (willReplace) {
      liveNode.style.outline = "4px solid #ef4444";
      liveNode.style.outlineOffset = "4px";
      liveNode.style.backgroundColor = "rgba(239, 68, 68, 0.08)";
      liveNode.style.boxShadow = "0 0 0 4px rgba(239, 68, 68, 0.12)";
    } else {
      liveNode.style.outline = "4px solid #22c55e";
      liveNode.style.outlineOffset = "4px";
      liveNode.style.backgroundColor = "rgba(34, 197, 94, 0.08)";
      liveNode.style.boxShadow = "0 0 0 4px rgba(34, 197, 94, 0.12)";
    }
  });

  console.log("[E1] 已按真实切换条件更新高亮");
}

function runE1Check(bufferPx = window.innerHeight * 1.5) {
  const result = inspectKeepStateForAllRecords(bufferPx);
  highlightKeepDecision();
  return result;
}

// ========================================
// 滚动容器侦察
// ========================================

function findScrollableAncestor(startEl) {
  let current = startEl ? startEl.parentElement : null;

  while (current && current !== document.body && current !== document.documentElement) {
    const style = window.getComputedStyle(current);
    const overflowY = style.overflowY;
    const canScroll =
      (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") &&
      current.scrollHeight > current.clientHeight + 50 &&
      current.clientHeight > 200;

    if (canScroll) {
      return current;
    }

    current = current.parentElement;
  }

  return null;
}

function findBestScrollContainer() {
  const rawCandidates = getMessageCandidates();
  const messages = filterRealMessages(rawCandidates);

  if (!messages.length) {
    console.warn("[SCROLL] 当前还没有消息节点，先退回 document.scrollingElement");
    return document.scrollingElement || window;
  }

  const anchorMessage = messages[messages.length - 1];
  const ancestor = findScrollableAncestor(anchorMessage);

  if (ancestor) {
    return ancestor;
  }

  return document.scrollingElement || window;
}

function describeScrollContainer(el) {
  if (el === window) {
    return "[window]";
  }

  if (el === document.scrollingElement) {
    return "[document.scrollingElement]";
  }

  if (!el) {
    return "[null]";
  }

  const tag = el.tagName || "unknown";
  const id = el.id ? `#${el.id}` : "";
  const cls =
    el.className && typeof el.className === "string"
      ? "." + el.className.trim().split(/\s+/).filter(Boolean).join(".")
      : "";

  return `${tag}${id}${cls}`;
}

// ========================================
// E2：滚动时动态切换
// ========================================

function syncRecordVisibilityByKeepState() {
  const records = getSavedRecordsInOrder();

  if (!records.length) {
    console.warn("[E2] 没有已保存的 records。");
    return;
  }

  let replacedCount = 0;
  let restoredCount = 0;
  let keptCount = 0;

  const restoreBufferPx = getRestoreBufferPx();
  const replaceBufferPx = getReplaceBufferPx();

  records.forEach((record) => {
    if (record.isReplaced) {
      const shouldRestore = shouldRestoreRecord(record, restoreBufferPx);

      if (shouldRestore) {
        const result = restoreRecord(record);
        if (result) {
          restoredCount += 1;
          keptCount += 1;
        }
      }

      return;
    }

    const shouldReplace = shouldReplaceRecord(record, replaceBufferPx);

    if (shouldReplace) {
      const result = replaceRecordWithPlaceholder(record);
      if (result) {
        replacedCount += 1;
      }
    } else {
      keptCount += 1;
    }
  });

  console.log("[E2] 同步完成", {
    total: records.length,
    keptCount,
    replacedCount,
    restoredCount,
    restoreBufferPx: Math.round(restoreBufferPx),
    replaceBufferPx: Math.round(replaceBufferPx),
  });
}

function runE2Pass(bufferPx = getReplaceBufferPx()) {
  if (!EXTENSION_ENABLED) {
    console.log("[E2] 已关闭，跳过动态切换");
    return;
  }

  console.log("[E2] 开始执行动态切换");

  let records = getSavedRecordsInOrder();

  if (!records.length) {
    console.warn("[E2] 当前没有已保存 records，先尝试自动补抓消息");
    saveMoreMessages(60);
    records = getSavedRecordsInOrder();
  }

  if (!records.length) {
    console.warn("[E2] 第一次补抓后仍为空，1 秒后重试");
    setTimeout(() => {
      saveMoreMessages(80);
      const retryRecords = getSavedRecordsInOrder();

      if (!retryRecords.length) {
        console.warn("[E2] 重试后仍然没有 records，本次放弃切换");
        return;
      }

      console.log("[E2] 重试补抓成功，开始执行切换");
      syncRecordVisibilityByKeepState();
      inspectKeepStateForAllRecords(bufferPx);
      highlightKeepDecision();
    }, 1000);

    return;
  }

  syncRecordVisibilityByKeepState();
  inspectKeepStateForAllRecords(bufferPx);
  highlightKeepDecision();
}

// ========================================
// F2：处理页面重建
// ========================================

let f2RebuildTimer = null;
let f2LastRecoveryTime = 0;

function hasTooManyDisconnectedRecords() {
  const records = getSavedRecordsInOrder();

  if (!records.length) {
    return false;
  }

  let disconnectedCount = 0;

  records.forEach((record) => {
    const liveNode = getLiveNodeFromRecord(record);
    if (!liveNode) {
      disconnectedCount += 1;
    }
  });

  const ratio = disconnectedCount / records.length;

  console.log("[F2] disconnected records check", {
    total: records.length,
    disconnectedCount,
    ratio: Number(ratio.toFixed(2)),
  });

  return disconnectedCount >= 5 && ratio >= 0.3;
}

function recoverFromPageRebuild(reason = "unknown") {
  const now = Date.now();

  if (now - f2LastRecoveryTime < 1500) {
    console.log("[F2] 距离上次恢复太近，跳过", { reason });
    return;
  }

  f2LastRecoveryTime = now;

  console.warn("[F2] 检测到疑似页面重建，开始自动恢复", { reason });

  const container = findBestScrollContainer();
  const oldContainer = D1_STORE.scrollContainer;

  if (oldContainer && oldContainer !== window) {
    oldContainer.removeEventListener("scroll", handleScrollForE1);
  } else {
    window.removeEventListener("scroll", handleScrollForE1);
  }

  D1_STORE.scrollContainer = container;

  if (container && container !== window) {
    container.addEventListener("scroll", handleScrollForE1, { passive: true });
  } else {
    window.addEventListener("scroll", handleScrollForE1, { passive: true });
  }

  console.log("[F2] 已重新绑定 scroll container =", describeScrollContainer(container));

  saveMoreMessages(Infinity);
  startMessageObserver();
  runE2Pass();
}

function scheduleRebuildCheck(reason = "unknown") {
  if (f2RebuildTimer) {
    clearTimeout(f2RebuildTimer);
  }

  f2RebuildTimer = setTimeout(() => {
    const shouldRecover = hasTooManyDisconnectedRecords();

    if (shouldRecover) {
      recoverFromPageRebuild(reason);
    }
  }, 500);
}

// ========================================
// F1：监听页面新增消息（稳定版）
// ========================================

let f1MessageObserver = null;
let f1MutationTimer = null;
let f1LastKnownRecordCount = 0;

function scheduleRescanForNewMessages(reason = "unknown") {
  if (f1MutationTimer) {
    clearTimeout(f1MutationTimer);
  }

  f1MutationTimer = setTimeout(() => {
    const beforeCount = getSavedRecordsInOrder().length;
    const addedCount = saveMoreMessages(Infinity);
    const afterCount = getSavedRecordsInOrder().length;

    f1LastKnownRecordCount = afterCount;

    console.log("[F1] 重扫完成", {
      reason,
      beforeCount,
      addedCount,
      afterCount,
    });

    runE2Pass();
  }, 400);
}

function startMessageObserver() {
  if (f1MessageObserver) {
    f1MessageObserver.disconnect();
    f1MessageObserver = null;
  }

  const target = document.querySelector("main") || document.body;

  if (!target) {
    console.warn("[F1] 找不到可监听的目标区域");
    return;
  }

  f1LastKnownRecordCount = getSavedRecordsInOrder().length;

  f1MessageObserver = new MutationObserver((mutationList) => {
    let hasUsefulMutation = false;

    for (const mutation of mutationList) {
      if (
        mutation.type === "childList" &&
        ((mutation.addedNodes && mutation.addedNodes.length > 0) ||
          (mutation.removedNodes && mutation.removedNodes.length > 0))
      ) {
        hasUsefulMutation = true;
        break;
      }

      if (mutation.type === "characterData") {
        hasUsefulMutation = true;
        break;
      }
    }

    if (hasUsefulMutation) {
      console.log("[F1] 监听到聊天区 DOM 变化");
      scheduleRescanForNewMessages("mutation");
      scheduleRebuildCheck("mutation");
    }
  });

  f1MessageObserver.observe(target, {
    childList: true,
    subtree: true,
    characterData: true,
  });

  console.log("[F1] 消息新增监听已启动，target =", target);
}

function stopMessageObserver() {
  if (f1MessageObserver) {
    f1MessageObserver.disconnect();
    f1MessageObserver = null;
    console.log("[F1] 消息新增监听已停止");
  }
}

function forceRescanMessages() {
  console.log("[F1] 手动触发消息重扫");
  scheduleRescanForNewMessages("manual");
}

// ========================================
// 启动流程
// ========================================

let e1ScrollTimer = null;
let e1LastRunTime = 0;
let e1IsRunning = false;

function handleScrollForE1() {
  const now = Date.now();
  const minInterval = 180;
  const debounceDelay = 120;

  if (e1ScrollTimer) {
    clearTimeout(e1ScrollTimer);
  }

  if (!e1IsRunning && now - e1LastRunTime >= minInterval) {
    e1IsRunning = true;
    e1LastRunTime = now;

    console.log("[E2] 节流触发：立即执行一次");
    runE2Pass();

    e1IsRunning = false;
  }

  e1ScrollTimer = setTimeout(() => {
    if (e1IsRunning) {
      return;
    }

    e1IsRunning = true;
    e1LastRunTime = Date.now();

    console.log("[E2] 节流触发：滚动结束后补执行一次");
    runE2Pass();

    e1IsRunning = false;
  }, debounceDelay);
}

function bootForE1Debug() {
  if (!EXTENSION_ENABLED) {
    console.log("[BOOT] 已关闭，不启动");
    return;
  }

  console.log("[BOOT] 开始启动");

  runD1DebugPass();
  saveMoreMessages(30);

  setTimeout(() => {
    if (!EXTENSION_ENABLED) return;

    console.log("[BOOT] 再补一次保存，防止对话区晚加载");
    saveMoreMessages(60);
    runE1Check();
  }, 2000);

  setTimeout(() => {
    if (!EXTENSION_ENABLED) return;

    const container = findBestScrollContainer();
    D1_STORE.scrollContainer = container;

    console.log("[BOOT] scroll container =", describeScrollContainer(container), container);

    if (container && container !== window) {
      container.addEventListener("scroll", handleScrollForE1, { passive: true });
    } else {
      window.addEventListener("scroll", handleScrollForE1, { passive: true });
    }

    startMessageObserver();
  }, 2500);
}

// ========================================
// 调试出口
// ========================================

globalThis.chatgptDomReducerDebug = {
  runD1DebugPass,
  saveMoreMessages,
  previewPlaceholderForFirstRecord,
  replaceTopNMessages,
  restoreTopNMessages,
  runE1Check,
  getSavedRecordsInOrder,
  findBestScrollContainer,
  startMessageObserver,
  stopMessageObserver,
  forceRescanMessages,
  hasTooManyDisconnectedRecords,
  recoverFromPageRebuild,
  scheduleRebuildCheck,
  restoreAllMessages,
};

function loadExtensionSettings(callback) {
  chrome.storage.local.get(["replaceDistanceScreens"], (result) => {
    const replaceDistanceScreens =
      typeof result.replaceDistanceScreens === "number"
        ? result.replaceDistanceScreens
        : 1.5;

    EXTENSION_SETTINGS.replaceDistanceScreens = replaceDistanceScreens;

    console.log("[G3] settings loaded", {
      replaceDistanceScreens: EXTENSION_SETTINGS.replaceDistanceScreens,
      restoreDistanceScreens: EXTENSION_SETTINGS.restoreDistanceScreens,
    });

    if (typeof callback === "function") {
      callback();
    }
  });
}

function startReducer() {
  if (!EXTENSION_ENABLED) {
    console.log("[G1] startReducer: 当前关闭");
    return;
  }

  console.log("[G1] startReducer");

  loadExtensionSettings(() => {
    bootForE1Debug();

    setTimeout(() => {
      if (!EXTENSION_ENABLED) return;
      console.log("[E2] 首次执行动态切换");
      runE2Pass();
    }, 6000);
  });
}

function stopReducer() {
  console.log("[G1] stopReducer");

  stopMessageObserver();

  const container = D1_STORE.scrollContainer;
  if (container && container !== window) {
    container.removeEventListener("scroll", handleScrollForE1);
  } else {
    window.removeEventListener("scroll", handleScrollForE1);
  }
}

window.addEventListener("resize", () => {
  if (!EXTENSION_ENABLED) return;

  runE2Pass();
  scheduleRebuildCheck("resize");
});

chrome.storage.local.get(["extEnabled"], (result) => {
  EXTENSION_ENABLED = result.extEnabled !== false;
  console.log("[G1] 初始状态 extEnabled =", EXTENSION_ENABLED);

  if (EXTENSION_ENABLED) {
    setTimeout(() => {
      startReducer();
    }, 2000);
  } else {
    stopReducer();
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (!changes.extEnabled) return;

  const oldValue = EXTENSION_ENABLED;
  EXTENSION_ENABLED = changes.extEnabled.newValue !== false;

  console.log("[G1] 开关变化", {
    oldValue,
    newValue: EXTENSION_ENABLED,
  });

  if (EXTENSION_ENABLED) {
    startReducer();
  } else {
    stopReducer();
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return;

  if (message.type === "RESTORE_ALL_MESSAGES") {
    const restoredCount = restoreAllMessages();
    sendResponse({
      ok: true,
      restoredCount,
    });
    return;
  }

  if (message.type === "SETTINGS_UPDATED") {
    loadExtensionSettings(() => {
      console.log("[G3] 收到 SETTINGS_UPDATED，立即重跑 E2");
      runE2Pass();
      sendResponse({ ok: true });
    });
    return true;
  }
});