type CanvasSink = {
  frames: () => number;
  dispose(): void;
};

export type FrameCanvas = CanvasSink & {
  draw(frame: VideoFrame): void;
};

function fit(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  w: number,
  h: number,
) {
  return Math.min(
    1,
    Math.sqrt((1920 * 1080) / (w * h)),
    Math.max(width / w, height / h),
  );
}

function present(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  source: CanvasImageSource,
  w: number,
  h: number,
  width: number,
  height: number,
) {
  // Never upscale the backing store. Bound copies from very large sources.
  const scale = fit(canvas, width, height, w, h);
  const dw = Math.max(1, Math.round(w * scale)),
    dh = Math.max(1, Math.round(h * scale));
  if (canvas.width !== dw || canvas.height !== dh) {
    canvas.width = dw;
    canvas.height = dh;
  }
  ctx.drawImage(source, 0, 0, dw, dh);
}

// Frames decoded by WebCodecs never join the document. Only this canvas
// presents them, using the same scaling rules as the native video path.
export function canvasFrameOutput(canvas: HTMLCanvasElement): FrameCanvas {
  const ctx = canvas.getContext("2d", { alpha: false, desynchronized: true });
  if (!ctx) throw Error("Canvas");
  let width = 0,
    height = 0,
    drawn = 0,
    last: VideoFrame | null = null;
  function redraw() {
    if (!last) return;
    present(
      ctx!,
      canvas,
      last,
      last.displayWidth,
      last.displayHeight,
      width,
      height,
    );
  }
  function draw(frame: VideoFrame) {
    last?.close();
    last = frame;
    if (!width || !height) {
      width = Math.max(1, canvas.clientWidth * window.devicePixelRatio);
      height = Math.max(1, canvas.clientHeight * window.devicePixelRatio);
    }
    redraw();
    drawn++;
  }
  function resize() {
    width = Math.max(1, canvas.clientWidth * window.devicePixelRatio);
    height = Math.max(1, canvas.clientHeight * window.devicePixelRatio);
    redraw();
  }
  const observer = new ResizeObserver(resize);
  resize();
  observer.observe(canvas);
  function visibility() {
    if (!document.hidden) redraw();
  }
  document.addEventListener("visibilitychange", visibility);
  return {
    draw,
    frames: () => drawn,
    dispose() {
      observer.disconnect();
      document.removeEventListener("visibilitychange", visibility);
      last?.close();
      last = null;
    },
  };
}

// The decoder never joins the document. Only this canvas presents frames.
export function canvasOutput(video: HTMLVideoElement, canvas: HTMLCanvasElement) {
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
    present(ctx!, canvas, video, w, h, width, height);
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
