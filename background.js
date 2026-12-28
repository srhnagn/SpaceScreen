const STORAGE_KEY = "detachedTabs";
const inFlight = new Set();
const exitAnimationResolvers = new Map();

async function getDetachedMap() {
  const data = await chrome.storage.session.get(STORAGE_KEY);
  return data[STORAGE_KEY] || {};
}

async function setDetachedMap(map) {
  await chrome.storage.session.set({ [STORAGE_KEY]: map });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function findEntryByPlaceholder(map, tabId) {
  for (const [tabKey, entry] of Object.entries(map)) {
    if (entry.placeholderTabId === tabId) {
      return { videoTabId: Number(tabKey), entry };
    }
  }
  return null;
}

function findEntryByWindow(map, windowId) {
  for (const [tabKey, entry] of Object.entries(map)) {
    if (entry.detachedWindowId === windowId) {
      return { videoTabId: Number(tabKey), entry };
    }
  }
  return null;
}

async function activateViewport(tabId, sourceFrameId = 0) {
  try {
    if (sourceFrameId > 0) {
      await chrome.tabs.sendMessage(
        tabId,
        { type: "ACTIVATE_VIEWPORT", expandIframe: false },
        { frameId: sourceFrameId }
      );
      await chrome.tabs.sendMessage(
        tabId,
        { type: "ACTIVATE_VIEWPORT", expandIframe: true },
        { frameId: 0 }
      );
    } else {
      await chrome.tabs.sendMessage(
        tabId,
        { type: "ACTIVATE_VIEWPORT", expandIframe: false },
        { frameId: 0 }
      );
    }
  } catch {
    // Restricted pages or tabs without content script still detach cleanly.
  }
}

async function cleanupViewport(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: "CLEANUP_VIEWPORT" });
  } catch {
    // Tab may already be closing or not have bridge.js injected.
  }
}

async function waitForExitAnimation(windowId, timeoutMs = 750) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      exitAnimationResolvers.delete(windowId);
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    exitAnimationResolvers.set(windowId, finish);
  });
}

async function enterSpaceFullscreen(tab, sourceFrameId = 0) {
  if (!tab || typeof tab.id !== "number") return;
  const tabId = tab.id;
  if (inFlight.has(tabId)) return;

  const existingMap = await getDetachedMap();
  if (existingMap[String(tabId)]) return;

  inFlight.add(tabId);
  let placeholderTabId = null;

  try {
    const origWin = await chrome.windows.get(tab.windowId);

    const params = new URLSearchParams({
      videoTabId: String(tabId),
      title: tab.title || "",
      fav: tab.favIconUrl || ""
    });
    const placeholderUrl = `${chrome.runtime.getURL("placeholder.html")}?${params.toString()}`;

    const placeholderTab = await chrome.tabs.create({
      windowId: tab.windowId,
      index: tab.index + 1,
      url: placeholderUrl,
      active: false,
      pinned: Boolean(tab.pinned)
    });
    placeholderTabId = placeholderTab.id;

    const origGroupId = typeof tab.groupId === "number" ? tab.groupId : -1;
    if (origGroupId !== -1) {
      try {
        await chrome.tabs.group({
          groupId: origGroupId,
          tabIds: [placeholderTabId]
        });
      } catch {
        // Tab group could not be applied; continue cleanly.
      }
    }

    // Open the chromeless popup in normal state first so macOS runs its native Space animation.
    const createOpts = {
      tabId,
      type: "popup",
      focused: true
    };
    if (
      origWin &&
      origWin.state === "normal" &&
      Number.isFinite(origWin.left) &&
      Number.isFinite(origWin.top) &&
      Number.isFinite(origWin.width) &&
      Number.isFinite(origWin.height)
    ) {
      createOpts.left = origWin.left;
      createOpts.top = origWin.top;
      createOpts.width = origWin.width;
      createOpts.height = origWin.height;
    }

    const newWin = await chrome.windows.create(createOpts);

    try {
      await chrome.tabs.update(placeholderTabId, { active: true });
    } catch {
      // Placeholder tab may have been closed concurrently.
    }

    const map = await getDetachedMap();
    map[String(tabId)] = {
      originalWindowId: tab.windowId,
      originalIndex: tab.index,
      groupId: origGroupId,
      pinned: Boolean(tab.pinned),
      placeholderTabId,
      detachedWindowId: newWin.id,
      sourceFrameId,
      enteredFullscreen: false,
      createdAt: Date.now()
    };
    await setDetachedMap(map);

    await activateViewport(tabId, sourceFrameId);

    // Allow Cocoa to paint the normal popup frame before triggering the native slide-to-Space transition.
    await sleep(80);
    try {
      const updated = await chrome.windows.update(newWin.id, {
        state: "fullscreen",
        focused: true
      });
      if (updated.state === "fullscreen") {
        const latestMap = await getDetachedMap();
        if (latestMap[String(tabId)]) {
          latestMap[String(tabId)].enteredFullscreen = true;
          await setDetachedMap(latestMap);
        }
      }
    } catch {
      // Window may have been closed or macOS is already transitioning.
    }
  } catch (err) {
    console.warn("SpaceScreen: enterSpaceFullscreen failed", err);
    await cleanupViewport(tabId);
    if (placeholderTabId !== null) {
      try {
        await chrome.tabs.remove(placeholderTabId);
      } catch {
        // Ignore cleanup failure.
      }
    }
  } finally {
    inFlight.delete(tabId);
  }
}

