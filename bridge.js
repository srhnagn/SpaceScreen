(() => {
  if (typeof window.__spaceScreenBridgeTeardown === "function") {
    try {
      window.__spaceScreenBridgeTeardown();
    } catch {
      // Ignore teardown errors from an invalidated context.
    }
  }

  const STYLE_ID = "spacescreen-style";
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
  let lastInterceptTime = 0;
  let modifiedVideo = null;
  let previousControls = null;
  let resizeTimers = [];
  let fFallbackTimer = null;

  function clearResizeTimers() {
    for (const id of resizeTimers) {
      clearTimeout(id);
    }
    resizeTimers = [];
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
${iframeRules}
${ytRules}`;
  }

  function onEscapeKeyDown(e) {
    if (!active) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      cleanup();
      window.postMessage({ source: "spacescreen-bridge", type: "SYNC_EXIT" }, "*");
      try {
        chrome.runtime.sendMessage({ type: "EXIT_SPACE" });
      } catch {
        // Ignore if extension context invalidated.
      }
    }
  }

  function cleanup() {
    clearResizeTimers();
    document.removeEventListener("keydown", onEscapeKeyDown, true);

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

  function activate(opts) {
    if (active) {
      cleanup();
    }
    clearResizeTimers();

    const found = findVideoTarget(opts);
    active = true;
    if (!found) {
      return;
    }

    const { element, video, isIframe } = found;
    if (element === video && video && !video.controls) {
      modifiedVideo = video;
      previousControls = video.controls;
      video.controls = true;
    }

    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = buildStyles(Boolean(isIframe));
    (document.head || document.documentElement).appendChild(style);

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

    window.dispatchEvent(new Event("resize"));
    resizeTimers.push(
      setTimeout(() => {
        window.dispatchEvent(new Event("resize"));
      }, 300)
    );
    resizeTimers.push(
      setTimeout(() => {
        window.dispatchEvent(new Event("resize"));
      }, 900)
    );
  }

  function measureVideoBounds() {
    if (window !== window.top) return null;

    let el = null;
    const requested = document.querySelector(`[${REQUESTED_ATTR}="1"]`);
    if (requested) {
      if (requested instanceof HTMLVideoElement) {
        el = requested;
      } else if (requested === document.documentElement || requested === document.body) {
        el = findBestVideo() || requested;
      } else {
        el = requested.querySelector("video") || requested;
      }
    } else {
      el = findBestVideo();
    }

    if (!el || typeof el.getBoundingClientRect !== "function") return null;

    const rect = el.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) return null;

    const chromeTop = Math.max(0, window.outerHeight - window.innerHeight);
    const chromeLeft = Math.max(0, Math.round(window.outerWidth - window.innerWidth));

    const availLeft = Number.isFinite(window.screen.availLeft) ? window.screen.availLeft : 0;
    const availTop = Number.isFinite(window.screen.availTop) ? window.screen.availTop : 0;
    const availWidth =
      Number.isFinite(window.screen.availWidth) && window.screen.availWidth > 0
        ? window.screen.availWidth
        : window.screen.width || 1440;
    const availHeight =
      Number.isFinite(window.screen.availHeight) && window.screen.availHeight > 0
        ? window.screen.availHeight
        : window.screen.height || 900;

    const maxWidth = Math.max(480, Math.round(availWidth * 0.9));
    const maxHeight = Math.max(270, Math.round(availHeight - 60));

    const width = Math.min(Math.max(480, Math.round(rect.width)), maxWidth);
    const height = Math.min(Math.max(270, Math.round(rect.height)), maxHeight);

    const rawLeft = Math.round(window.screenX + chromeLeft + rect.left);
    const rawTop = Math.round(window.screenY + chromeTop + rect.top);

    const left = Math.min(Math.max(rawLeft, availLeft), availLeft + Math.max(0, availWidth - width));
    const top = Math.min(Math.max(rawTop, availTop), availTop + Math.max(0, availHeight - height));

    return { left, top, width, height };
  }

  function safeSendMessage(payload, fallbackOnEnterFail = false) {
    const triggerFallback = () => {
      if (fallbackOnEnterFail) {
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
        p.catch(() => {
          triggerFallback();
        });
      }
    } catch {
      triggerFallback();
    }
  }

  function onWindowMessage(event) {
    if (!event || event.source !== window || !event.data) return;
    if (event.data.source !== "spacescreen-main") return;

    if (event.data.type === "ENTER_REQUEST") {
      lastInterceptTime = Date.now();
      const videoBounds = measureVideoBounds();
      safeSendMessage(
        {
          type: "ENTER_FROM_PAGE",
          isTopFrame: window === window.top,
          videoBounds
        },
        true
      );
      return;
    }

    if (event.data.type === "EXIT_REQUEST") {
      lastInterceptTime = Date.now();
      cleanup();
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
        cleanup();
        window.postMessage({ source: "spacescreen-bridge", type: "SYNC_EXIT" }, "*");
        safeSendMessage({ type: "EXIT_SPACE" }, false);
        return;
      }
      if (findBestVideo()) {
        const videoBounds = measureVideoBounds();
        safeSendMessage(
          {
            type: "ENTER_FROM_PAGE",
            isTopFrame: window === window.top,
            videoBounds
          },
          true
        );
      }
    }, 60);
  }

  function onRuntimeMessage(msg, _sender, sendResponse) {
    if (!msg) return;
    if (msg.type === "MEASURE_VIDEO_BOUNDS") {
      sendResponse({ videoBounds: measureVideoBounds() });
      return true;
    }
    if (msg.type === "WAIT_FOR_PAINT") {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            setTimeout(() => {
              sendResponse({ painted: true });
            }, 70);
          });
        });
      });
      return true;
    }
    if (msg.type === "ACTIVATE_VIEWPORT") {
      activate({ expandIframe: Boolean(msg.expandIframe) });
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
