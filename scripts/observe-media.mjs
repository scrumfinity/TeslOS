// Playwright init script. Observe detached decoders without adding any
// test hooks to the application or changing playback.
export function observeMedia() {
  const play = HTMLMediaElement.prototype.play;
  const seen = new Set();
  window.mediaEvents = {};
  window.videoSurfaces = 0;
  new MutationObserver((records) => {
    for (const r of records)
      for (const n of r.addedNodes) {
        if (
          n instanceof Element &&
          (n.matches("video,iframe,object,embed") ||
            n.querySelector("video,iframe,object,embed"))
        )
          window.videoSurfaces++;
      }
  }).observe(document, { childList: true, subtree: true });
  HTMLMediaElement.prototype.play = function () {
    if (!seen.has(this)) {
      seen.add(this);
      if (this instanceof HTMLVideoElement) {
        window.testVideo = this;
        window.testSound = this;
      } else window.testSound = this;
      for (const evt of [
        "seeking",
        "pause",
        "play",
        "waiting",
        "stalled",
        "playing",
        "error",
        "ended",
      ]) {
        this.addEventListener(evt, () => {
          const key = this.tagName + ":" + evt;
          window.mediaEvents[key] = (window.mediaEvents[key] || 0) + 1;
        });
      }
    }
    return play.call(this);
  };
}