async function exitSpaceFullscreen(tabId, alreadyExitedNative = false) {
  if (typeof tabId !== "number" || inFlight.has(tabId)) return;
  inFlight.add(tabId);

  try {
    const map = await getDetachedMap();
    const key = String(tabId);
    const entry = map[key];
    if (!entry) return;

    delete map[key];
    await setDetachedMap(map);

    if (!alreadyExitedNative && typeof entry.detachedWindowId === "number") {
      try {
        const detachedWin = await chrome.windows.get(entry.detachedWindowId);
        if (detachedWin && detachedWin.state === "fullscreen") {
          const animDone = waitForExitAnimation(entry.detachedWindowId, 750);
          await chrome.windows.update(entry.detachedWindowId, { state: "normal" });
          await animDone;
        }
      } catch {
        // Detached window may already be closing.
      }
    }

    await cleanupViewport(tabId);

    let targetWinId = null;
    let targetIndex = entry.originalIndex;
    let targetGroupId = entry.groupId;
    let targetPinned = entry.pinned;
    let livePlaceholderId = null;

    if (typeof entry.placeholderTabId === "number") {
      try {
        const placeholderTab = await chrome.tabs.get(entry.placeholderTabId);
        if (placeholderTab && placeholderTab.windowId !== entry.detachedWindowId) {
          targetWinId = placeholderTab.windowId;
          targetIndex = placeholderTab.index;
          targetGroupId = typeof placeholderTab.groupId === "number" ? placeholderTab.groupId : -1;
          targetPinned = Boolean(placeholderTab.pinned);
          livePlaceholderId = placeholderTab.id;
        }
      } catch {
        // Placeholder tab was closed; fall back to original window.
      }
    }

    if (targetWinId === null) {
      try {
        const origWin = await chrome.windows.get(entry.originalWindowId);
        if (origWin && origWin.type === "normal" && origWin.id !== entry.detachedWindowId) {
          targetWinId = origWin.id;
        }
      } catch {
        // Original window was closed.
      }
    }

    if (targetWinId === null) {
      const allWindows = await chrome.windows.getAll({ windowTypes: ["normal"] });
      const fallback = allWindows.find((w) => w.id !== entry.detachedWindowId);
      if (fallback) {
        targetWinId = fallback.id;
        targetIndex = -1;
        targetGroupId = -1;
      }
    }

    if (targetWinId !== null) {
      try {
        await chrome.tabs.move(tabId, {
          windowId: targetWinId,
          index: targetIndex
        });
      } catch {
        await chrome.tabs.move(tabId, {
          windowId: targetWinId,
          index: -1
        });
      }

      if (targetPinned) {
        try {
          await chrome.tabs.update(tabId, { pinned: true });
        } catch {
          // Ignore if pinning cannot be restored.
        }
      }

      if (typeof targetGroupId === "number" && targetGroupId !== -1) {
        try {
          const group = await chrome.tabGroups.get(targetGroupId);
          if (group && group.windowId === targetWinId) {
            await chrome.tabs.group({ groupId: targetGroupId, tabIds: [tabId] });
          }
        } catch {
          // Tab group no longer exists.
        }
      }

      await chrome.tabs.update(tabId, { active: true });
      await chrome.windows.update(targetWinId, { focused: true });

      if (livePlaceholderId !== null) {
        try {
          await chrome.tabs.remove(livePlaceholderId);
        } catch {
          // Placeholder already removed.
        }
      }
    } else {
      try {
        await chrome.windows.update(entry.detachedWindowId, { state: "normal" });
      } catch {
        // Window may already be gone.
      }
    }
  } catch (err) {
    console.warn("SpaceScreen: exitSpaceFullscreen failed", err);
  } finally {
    inFlight.delete(tabId);
  }
}

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab || typeof tab.id !== "number") return;
  const map = await getDetachedMap();

  if (map[String(tab.id)]) {
    await exitSpaceFullscreen(tab.id, false);
    return;
  }

  const placeholderMatch = findEntryByPlaceholder(map, tab.id);
  if (placeholderMatch) {
    await exitSpaceFullscreen(placeholderMatch.videoTabId, false);
    return;
  }

  await enterSpaceFullscreen(tab, 0);
});

