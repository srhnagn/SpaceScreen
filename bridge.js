(() => {
  if (typeof window.__spaceScreenBridgeTeardown === "function") {
    try {
      window.__spaceScreenBridgeTeardown();
    } catch {
      // Ignore teardown errors from an invalidated context.
    }
  }

  const STYLE_ID = "spacescreen-style";
  const BACKDROP_ID = "spacescreen-backdrop";
  const TARGET_ATTR = "data-spacescreen-target";
  const INNER_ATTR = "data-spacescreen-inner";
  const VIDEO_ATTR = "data-spacescreen-video";
  const ANCESTOR_ATTR = "data-spacescreen-ancestor";
  const REQUESTED_ATTR = "data-spacescreen-requested";

  const PLAYER_SELECTORS = [
    ".video-js",
    ".plyr",
    ".jwplayer",
    '[data-a-target="video-player"]',
    ".watch-video",
    ".videoPlayerContainer",
    ".htmlvideoplayer",
    '[data-testid="player"]',
    ".shaka-video-container",
    ".vp-video-wrapper",
    '[class*="video-player"]',
    '[class*="player-container"]'
  ];

  let active = false;
  let entering = false;
  let lastInterceptTime = 0;
  let modifiedVideo = null;
  let previousControls = null;
  let resizeTimers = [];
  let fFallbackTimer = null;
  let pendingFlipResolve = null;

  function clearResizeTimers() {
    for (const id of resizeTimers) {
      clearTimeout(id);
    }
    resizeTimers = [];
    if (pendingFlipResolve) {
      const resolve = pendingFlipResolve;
      pendingFlipResolve = null;
      resolve();
    }
  }

  function isYouTube() {
    return location.hostname === "youtube.com" || location.hostname.endsWith(".youtube.com");
  }

  function isEditable(el) {
    if (!el) return false;
    const tag = (el.tagName || "").toUpperCase();
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    return Boolean(el.isContentEditable);
  }

  function collectVideosDeep(root, depth, out) {
    if (!root || depth > 5) return;
    if (typeof root.querySelectorAll !== "function") return;
    const vids = root.querySelectorAll("video");
    for (let i = 0; i < vids.length; i += 1) {
      const v = vids[i];
      const rect = v.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && rect.width * rect.height >= 40000) {
        out.push(v);
      }
    }
    const all = root.querySelectorAll("*");
    for (let i = 0; i < all.length; i += 1) {
      if (all[i].shadowRoot) {
        collectVideosDeep(all[i].shadowRoot, depth + 1, out);
      }
    }
  }

  function findBestVideo() {
    const videos = [];
    collectVideosDeep(document, 0, videos);
    if (videos.length === 0) return null;

    const playing = videos.filter((v) => !v.paused && v.readyState >= 2);
    const pool = playing.length > 0 ? playing : videos;

    pool.sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      return rb.width * rb.height - ra.width * ra.height;
    });

    return pool[0];
  }

  function findPlayerWrapper(video) {
    if (!video) return null;
    const vRect = video.getBoundingClientRect();
    const vArea = vRect.width * vRect.height;

    let node = video.parentElement;
    let depth = 0;
    while (node && node !== document.body && node !== document.documentElement && depth < 14) {
      if (typeof node.matches === "function" && PLAYER_SELECTORS.some((sel) => node.matches(sel))) {
        const nRect = node.getBoundingClientRect();
        const nArea = nRect.width * nRect.height;
        if (nArea >= vArea * 0.8 && nArea <= vArea * 3.0) {
          return node;
        }
      }
      node = node.parentElement;
      depth += 1;
    }

    return video;
  }

  function findLargestIframe() {
    const frames = Array.from(document.querySelectorAll("iframe")).filter((f) => {
      const rect = f.getBoundingClientRect();
      return rect.width >= 160 && rect.height >= 90;
    });
    if (frames.length === 0) return null;
    frames.sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      return rb.width * rb.height - ra.width * ra.height;
    });
    return frames[0];
  }

  function findVideoTarget(opts) {
    if (opts && opts.expandIframe) {
      const iframe = findLargestIframe();
      if (iframe) {
        return { element: iframe, video: null, isIframe: true };
      }
      return null;
    }

    const requested = document.querySelector(`[${REQUESTED_ATTR}="1"]`);
    if (requested) {
      if (requested === document.documentElement || requested === document.body) {
        const bestVideo = findBestVideo();
        if (bestVideo) {
          const wrapper = findPlayerWrapper(bestVideo);
          if (wrapper && wrapper !== document.body && wrapper !== document.documentElement) {
            return { element: wrapper, video: bestVideo };
          }
          return { element: document.body, video: bestVideo };
        }
        return { element: document.body, video: null };
      }
      const video =
        requested instanceof HTMLVideoElement
          ? requested
          : requested.querySelector("video") || findBestVideo();
      return { element: requested, video };
    }

    if (isYouTube()) {
      const ytPlayer =
        document.querySelector("#movie_player") ||
        document.querySelector(".html5-video-player");
      if (ytPlayer) {
        return { element: ytPlayer, video: ytPlayer.querySelector("video") };
      }
    }

    const video = findBestVideo();
    if (!video) return null;

    const wrapper = findPlayerWrapper(video);
    return { element: wrapper || video, video };
  }

  function buildStyles(isIframe) {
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

    const iframeRules = isIframe
      ? `
[${TARGET_ATTR}="1"] {
  border: 0 !important;
}
`
      : "";

    return `
html, body {
  overflow: hidden !important;
  background: #000 !important;
}
#${BACKDROP_ID} {
  position: fixed !important;
  inset: 0 !important;
  width: 100vw !important;
  height: 100vh !important;
  background: #000 !important;
  z-index: 2147483646 !important;
  pointer-events: none !important;
  opacity: 0;
  transition: opacity 220ms cubic-bezier(0.22, 1, 0.36, 1);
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
}
[${INNER_ATTR}="1"],
[${VIDEO_ATTR}="1"] {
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
${iframeRules}
${ytRules}`;
  }

  function safeSendMessage(payload, fallbackOnEnterFail = false) {
    const isContextError = (err) => {
      const msg = String((err && err.message) || err || "");
      return /Extension context invalidated|Receiving end does not exist/i.test(msg);
    };
    const triggerFallback = () => {
      if (fallbackOnEnterFail) {
        cleanup();
        window.postMessage({ source: "spacescreen-bridge", type: "FALLBACK_NATIVE" }, "*");
      }
    };
    try {
      if (!chrome || !chrome.runtime || !chrome.runtime.id) {
        triggerFallback();
        return;
      }
      const p = chrome.runtime.sendMessage(payload);
      if (p && typeof p.catch === "function") {
        p.catch((err) => {
          if (isContextError(err)) {
            triggerFallback();
          }
        });
      }
    } catch (err) {
      if (!chrome || !chrome.runtime || !chrome.runtime.id || isContextError(err)) {
        triggerFallback();
      }
    }
  }

  function onEscapeKeyDown(e) {
    if (!active) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      // Keep the cinema viewport intact while macOS slides out of the Space;
      // background.js triggers CLEANUP_VIEWPORT right after the exit animation completes.
      safeSendMessage({ type: "EXIT_SPACE" }, false);
    }
  }

  function clearInlineFlipStyles(el) {
    if (!el || !el.style) return;
    el.style.transition = "";
    el.style.transform = "";
    el.style.willChange = "";
    el.style.transformOrigin = "";
  }

  function cleanup() {
    clearResizeTimers();
    document.removeEventListener("keydown", onEscapeKeyDown, true);

    const backdrop = document.getElementById(BACKDROP_ID);
    if (backdrop) backdrop.remove();

    const style = document.getElementById(STYLE_ID);
    if (style) style.remove();

    document.querySelectorAll(`[${TARGET_ATTR}]`).forEach((el) => {
      clearInlineFlipStyles(el);
      el.removeAttribute(TARGET_ATTR);
    });
    for (const attr of [INNER_ATTR, VIDEO_ATTR, ANCESTOR_ATTR]) {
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
    entering = false;

    if (wasActive) {
      window.dispatchEvent(new Event("resize"));
      resizeTimers.push(
        setTimeout(() => {
          window.dispatchEvent(new Event("resize"));
        }, 150)
      );
    }
  }

  function activate(opts = {}) {
    if (active) {
      cleanup();
    }
    clearResizeTimers();

    const found = findVideoTarget(opts);
    active = true;
    if (!found) {
      return Promise.resolve();
    }

    const { element, video, isIframe } = found;

    // Capture exact on-screen video rectangle BEFORE mutating layout.
    let startRect = null;
    const rectSource = video || element;
    if (opts.animate && rectSource && typeof rectSource.getBoundingClientRect === "function") {
      const r = rectSource.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        startRect = { left: r.left, top: r.top, width: r.width, height: r.height };
      }
    }

    if (element === video && video && !video.controls) {
      modifiedVideo = video;
      previousControls = video.controls;
      video.controls = true;
    }

    const root = document.head || document.documentElement;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = buildStyles(Boolean(isIframe));
    root.appendChild(style);

    const backdrop = document.createElement("div");
    backdrop.id = BACKDROP_ID;
    (document.body || document.documentElement).appendChild(backdrop);

    element.setAttribute(TARGET_ATTR, "1");

    if (video && element !== document.body && element !== document.documentElement) {
      video.setAttribute(VIDEO_ATTR, "1");
      if (video !== element) {
        let inner = video.parentElement;
        while (inner && inner !== element && inner !== document.body && inner !== document.documentElement) {
          inner.setAttribute(INNER_ATTR, "1");
          inner = inner.parentElement;
        }
      }
    } else if (video) {
      video.setAttribute(VIDEO_ATTR, "1");
    }

    let parent = element.parentElement;
    while (parent && parent !== document.body && parent !== document.documentElement) {
      parent.setAttribute(ANCESTOR_ATTR, "1");
      parent = parent.parentElement;
    }

    document.addEventListener("keydown", onEscapeKeyDown, true);
    window.postMessage({ source: "spacescreen-bridge", type: "SYNC_ENTER" }, "*");

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const shouldFlip = Boolean(
      opts.animate &&
        startRect &&
        vw > 0 &&
        vh > 0 &&
        (startRect.width < vw * 0.98 || startRect.height < vh * 0.98)
    );

    if (!shouldFlip) {
      backdrop.style.opacity = "1";
      window.dispatchEvent(new Event("resize"));
      resizeTimers.push(
        setTimeout(() => {
          window.dispatchEvent(new Event("resize"));
        }, 300)
      );
      return Promise.resolve();
    }

    // Safari-style aspect-preserving GPU FLIP zoom from video rect to full viewport.
    const scale = Math.min(startRect.width / vw, startRect.height / vh, 1);
    const dx = startRect.left + startRect.width / 2 - vw / 2;
    const dy = startRect.top + startRect.height / 2 - vh / 2;

    element.style.willChange = "transform";
    element.style.transformOrigin = "center center";
    element.style.transition = "none";
    element.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${scale})`;

    // Force style flush so the browser commits the starting transform before transitioning.
    void element.offsetWidth;

    return new Promise((resolve) => {
      pendingFlipResolve = resolve;

      requestAnimationFrame(() => {
        if (!active) {
          if (pendingFlipResolve === resolve) {
            pendingFlipResolve = null;
          }
          resolve();
          return;
        }
        backdrop.style.opacity = "1";
        element.style.transition = "transform 260ms cubic-bezier(0.22, 1, 0.36, 1)";
        element.style.transform = "translate3d(0, 0, 0) scale(1)";

        const doneTimer = setTimeout(() => {
          if (pendingFlipResolve === resolve) {
            pendingFlipResolve = null;
          }
          if (active) {
            clearInlineFlipStyles(element);
            window.dispatchEvent(new Event("resize"));
          }
          resolve();
        }, 275);
        resizeTimers.push(doneTimer);
      });
    });
  }

  function onWindowMessage(event) {
    if (!event || event.source !== window || !event.data) return;
    if (event.data.source !== "spacescreen-main") return;

    if (event.data.type === "ENTER_REQUEST") {
      lastInterceptTime = Date.now();
      if (entering) return;
      entering = true;
      activate({ animate: true }).then(() => {
        entering = false;
        if (!active) return;
        safeSendMessage(
          {
            type: "ENTER_FROM_PAGE",
            isTopFrame: window === window.top
          },
          true
        );
      });
      return;
    }

    if (event.data.type === "EXIT_REQUEST") {
      lastInterceptTime = Date.now();
      // Keep the cinema viewport intact until macOS completes the Space exit slide.
      safeSendMessage({ type: "EXIT_SPACE" }, false);
    }
  }

  function onKeyDownFallback(e) {
    if (e.defaultPrevented) return;
    if (e.key !== "f" && e.key !== "F") return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (isEditable(e.target) || isEditable(document.activeElement)) return;

    if (fFallbackTimer) {
      clearTimeout(fFallbackTimer);
    }

    fFallbackTimer = setTimeout(() => {
      fFallbackTimer = null;
      if (Date.now() - lastInterceptTime < 150) {
        return;
      }
      if (active) {
        safeSendMessage({ type: "EXIT_SPACE" }, false);
        return;
      }
      if (entering) return;
      if (findBestVideo()) {
        entering = true;
        activate({ animate: true }).then(() => {
          entering = false;
          if (!active) return;
          safeSendMessage(
            {
              type: "ENTER_FROM_PAGE",
              isTopFrame: window === window.top
            },
            true
          );
        });
      }
    }, 60);
  }

  function onRuntimeMessage(msg, _sender, sendResponse) {
    if (!msg) return;
    if (msg.type === "PREPARE_FLIP_ENTER") {
      if (active) {
        sendResponse({ ready: true });
        return true;
      }
      entering = true;
      activate({ animate: true }).then(() => {
        entering = false;
        sendResponse({ ready: true });
      });
      return true;
    }
    if (msg.type === "ACTIVATE_VIEWPORT") {
      activate({ expandIframe: Boolean(msg.expandIframe), animate: false });
      return;
    }
    if (msg.type === "REFRESH_LAYOUT") {
      if (active) {
        window.dispatchEvent(new Event("resize"));
      }
      return;
    }
    if (msg.type === "CLEANUP_VIEWPORT") {
      cleanup();
      window.postMessage({ source: "spacescreen-bridge", type: "SYNC_EXIT" }, "*");
    }
  }

  window.addEventListener("message", onWindowMessage);
  document.addEventListener("keydown", onKeyDownFallback, false);
  chrome.runtime.onMessage.addListener(onRuntimeMessage);

  window.__spaceScreenBridgeTeardown = () => {
    clearResizeTimers();
    if (fFallbackTimer) {
      clearTimeout(fFallbackTimer);
      fFallbackTimer = null;
    }
    window.removeEventListener("message", onWindowMessage);
    document.removeEventListener("keydown", onKeyDownFallback, false);
    document.removeEventListener("keydown", onEscapeKeyDown, true);
    try {
      chrome.runtime.onMessage.removeListener(onRuntimeMessage);
    } catch {
      // Ignore if context is already invalidated.
    }
  };
})();
