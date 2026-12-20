// Optional live check. No mocked APIs, user account or browser profile.
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.goto("http://localhost:3000");
  await page
    .locator(".hero")
    .getByRole("button", { name: "Přehrát film" })
    .click();
  await page.waitForFunction(
    () => document.querySelector("audio")?.currentTime > 1,
  );
  await button("Vpřed 10 sekund").click();
  await page.waitForFunction(
    () => document.querySelector("audio")?.currentTime > 12,
  );
  const result = await page.evaluate(async () => {
    const audio = document.querySelector("audio");
    const video = document.querySelector("video");
    const canvas = document.querySelector("canvas");
    const ctx = canvas.getContext("2d");
    const context = new AudioContext();
    await context.resume();
    const analyser = context.createAnalyser();
    context.createMediaElementSource(audio).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    let peak = 0,
      drift = 0,
      changes = 0,
      previous;
    for (let i = 0; i < 30; i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      analyser.getFloatTimeDomainData(samples);
      peak = Math.max(peak, ...samples.map(Math.abs));
      const pixels = ctx.getImageData(
        canvas.width / 2,
        canvas.height / 2,
        32,
        32,
      ).data;
      if (previous && pixels.some((v, j) => v !== previous[j])) changes++;
      previous = pixels;
      drift = Math.max(drift, Math.abs(audio.currentTime - video.currentTime));
    }
    await context.close();
    return {
      changes,
      peak,
      drift,
      mutedVideo: video.muted,
      audioEnabled: !audio.muted,
      proxy: [video, audio].every((el) =>
        new URL(el.currentSrc).pathname.startsWith("/api/media/"),
      ),
      iframes: document.querySelectorAll("iframe").length,
    };
  });
  console.log(result);
  assert.equal(result.iframes, 0);
  assert(result.mutedVideo && result.audioEnabled && result.proxy);
  assert(result.changes > 5 && result.peak > 0.001 && result.drift < 0.25);
  await button("Zavřít video").click();
  assert.equal(await page.locator("video, audio, canvas").count(), 0);
} finally {
  await browser.close();
}
