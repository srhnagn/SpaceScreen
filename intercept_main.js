(() => {
  if (window.__spaceScreenMain) return;
  window.__spaceScreenMain = true;

  const origRequestFullscreen = Element.prototype.requestFullscreen;
  const origWebkitRequestFullscreen = Element.prototype.webkitRequestFullscreen;
  const origWebkitRequestFullScreen = Element.prototype.webkitRequestFullScreen;
  const origWebkitEnterFullscreen = HTMLVideoElement.prototype.webkitEnterFullscreen;

  const origExitFullscreen = Document.prototype.exitFullscreen;
  const origWebkitExitFullscreen = Document.prototype.webkitExitFullscreen;
  const origWebkitCancelFullScreen = Document.prototype.webkitCancelFullScreen;

  const origFsElDesc = Object.getOwnPropertyDescriptor(Document.prototype, "fullscreenElement");
  const origWebkitFsElDesc = Object.getOwnPropertyDescriptor(Document.prototype, "webkitFullscreenElement");
  const origWebkitCurFsElDesc = Object.getOwnPropertyDescriptor(Document.prototype, "webkitCurrentFullScreenElement");
  const origFsDesc = Object.getOwnPropertyDescriptor(Document.prototype, "fullscreen");
  const origWebkitIsFsDesc = Object.getOwnPropertyDescriptor(Document.prototype, "webkitIsFullScreen");

  let spoofedElement = null;

  function isVisibleVideo(v) {
    if (!v || typeof v.getBoundingClientRect !== "function") return false;
    const rect = v.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function findVideoDeep(root, depth, requireVisible) {
    if (!root || depth > 5) return false;
    if (typeof root.querySelectorAll === "function") {
      const vids = root.querySelectorAll("video");
      for (let i = 0; i < vids.length; i += 1) {
        if (!requireVisible || isVisibleVideo(vids[i])) return true;
      }
      const all = root.querySelectorAll("*");
      for (let i = 0; i < all.length; i += 1) {
        const sr = all[i].shadowRoot;
        if (sr && findVideoDeep(sr, depth + 1, requireVisible)) return true;
      }
    }
    return false;
  }

  function hasVideoInTree(el) {
    if (!el) return false;
    if (el instanceof HTMLVideoElement) return true;
    if (el === document.documentElement || el === document.body) {
      return findVideoDeep(document, 0, true);
    }
    if (typeof el.querySelector === "function" && el.querySelector("video")) {
      return true;
    }
    if (el.shadowRoot && findVideoDeep(el.shadowRoot, 0, false)) {
      return true;
    }
    return findVideoDeep(el, 0, false);
  }

  function dispatchFsChange(target) {
    try {
      const evt1 = new Event("fullscreenchange", { bubbles: true, cancelable: false });
      const evt2 = new Event("webkitfullscreenchange", { bubbles: true, cancelable: false });
      if (target && target.isConnected && target !== document) {
        target.dispatchEvent(evt1);
        target.dispatchEvent(evt2);
      }
      document.dispatchEvent(new Event("fullscreenchange", { bubbles: true, cancelable: false }));
      document.dispatchEvent(new Event("webkitfullscreenchange", { bubbles: true, cancelable: false }));
    } catch {
      // Ignore synthetic event errors.
    }
  }

  function interceptEnter(el) {
    if (!el) return Promise.resolve();
    if (spoofedElement && spoofedElement !== el) {
      try {
        spoofedElement.removeAttribute("data-spacescreen-requested");
      } catch {
        // Ignore stale node errors.
      }
    }
    try {
      el.setAttribute("data-spacescreen-requested", "1");
    } catch {
      // Ignore if attribute cannot be set.
    }
    spoofedElement = el;

    window.postMessage({ source: "spacescreen-main", type: "ENTER_REQUEST" }, "*");

    queueMicrotask(() => {
      dispatchFsChange(el);
    });

    return Promise.resolve();
  }

  function interceptExit(fallbackFn, ctx, args) {
    if (spoofedElement) {
      const prev = spoofedElement;
      try {
        prev.removeAttribute("data-spacescreen-requested");
      } catch {
        // Ignore stale node errors.
      }
      spoofedElement = null;

      window.postMessage({ source: "spacescreen-main", type: "EXIT_REQUEST" }, "*");

      queueMicrotask(() => {
        dispatchFsChange(prev);
      });

      return Promise.resolve();
    }
    if (typeof fallbackFn === "function") {
      return fallbackFn.apply(ctx, args);
    }
    return Promise.resolve();
  }

  if (typeof origRequestFullscreen === "function") {
    Element.prototype.requestFullscreen = function (...args) {
      if (hasVideoInTree(this)) {
        return interceptEnter(this);
      }
      return origRequestFullscreen.apply(this, args);
    };
  }

  if (typeof origWebkitRequestFullscreen === "function") {
    Element.prototype.webkitRequestFullscreen = function (...args) {
      if (hasVideoInTree(this)) {
        return interceptEnter(this);
      }
      return origWebkitRequestFullscreen.apply(this, args);
    };
  }

  if (typeof origWebkitRequestFullScreen === "function") {
    Element.prototype.webkitRequestFullScreen = function (...args) {
      if (hasVideoInTree(this)) {
        return interceptEnter(this);
      }
      return origWebkitRequestFullScreen.apply(this, args);
    };
  }

  if (typeof origWebkitEnterFullscreen === "function") {
    HTMLVideoElement.prototype.webkitEnterFullscreen = function () {
      return interceptEnter(this);
    };
  }

  if (typeof origExitFullscreen === "function") {
    Document.prototype.exitFullscreen = function (...args) {
      return interceptExit(origExitFullscreen, this, args);
    };
  }

  if (typeof origWebkitExitFullscreen === "function") {
    Document.prototype.webkitExitFullscreen = function (...args) {
      return interceptExit(origWebkitExitFullscreen, this, args);
    };
  }

  if (typeof origWebkitCancelFullScreen === "function") {
    Document.prototype.webkitCancelFullScreen = function (...args) {
      return interceptExit(origWebkitCancelFullScreen, this, args);
    };
  }

  function defineFsGetter(prop, origDesc, getSpoofed) {
    if (!origDesc || !origDesc.configurable) return;
    try {
      Object.defineProperty(Document.prototype, prop, {
        configurable: true,
        enumerable: origDesc.enumerable,
        get() {
          if (spoofedElement) return getSpoofed();
          return origDesc.get ? origDesc.get.call(this) : undefined;
        }
      });
    } catch {
      // Skip if property cannot be redefined.
    }
  }

  defineFsGetter("fullscreenElement", origFsElDesc, () => spoofedElement);
  defineFsGetter("webkitFullscreenElement", origWebkitFsElDesc, () => spoofedElement);
  defineFsGetter("webkitCurrentFullScreenElement", origWebkitCurFsElDesc, () => spoofedElement);
  defineFsGetter("fullscreen", origFsDesc, () => true);
  defineFsGetter("webkitIsFullScreen", origWebkitIsFsDesc, () => true);

  window.addEventListener("message", (event) => {
    if (!event || event.source !== window || !event.data) return;
    if (event.data.source !== "spacescreen-bridge") return;

    if (event.data.type === "SYNC_EXIT") {
      if (spoofedElement) {
        const prev = spoofedElement;
        try {
          prev.removeAttribute("data-spacescreen-requested");
        } catch {
          // Ignore stale node.
        }
        spoofedElement = null;
        dispatchFsChange(prev);
      }
      return;
    }

    if (event.data.type === "FALLBACK_NATIVE") {
      if (spoofedElement) {
        const prev = spoofedElement;
        try {
          prev.removeAttribute("data-spacescreen-requested");
        } catch {
          // Ignore stale node.
        }
        spoofedElement = null;
        if (typeof origRequestFullscreen === "function" && prev.isConnected) {
          try {
            origRequestFullscreen.call(prev);
          } catch {
            dispatchFsChange(prev);
          }
        } else {
          dispatchFsChange(prev);
        }
      }
      return;
    }

    if (event.data.type === "SYNC_ENTER") {
      if (!spoofedElement) {
        const target =
          document.querySelector('[data-spacescreen-target="1"]') ||
          document.querySelector('[data-spacescreen-requested="1"]');
        if (target) {
          spoofedElement = target;
          dispatchFsChange(target);
        }
      }
    }
  });
})();
