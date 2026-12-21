// The decoder never joins the document. Only this canvas presents frames.
export function canvasOutput(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
) {
  const ctx = canvas.getContext("2d", { alpha: false, desynchronized: true });
  if (!ctx) throw Error("Canvas");
  let width = 0,
    height = 0,
    frame = 0,
    drawn = 0,
    lastTime = -1;
  const callbacks = typeof video.requestVideoFrameCallback === "function";

  function draw() {
    const w = video.videoWidth,
      h = video.videoHeight;
    if (!w || !h || video.readyState < 2) return;
    // Never upscale the backing store. Bound copies from very large sources.
    const scale = Math.min(
      1,
      Math.sqrt((1920 * 1080) / (w * h)),
      Math.max(width / w, height / h),
    );
    const dw = Math.max(1, Math.round(w * scale)),
      dh = Math.max(1, Math.round(h * scale));
    if (canvas.width !== dw || canvas.height !== dh) {
      canvas.width = dw;
      canvas.height = dh;
    }
    ctx!.drawImage(video, 0, 0, dw, dh);
    lastTime = video.currentTime;
    drawn++;
  }
  function resize() {
    width = Math.max(1, canvas.clientWidth * window.devicePixelRatio);
    height = Math.max(1, canvas.clientHeight * window.devicePixelRatio);
    draw();
  }
  function tick() {
    frame = 0;
    if (callbacks || lastTime !== video.currentTime) draw();
    schedule();
  }
  function schedule() {
    if (frame || video.paused || video.ended || document.hidden) return;
    frame = callbacks
      ? video.requestVideoFrameCallback(tick)
      : requestAnimationFrame(tick);
  }
  function stop() {
    if (!frame) return;
    if (callbacks) video.cancelVideoFrameCallback(frame);
    else cancelAnimationFrame(frame);
    frame = 0;
  }
  function visibility() {
    if (document.hidden) stop();
    else {
      draw();
      schedule();
    }
  }
  const observer = new ResizeObserver(resize);
  resize();
  observer.observe(canvas);
  video.addEventListener("loadeddata", draw);
  video.addEventListener("seeked", draw);
  video.addEventListener("playing", schedule);
  video.addEventListener("pause", stop);
  document.addEventListener("visibilitychange", visibility);
  return {
    frames: () => drawn,
    dispose() {
      stop();
      observer.disconnect();
      video.removeEventListener("loadeddata", draw);
      video.removeEventListener("seeked", draw);
      video.removeEventListener("playing", schedule);
      video.removeEventListener("pause", stop);
      document.removeEventListener("visibilitychange", visibility);
    },
  };
}