chrome.windows.onBoundsChanged.addListener(async (win) => {
  if (!win || typeof win.id !== "number") return;

  if (exitAnimationResolvers.has(win.id) && win.state !== "fullscreen") {
    const resolve = exitAnimationResolvers.get(win.id);
    exitAnimationResolvers.delete(win.id);
    resolve();
    return;
  }

  const map = await getDetachedMap();
  const match = findEntryByWindow(map, win.id);
  if (!match) return;

  const { videoTabId, entry } = match;
  if (win.state === "fullscreen") {
    if (!entry.enteredFullscreen) {
      entry.enteredFullscreen = true;
      await setDetachedMap(map);
    }
    return;
  }

  if (entry.enteredFullscreen || Date.now() - entry.createdAt > 2500) {
    await exitSpaceFullscreen(videoTabId, true);
  }
});

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg) return;

  if (msg.type === "ENTER_FROM_PAGE" && sender.tab && typeof sender.tab.id === "number") {
    enterSpaceFullscreen(sender.tab, sender.frameId || 0);
    return;
  }

  if (msg.type === "EXIT_SPACE" && sender.tab && typeof sender.tab.id === "number") {
    exitSpaceFullscreen(sender.tab.id, false);
    return;
  }

  if (msg.type === "EXIT_BY_PLACEHOLDER" && typeof msg.videoTabId === "number") {
    exitSpaceFullscreen(msg.videoTabId, false);
    return;
  }

  if (msg.type === "FOCUS_VIDEO_SPACE" && typeof msg.videoTabId === "number") {
    getDetachedMap().then((map) => {
      const entry = map[String(msg.videoTabId)];
      if (entry && typeof entry.detachedWindowId === "number") {
        chrome.windows.update(entry.detachedWindowId, { focused: true }).catch(() => {});
      }
    });
  }
});

chrome.tabs.onRemoved.addListener(async (removedTabId) => {
  const map = await getDetachedMap();
  const key = String(removedTabId);

  if (map[key]) {
    const entry = map[key];
    delete map[key];
    await setDetachedMap(map);
    if (typeof entry.placeholderTabId === "number") {
      try {
        await chrome.tabs.remove(entry.placeholderTabId);
      } catch {
        // Placeholder already closed.
      }
    }
    return;
  }

  const placeholderMatch = findEntryByPlaceholder(map, removedTabId);
  if (placeholderMatch && !inFlight.has(placeholderMatch.videoTabId)) {
    await exitSpaceFullscreen(placeholderMatch.videoTabId, false);
  }
});

chrome.windows.onRemoved.addListener(async (windowId) => {
  if (exitAnimationResolvers.has(windowId)) {
    const resolve = exitAnimationResolvers.get(windowId);
    exitAnimationResolvers.delete(windowId);
    resolve();
  }

  const map = await getDetachedMap();
  const placeholdersToClose = [];
  let changed = false;

  for (const [tabKey, entry] of Object.entries(map)) {
    if (entry.detachedWindowId === windowId) {
      if (typeof entry.placeholderTabId === "number") {
        placeholdersToClose.push(entry.placeholderTabId);
      }
      delete map[tabKey];
      changed = true;
    }
  }

  if (changed) {
    await setDetachedMap(map);
    for (const pid of placeholdersToClose) {
      try {
        await chrome.tabs.remove(pid);
      } catch {
        // Placeholder already closed.
      }
    }
  }
});
