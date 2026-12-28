const STORAGE_KEY = "detachedTabs";
const inFlight = new Set();

async function getDetachedMap() {
  const data = await chrome.storage.session.get(STORAGE_KEY);
  return data[STORAGE_KEY] || {};
}

async function setDetachedMap(map) {
  await chrome.storage.session.set({ [STORAGE_KEY]: map });
}

function isInjectableUrl(url) {
  return typeof url === "string" && /^https?:\/\//i.test(url);
}

async function injectViewport(tabId, url) {
  if (!isInjectableUrl(url)) return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["viewport.js"]
    });
  } catch {
    // Restricted pages or tabs without script access still detach cleanly.
  }
}

async function cleanupViewport(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: "CLEANUP_VIEWPORT" });
  } catch {
    // Tab may not have viewport.js injected or may already be closing.
  }
}

async function enterSpaceFullscreen(tab) {
  if (!tab || typeof tab.id !== "number") return;
  const tabId = tab.id;
  if (inFlight.has(tabId)) return;
  inFlight.add(tabId);

  try {
    const windowTabs = await chrome.tabs.query({ windowId: tab.windowId });
    if (windowTabs.length <= 1) {
      const win = await chrome.windows.get(tab.windowId);
      const nextState = win.state === "fullscreen" ? "normal" : "fullscreen";
      if (nextState === "fullscreen") {
        await injectViewport(tabId, tab.url);
      } else {
        await cleanupViewport(tabId);
      }
      await chrome.windows.update(tab.windowId, {
        state: nextState,
        focused: true
      });
      return;
    }

    await injectViewport(tabId, tab.url);

    const newWin = await chrome.windows.create({
      tabId,
      focused: true,
      state: "fullscreen"
    });

    let enteredFullscreen = newWin.state === "fullscreen";
    if (!enteredFullscreen) {
      try {
        const updated = await chrome.windows.update(newWin.id, {
          state: "fullscreen",
          focused: true
        });
        enteredFullscreen = updated.state === "fullscreen";
      } catch {
        // Window animation may still be settling; onBoundsChanged handles tracking.
      }
    }

    const map = await getDetachedMap();
    map[String(tabId)] = {
      originalWindowId: tab.windowId,
      originalIndex: tab.index,
      groupId: typeof tab.groupId === "number" ? tab.groupId : -1,
      pinned: Boolean(tab.pinned),
      detachedWindowId: newWin.id,
      enteredFullscreen,
      createdAt: Date.now()
    };
    await setDetachedMap(map);
  } catch (err) {
    console.warn("SpaceScreen: enterSpaceFullscreen failed", err);
    await cleanupViewport(tabId);
  } finally {
    inFlight.delete(tabId);
  }
}

async function exitSpaceFullscreen(tabId) {
  if (typeof tabId !== "number" || inFlight.has(tabId)) return;
  inFlight.add(tabId);

  try {
    const map = await getDetachedMap();
    const key = String(tabId);
    const entry = map[key];
    if (!entry) return;

    delete map[key];
    await setDetachedMap(map);

    await cleanupViewport(tabId);

    let targetWinId = null;
    try {
      const origWin = await chrome.windows.get(entry.originalWindowId);
      if (origWin && origWin.type === "normal" && origWin.id !== entry.detachedWindowId) {
        targetWinId = origWin.id;
      }
    } catch {
      // Original window was closed.
    }

    if (targetWinId === null) {
      const allWindows = await chrome.windows.getAll({ windowTypes: ["normal"] });
      const fallback = allWindows.find((w) => w.id !== entry.detachedWindowId);
      if (fallback) {
        targetWinId = fallback.id;
      }
    }

    if (targetWinId !== null) {
      try {
        await chrome.tabs.move(tabId, {
          windowId: targetWinId,
          index: entry.originalIndex
        });
      } catch {
        await chrome.tabs.move(tabId, {
          windowId: targetWinId,
          index: -1
        });
      }

      if (entry.pinned) {
        try {
          await chrome.tabs.update(tabId, { pinned: true });
        } catch {
          // Ignore if pinning cannot be restored.
        }
      }

      if (
        targetWinId === entry.originalWindowId &&
        typeof entry.groupId === "number" &&
        entry.groupId !== -1
      ) {
        try {
          const group = await chrome.tabGroups.get(entry.groupId);
          if (group && group.windowId === targetWinId) {
            await chrome.tabs.group({ groupId: entry.groupId, tabIds: [tabId] });
          }
        } catch {
          // Tab group no longer exists.
        }
      }

      await chrome.tabs.update(tabId, { active: true });
      await chrome.windows.update(targetWinId, { focused: true });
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
    await exitSpaceFullscreen(tab.id);
  } else {
    await enterSpaceFullscreen(tab);
  }
});

chrome.windows.onBoundsChanged.addListener(async (win) => {
  if (!win || typeof win.id !== "number") return;
  const map = await getDetachedMap();
  let matchedTabId = null;
  let matchedEntry = null;

  for (const [tabKey, entry] of Object.entries(map)) {
    if (entry.detachedWindowId === win.id) {
      matchedTabId = Number(tabKey);
      matchedEntry = entry;
      break;
    }
  }

  if (matchedTabId === null || !matchedEntry) return;

  if (win.state === "fullscreen") {
    if (!matchedEntry.enteredFullscreen) {
      matchedEntry.enteredFullscreen = true;
      await setDetachedMap(map);
    }
    return;
  }

  if (matchedEntry.enteredFullscreen || Date.now() - matchedEntry.createdAt > 2000) {
    await exitSpaceFullscreen(matchedTabId);
  }
});

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg && msg.type === "EXIT_SPACE" && sender.tab && typeof sender.tab.id === "number") {
    exitSpaceFullscreen(sender.tab.id);
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const map = await getDetachedMap();
  const key = String(tabId);
  if (map[key]) {
    delete map[key];
    await setDetachedMap(map);
  }
});

chrome.windows.onRemoved.addListener(async (windowId) => {
  const map = await getDetachedMap();
  let changed = false;
  for (const [tabKey, entry] of Object.entries(map)) {
    if (entry.detachedWindowId === windowId) {
      delete map[tabKey];
      changed = true;
    }
  }
  if (changed) {
    await setDetachedMap(map);
  }
});
