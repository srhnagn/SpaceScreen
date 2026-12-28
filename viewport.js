(() => {
  if (window.__spaceScreen) {
    window.__spaceScreen.activate();
    return;
  }

  const STYLE_ID = "spacescreen-style";
  const TARGET_ATTR = "data-spacescreen-target";
  const INNER_ATTR = "data-spacescreen-inner";
  const VIDEO_ATTR = "data-spacescreen-video";
  const ANCESTOR_ATTR = "data-spacescreen-ancestor";
  const PLAYER_SELECTORS = [
    ".video-js",
    ".plyr",
    ".jwplayer",
    '[data-a-target="video-player"]',
    ".shaka-video-container",
    ".vp-video-wrapper",
    '[class*="video-player"]',
    '[class*="player-container"]'
  ];

  let active = false;
  let modifiedVideo = null;
  let previousControls = null;
  let resizeTimers = [];

  function clearResizeTimers() {
    for (const id of resizeTimers) {
      clearTimeout(id);
    }
    resizeTimers = [];
  }

  function isYouTube() {
    return location.hostname === "youtube.com" || location.hostname.endsWith(".youtube.com");
  }

  function findVideoTarget() {
    if (isYouTube()) {
      const ytPlayer =
        document.querySelector("#movie_player") ||
        document.querySelector(".html5-video-player");
      if (ytPlayer) {
        return { element: ytPlayer, video: ytPlayer.querySelector("video") };
      }
    }

    const videos = Array.from(document.querySelectorAll("video")).filter((v) => {
      const rect = v.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && rect.width * rect.height >= 40000;
    });

    if (videos.length === 0) return null;

    const playing = videos.filter((v) => !v.paused && v.readyState >= 2);
    const pool = playing.length > 0 ? playing : videos;

    pool.sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      return rb.width * rb.height - ra.width * ra.height;
    });

    const video = pool[0];
    const vRect = video.getBoundingClientRect();
    const vArea = vRect.width * vRect.height;

    let node = video.parentElement;
    let depth = 0;
    while (node && node !== document.body && node !== document.documentElement && depth < 12) {
      if (PLAYER_SELECTORS.some((sel) => node.matches(sel))) {
        const nRect = node.getBoundingClientRect();
        const nArea = nRect.width * nRect.height;
        if (nArea >= vArea * 0.8 && nArea <= vArea * 2.5) {
          return { element: node, video };
        }
      }
      node = node.parentElement;
      depth += 1;
    }

    return { element: video, video };
  }

  function onKeyDown(e) {
    if (!active) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      cleanup();
      try {
        chrome.runtime.sendMessage({ type: "EXIT_SPACE" });
      } catch {
        // Extension context may be invalidated during unload.
      }
    }
  }

  function buildStyles() {
    const ytRules = isYouTube()
      ? `
#masthead-container,
ytd-masthead,
#secondary,
#below,
tp-yt-app-drawer {
  display: none !important;
}
#movie_player[${TARGET_ATTR}="1"] .html5-video-container,
#movie_player[${TARGET_ATTR}="1"] video.html5-main-video {
  position: fixed !important;
  inset: 0 !important;
  left: 0 !important;
  top: 0 !important;
  right: 0 !important;
  bottom: 0 !important;
  width: 100vw !important;
  height: 100vh !important;
  max-width: 100vw !important;
  max-height: 100vh !important;
  min-width: 100vw !important;
  min-height: 100vh !important;
  margin: 0 !important;
  padding: 0 !important;
  transform: none !important;
  object-fit: contain !important;
  background: #000 !important;
}
#movie_player[${TARGET_ATTR}="1"] .ytp-chrome-bottom,
#movie_player[${TARGET_ATTR}="1"] .ytp-chrome-top {
  width: calc(100vw - 24px) !important;
  left: 12px !important;
}
#movie_player[${TARGET_ATTR}="1"] .ytp-caption-window-container {
  width: 100vw !important;
  height: 100vh !important;
}
`
      : "";

    return `
html, body {
  overflow: hidden !important;
  background: #000 !important;
}
[${ANCESTOR_ATTR}="1"] {
  transform: none !important;
  filter: none !important;
  perspective: none !important;
  contain: none !important;
  clip-path: none !important;
  overflow: visible !important;
  z-index: auto !important;
}
[${TARGET_ATTR}="1"],
[${INNER_ATTR}="1"],
[${VIDEO_ATTR}="1"] {
  position: fixed !important;
  inset: 0 !important;
  left: 0 !important;
  top: 0 !important;
  right: 0 !important;
  bottom: 0 !important;
  width: 100vw !important;
  height: 100vh !important;
  max-width: 100vw !important;
  max-height: 100vh !important;
  min-width: 100vw !important;
  min-height: 100vh !important;
  margin: 0 !important;
  padding: 0 !important;
  transform: none !important;
}
[${TARGET_ATTR}="1"] {
  z-index: 2147483647 !important;
  background: #000 !important;
}
[${VIDEO_ATTR}="1"] {
  object-fit: contain !important;
  background: #000 !important;
}
${ytRules}`;
  }

  function cleanup() {
    clearResizeTimers();
    document.removeEventListener("keydown", onKeyDown, true);

    const style = document.getElementById(STYLE_ID);
    if (style) style.remove();

    for (const attr of [TARGET_ATTR, INNER_ATTR, VIDEO_ATTR, ANCESTOR_ATTR]) {
      document.querySelectorAll(`[${attr}]`).forEach((el) => {
        el.removeAttribute(attr);
      });
    }

    if (modifiedVideo && previousControls !== null) {
      modifiedVideo.controls = previousControls;
    }
    modifiedVideo = null;
    previousControls = null;

    const wasActive = active;
    active = false;

    if (wasActive) {
      window.dispatchEvent(new Event("resize"));
      resizeTimers.push(
        setTimeout(() => {
          window.dispatchEvent(new Event("resize"));
        }, 150)
      );
    }
  }

  function activate() {
    if (active) {
      cleanup();
    }
    clearResizeTimers();

    const found = findVideoTarget();
    active = true;
    if (!found) {
      return;
    }

    const { element, video } = found;
    if (element === video && video && !video.controls) {
      modifiedVideo = video;
      previousControls = video.controls;
      video.controls = true;
    }

    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = buildStyles();
    (document.head || document.documentElement).appendChild(style);

    element.setAttribute(TARGET_ATTR, "1");

    if (video) {
      video.setAttribute(VIDEO_ATTR, "1");
      if (video !== element) {
        let inner = video.parentElement;
        while (inner && inner !== element && inner !== document.body && inner !== document.documentElement) {
          inner.setAttribute(INNER_ATTR, "1");
          inner = inner.parentElement;
        }
      }
    }

    let parent = element.parentElement;
    while (parent && parent !== document.body && parent !== document.documentElement) {
      parent.setAttribute(ANCESTOR_ATTR, "1");
      parent = parent.parentElement;
    }

    document.addEventListener("keydown", onKeyDown, true);

    window.dispatchEvent(new Event("resize"));
    resizeTimers.push(
      setTimeout(() => {
        window.dispatchEvent(new Event("resize"));
      }, 250)
    );
    resizeTimers.push(
      setTimeout(() => {
        window.dispatchEvent(new Event("resize"));
      }, 850)
    );
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "CLEANUP_VIEWPORT") {
      cleanup();
    }
  });

  window.__spaceScreen = { activate, cleanup };
  activate();
})();
