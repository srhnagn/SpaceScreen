(() => {
  if (window.__spaceScreen) {
    window.__spaceScreen.activate();
    return;
  }

  const STYLE_ID = "spacescreen-style";
  const TARGET_ATTR = "data-spacescreen-target";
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
  let resizeTimer = null;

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
ytd-masthead {
  display: none !important;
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
  overflow: visible !important;
  z-index: auto !important;
}
[${TARGET_ATTR}="1"] {
  position: fixed !important;
  inset: 0 !important;
  width: 100vw !important;
  height: 100vh !important;
  max-width: none !important;
  max-height: none !important;
  margin: 0 !important;
  padding: 0 !important;
  z-index: 2147483647 !important;
  background: #000 !important;
}
[${TARGET_ATTR}="1"] video {
  width: 100% !important;
  height: 100% !important;
  max-width: none !important;
  max-height: none !important;
  object-fit: contain !important;
}
${ytRules}`;
  }

  function cleanup() {
    if (resizeTimer) {
      clearTimeout(resizeTimer);
      resizeTimer = null;
    }

    document.removeEventListener("keydown", onKeyDown, true);

    const style = document.getElementById(STYLE_ID);
    if (style) style.remove();

    document.querySelectorAll(`[${TARGET_ATTR}]`).forEach((el) => {
      el.removeAttribute(TARGET_ATTR);
    });
    document.querySelectorAll(`[${ANCESTOR_ATTR}]`).forEach((el) => {
      el.removeAttribute(ANCESTOR_ATTR);
    });

    if (modifiedVideo && previousControls !== null) {
      modifiedVideo.controls = previousControls;
    }
    modifiedVideo = null;
    previousControls = null;

    const wasActive = active;
    active = false;

    if (wasActive) {
      window.dispatchEvent(new Event("resize"));
    }
  }

  function activate() {
    if (active) {
      cleanup();
    }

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
    let parent = element.parentElement;
    while (parent && parent !== document.body && parent !== document.documentElement) {
      parent.setAttribute(ANCESTOR_ATTR, "1");
      parent = parent.parentElement;
    }

    document.addEventListener("keydown", onKeyDown, true);
    window.dispatchEvent(new Event("resize"));
    resizeTimer = setTimeout(() => {
      window.dispatchEvent(new Event("resize"));
    }, 350);
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "CLEANUP_VIEWPORT") {
      cleanup();
    }
  });

  window.__spaceScreen = { activate, cleanup };
  activate();
})();
