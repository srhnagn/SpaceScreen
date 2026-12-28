(() => {
  const params = new URLSearchParams(window.location.search);
  const rawId = params.get("videoTabId");
  const videoTabId = rawId !== null ? Number(rawId) : NaN;
  const title = (params.get("title") || "").trim();
  const fav = (params.get("fav") || "").trim();

  const titleEl = document.getElementById("video-title");
  if (title) {
    titleEl.textContent = title;
    document.title = `${title} — Full Screen`;
  } else {
    titleEl.textContent = "Playing in Full Screen";
    document.title = "Playing in Full Screen";
  }

  const faviconEl = document.getElementById("favicon");
  if (faviconEl && /^https?:\/\//i.test(fav)) {
    faviconEl.href = fav;
  }

  const jumpBtn = document.getElementById("jump-btn");
  jumpBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!Number.isFinite(videoTabId)) return;
    chrome.runtime.sendMessage({
      type: "FOCUS_VIDEO_SPACE",
      videoTabId
    });
  });

  document.body.addEventListener("click", () => {
    if (!Number.isFinite(videoTabId)) return;
    chrome.runtime.sendMessage({
      type: "EXIT_BY_PLACEHOLDER",
      videoTabId
    });
  });
})();
