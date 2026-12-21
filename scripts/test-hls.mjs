// Real H.264/AAC segments and browser playback, isolated network sources.
// All requests on the simulated link share the same bandwidth budget.
import { observeMedia } from "./observe-media.mjs";
import { chromium } from "@playwright/test";
import { writeFileSync, readFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
const base = new URL(process.env.TESLOS_BASE_URL || "http://localhost:3000")
  .origin;
const dir = mkdtempSync(join(tmpdir(), "teslos-hls-"));
function ffmpeg(args) {
  execFileSync("ffmpeg", ["-loglevel", "error", ...args.split(" ")], {
    cwd: dir,
  });
}
async function run(browser, bw, mode = "muxed") {
  const page = await browser.newPage(),
    requests = {},
    media = {},
    errors = [];
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Media.enable");
  cdp.on("Media.playerPropertiesChanged", ({ playerId, properties }) => {
    for (const p of properties)
      if (
        /VideoDecoder|VideoHardware|AudioDecoder|Resolution|Framerate/.test(
          p.name,
        )
      )
        (media[playerId] ??= {})[p.name] = p.value;
  });
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 120)));
  let end = 0,
    bytes = 0;
  await page.route("**/*", async (route) => {
    const req = route.request(),
      u = new URL(req.url());
    if (u.origin === base) {
      if (u.pathname.startsWith("/api/auth/"))
        return route.fulfill({ json: null });
      return route.continue();
    }
    if (u.hostname === "v3-cinemeta.strem.io") {
      const meta = { id: "tt111", type: "movie", name: "Test film" };
      return route.fulfill({
        json: u.pathname.includes("/meta/") ? { meta } : { metas: [meta] },
      });
    }
    if (u.hostname === "addon.example")
      return route.fulfill({
        json: { streams: [{ infoHash: "c".repeat(40), name: "Fixture" }] },
      });
    if (u.pathname === "/settings")
      return route.fulfill({ json: { values: {} } });
    if (u.pathname === "/hlsv2/probe")
      return route.fulfill({
        json: {
          format: { name: "matroska" },
          streams: [
            { track: "video", codec: "h264" },
            { track: "audio", codec: "aac", channels: 2 },
          ],
        },
      });
    if (u.hostname !== "sample.example") return route.abort();
    const file = u.pathname
        .split("/")
        .at(-1)
        .replace("master.", mode === "tracks" ? "tracks." : "test."),
      data = readFileSync(join(dir, file));
    requests[file] = (requests[file] || 0) + 1;
    if (bw) {
      const now = Date.now();
      end = Math.max(now, end) + (data.length * 8) / (bw * 1000);
      await sleep(end - now);
    }
    if (mode === "stall" && file === "test1.ts") await sleep(5500);
    bytes += data.length;
    await route
      .fulfill({
        headers: {
          "access-control-allow-origin": "*",
          "cache-control": "no-store",
        },
        body: data,
        contentType: file.endsWith("m3u8")
          ? "application/vnd.apple.mpegurl"
          : "video/mp2t",
      })
      .catch(() => {});
  });
  await page.addInitScript(observeMedia);
  await page.addInitScript(() => {
    localStorage.setItem(
      "addons",
      JSON.stringify([
        { name: "Local fixture", base: "https://addon.example" },
      ]),
    );
    localStorage.setItem("teslos.service", "https://sample.example");
  });
  await page.goto(base, { waitUntil: "domcontentloaded" });
  await page
    .getByRole("button", { name: "Test film" })
    .first()
    .click({ timeout: 15000 });
  await page.locator(".torrent").first().click({ timeout: 15000 });

  if (mode === "tracks") {
    await page.waitForFunction(() => window.testVideo?.currentTime > 1);
    const button = (name) => page.getByRole("button", { name, exact: true });
    await button("Zvuková stopa").click();
    await button("English").click();
    await page.waitForFunction(() => window.testVideo.currentTime > 3);
    assert(requests["en.m3u8"] && requests["cs.m3u8"]);
    await button("Zvuková stopa").click();
    assert.equal(await button("English").locator("svg").count(), 1);
    await button("Zvuková stopa").click();
  }
  if (mode === "stall")
    await page.waitForFunction(() => window.testVideo?.currentTime > 5);
  else if (bw) await sleep(16500);
  else await page.waitForFunction(() => window.testVideo?.currentTime > 2);
  const report = await page.evaluate(async () => {
    const video = window.testVideo;
    const canvas = document.querySelector("canvas");
    const ctx = canvas.getContext("2d");
    const sample = () => ctx.getImageData(10, 10, 240, 120).data;
    const before = sample();
    await new Promise((resolve) => setTimeout(resolve, 350));
    const q = video.getVideoPlaybackQuality();
    return {
      time: video.currentTime,
      frames: q.totalVideoFrames,
      dropped: q.droppedVideoFrames,
      single: video === window.testSound && !video.isConnected,
      changed: sample().some((v, i) => v !== before[i]),
      size: [canvas.width, canvas.height],
      events: window.mediaEvents,
      surfaces: window.videoSurfaces,
    };
  });
  console.log(
    JSON.stringify({
      mode,
      bw,
      requests,
      bytes,
      report,
      media: Object.values(media),
      errors,
    }),
  );
  assert.deepEqual(errors, []);
  const decoders = Object.values(media).filter((m) => m.kVideoDecoderName);
  assert.equal(decoders.length, 1);
  if (process.env.REQUIRE_PLATFORM_DECODER === "1")
    assert.equal(decoders[0].kIsPlatformVideoDecoder, "true");
  assert(report.single && report.changed && report.surfaces === 0);
  assert(report.size[0] <= 1280 && report.size[1] <= 720);
  if (mode === "tracks") {
    assert.equal(requests["tracks.m3u8"], 1);
    assert.equal(requests["video.m3u8"], 1);
    await page.close();
    return;
  }
  if (mode === "stall") {
    assert(report.events["VIDEO:waiting"] >= 2);
    assert(report.events["VIDEO:playing"] >= 2);
  }
  assert.equal(requests["test.m3u8"], 1);
  assert.equal(report.events["VIDEO:play"], 1);
  assert(!report.events["VIDEO:pause"]);
  if (bw) assert(report.time > 12);
  await page.waitForFunction(
    () =>
      window.testVideo.buffered.length && window.testVideo.buffered.end(0) > 23,
  );
  for (let i = 0; i < 8; i++) assert.equal(requests["test" + i + ".ts"], 1);
  assert.equal(Object.keys(requests).length, 9);
  await page.getByRole("button", { name: "Zavřít video" }).click();
  await page.waitForFunction(
    () => !window.testVideo.src && window.testVideo.paused,
  );
  await page.close();
}
try {
  ffmpeg(
    "-f lavfi -i testsrc2=size=1920x1080:rate=30 -f lavfi -i sine=frequency=440:sample_rate=48000 -t 24 -c:v libx264 -b:v 4400k -preset ultrafast -pix_fmt yuv420p -g 90 -c:a aac -movflags +faststart test.mp4",
  );
  ffmpeg("-i test.mp4 -c copy -f hls -hls_time 3 -hls_list_size 0 test.m3u8");
  ffmpeg(
    "-i test.mp4 -an -c:v copy -f hls -hls_time 3 -hls_list_size 0 video.m3u8",
  );
  for (const [name, hz] of [
    ["cs", 440],
    ["en", 880],
  ])
    ffmpeg(
      "-f lavfi -i sine=frequency=" +
        hz +
        ":sample_rate=48000 -t 24 -c:a aac -f hls -hls_time 3 -hls_list_size 0 " +
        name +
        ".m3u8",
    );
  writeFileSync(
    join(dir, "tracks.m3u8"),
    `#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="Čeština",LANGUAGE="cs",DEFAULT=YES,AUTOSELECT=YES,URI="cs.m3u8"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="English",LANGUAGE="en",DEFAULT=NO,AUTOSELECT=YES,URI="en.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=4600000,CODECS="avc1.42C028,mp4a.40.2",RESOLUTION=1920x1080,AUDIO="audio"
video.m3u8
`,
  );
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    await run(browser, 0, "tracks");
    await run(browser, 0, "stall");
    for (const bandwidth of [0, 7]) await run(browser, bandwidth);
  } finally {
    await browser.close();
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
