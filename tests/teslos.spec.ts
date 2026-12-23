import { observeMedia } from "../scripts/observe-media.mjs";
import { readFileSync } from "node:fs";
import { test, expect, type Page, type Route } from "@playwright/test";
declare global {
  interface Window {
    testVideo: HTMLVideoElement;
    testSound: HTMLMediaElement;
    videoSurfaces: number;
    mediaEvents: Record<string, number>;
  }
}
test.beforeEach(async ({ page }) => {
  await page.addInitScript(observeMedia);
  await page.route("https://media.teslos.app/stremio/**", (route) =>
    serveStremio(route),
  );
});
test.afterEach(async ({ page }) => {
  if (!page.isClosed() && page.url().startsWith("http"))
    expect(await page.evaluate(() => window.videoSurfaces)).toBe(0);
});
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const headers = { origin: "http://localhost:3100" };
const fixture = "tests/fixtures/pattern.webm";
async function catalog(page: Page) {
  await page.route("https://v3-cinemeta.strem.io/**", (route) => {
    const movie = {
      id: "tt111",
      name: "Test film",
      type: "movie",
      trailerStreams: [{ ytId: "abc123def45" }],
    };
    const series = {
      id: "tt222",
      name: "Test show",
      type: "series",
      videos: [{ id: "tt222:1:1", season: 1, episode: 1, name: "Pilot" }],
    };
    const url = route.request().url();
    const meta = url.includes("series") ? series : movie;
    return route.fulfill({
      json: url.includes("/meta/") ? { meta } : { metas: [meta] },
    });
  });
  await page.goto("/");
}
test("mobile approval binds only the original display and cannot be replayed", async ({
  page,
  browser,
}) => {
  await catalog(page);
  const phone = await browser.newPage({
    viewport: { width: 390, height: 844 },
  });
  const stranger = await browser.newPage();
  await button(page, "Přihlásit se").click();
  const qr = page.getByRole("link", { name: "Otevřít párování" });
  await expect(qr).toBeVisible();
  const url = (await qr.getAttribute("href"))!;
  const code = new URL(url).searchParams.get("code");
  const post = (p: Page, action: string, data: object) =>
    p.request.post("http://localhost:3100/api/auth/pair/" + action, {
      headers,
      data,
    });
  const body = { code, approve: true };
  expect((await post(stranger, "decide", body)).ok()).toBe(false);
  await phone.goto(url);
  await button(phone, "Založit účet").click();
  const email = "qa" + Date.now() + "@example.com";
  await phone.getByLabel("E-mail").fill(email);
  await phone.getByLabel("Heslo").fill("local-fixture-password");
  await button(phone, "Vytvořit účet").click();
  await expect(phone.getByText(email)).toBeVisible();
  await button(phone, "Povolit přístup").click();
  await expect(phone.getByText("Připojení schváleno")).toBeVisible();
  expect((await (await post(stranger, "poll", { code })).json()).state).toBe(
    "expired",
  );
  expect((await (await post(phone, "decide", body)).json()).state).toBe(
    "expired",
  );
  await expect(button(page, "Účet")).toBeVisible({ timeout: 10000 });
  expect((await (await post(page, "poll", { code })).json()).state).toBe(
    "expired",
  );
  const addon = { name: "Private", base: "https://demo.invalid/test" };
  expect(
    (
      await phone.request.post("http://localhost:3100/api/auth/addons/change", {
        headers,
        data: { addon, remove: false },
      })
    ).ok(),
  ).toBeTruthy();
  expect(
    await (await page.request.get("/api/auth/addons/list")).json(),
  ).toEqual([addon]);
  expect(
    (
      await stranger.request.get("http://localhost:3100/api/auth/addons/list")
    ).ok(),
  ).toBe(false);
  await button(page, "Účet").click();
  await button(page, "Odhlásit zařízení").click();
  await expect(button(page, "Přihlásit se")).toBeEnabled();
  expect(
    (
      await (
        await phone.request.get("http://localhost:3100/api/auth/get-session")
      ).json()
    ).user.email,
  ).toBe(email);
  await phone.close();
  await stranger.close();
});
test("renewal invalidates old QR, approval needs same origin and denial is final", async ({
  page,
  browser,
}) => {
  const phone = await browser.newPage();
  const res = await phone.request.post(
    "http://localhost:3100/api/auth/sign-up/email",
    {
      headers,
      data: {
        name: "test",
        email: "denied" + Date.now() + "@example.com",
        password: "test-password-long",
      },
    },
  );
  expect(res.ok()).toBeTruthy();
  const start = async () =>
    (
      await (
        await page.request.post("/api/auth/pair/start", { headers, data: {} })
      ).json()
    ).code;
  const old = await start(),
    code = await start();
  const decide = (key: string, origin = headers.origin) =>
    phone.request.post("http://localhost:3100/api/auth/pair/decide", {
      headers: { origin },
      data: { code: key, approve: false },
    });
  expect((await (await decide(old)).json()).state).toBe("expired");
  expect((await decide(code, "https://example.com")).ok()).toBe(false);
  expect((await (await decide(code)).json()).state).toBe("denied");
  const poll = async () =>
    (
      await (
        await page.request.post("/api/auth/pair/poll", {
          headers,
          data: { code },
        })
      ).json()
    ).state;
  expect(await poll()).toBe("denied");
  expect(await poll()).toBe("expired");
  await phone.close();
});
const hlsFixture = "tests/fixtures/hls";
function serveStremio(route: Route) {
  const url = new URL(route.request().url());
  const path = url.pathname;
  const cors = {
    "access-control-allow-origin": "*",
    "access-control-expose-headers":
      "content-length, content-range, accept-ranges",
  };
  if (path === "/stremio/settings")
    return route.fulfill({ json: { values: {} } });
  if (path.endsWith("/master.m3u8"))
    return route.fulfill({
      headers: cors,
      contentType: "application/vnd.apple.mpegurl",
      body:
        "#EXTM3U\n" +
        '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="Test",DEFAULT=YES,AUTOSELECT=YES,URI="audio0.m3u8?mock=1"\n' +
        '#EXT-X-STREAM-INF:BANDWIDTH=100,AUDIO="audio"\n' +
        "video0.m3u8?mock=1\n",
    });
  if (path.endsWith("/video0.m3u8"))
    return route.fulfill({
      headers: cors,
      contentType: "application/vnd.apple.mpegurl",
      body: readFileSync(hlsFixture + "/video0.m3u8"),
    });
  if (path.endsWith("/audio0.m3u8"))
    return route.fulfill({
      headers: cors,
      contentType: "application/vnd.apple.mpegurl",
      body: readFileSync(hlsFixture + "/audio0.m3u8"),
    });
  const file = path.split("/").pop() || "";
  if (/^(?:video|audio)_(?:init\.mp4|seg\d+\.m4s)$/.test(file))
    return route.fulfill({
      headers: cors,
      contentType: "video/mp4",
      body: readFileSync(hlsFixture + "/" + file),
    });
  return route.fulfill({ status: 404, headers: cors, body: "" });
}
const playTime = (page: Page) =>
  page.evaluate(() => {
    if (window.testSound) return window.testSound.currentTime;
    const input = document.querySelector(
      'input[aria-label="Pozice"]',
    ) as HTMLInputElement | null;
    return Number(input?.value || 0);
  });
function serveMovie(route: Route) {
  const bytes = readFileSync(fixture);
  const start = Number(
    route
      .request()
      .headers()
      ["range"]?.match(/bytes=(\d+)/)?.[1] || 0,
  );
  return route.fulfill({
    status: 206,
    body: bytes.subarray(start),
    contentType: "video/webm",
    headers: {
      "access-control-allow-origin": "*",
      "accept-ranges": "bytes",
      "content-range":
        "bytes " + start + "-" + (bytes.length - 1) + "/" + bytes.length,
    },
  });
}
async function verifyPlayback(page: Page) {
  await expect(page.locator("iframe,video,audio,embed,object")).toHaveCount(0);
  await expect(page.locator("canvas")).toBeVisible();
  await expect.poll(() => playTime(page), { timeout: 8000 }).toBeGreaterThan(
    0.4,
  );
  const hasMedia = await page.evaluate(() => !!window.testSound);
  const state = await page.evaluate(async () => {
    const canvas = document.querySelector("canvas")!;
    const sample = () =>
      canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height)
        .data;
    const pixels = sample();
    let audible = true;
    let drift = 0;
    let sound = true;
    if (window.testSound) {
      const video = window.testVideo!,
        audio = window.testSound!;
      const context = new AudioContext();
      await context.resume();
      const analyser = context.createAnalyser();
      context.createMediaElementSource(audio).connect(analyser);
      analyser.connect(context.destination);
      const samples = new Float32Array(analyser.fftSize);
      audible = false;
      for (let i = 0; i < 6; i++) {
        await new Promise((resolve) => setTimeout(resolve, 70));
        analyser.getFloatTimeDomainData(samples);
        if (samples.some((v) => Math.abs(v) > 0.001)) audible = true;
      }
      drift = Math.abs(audio.currentTime - video.currentTime);
      sound =
        audible &&
        !audio.muted &&
        (audio === video || video.muted) &&
        !video.isConnected &&
        video.disablePictureInPicture &&
        video.disableRemotePlayback;
      await context.close();
    } else {
      await new Promise((resolve) => setTimeout(resolve, 220));
    }
    const changed = sample().some((v, i) => pixels[i] !== v);
    return {
      drift,
      sound,
      changed,
      pixels: pixels.some((v, i) => i % 4 !== 3 && v > 60),
    };
  });
  expect(state.drift).toBeLessThan(0.28);
  expect(state).toMatchObject({ sound: true, pixels: true, changed: true });
  await button(page, "Pauza").click();
  await button(page, "Vpřed 10 sekund").click();
  await expect.poll(() => playTime(page)).toBeGreaterThan(10);
  await button(page, "Přehrát").click();
  await expect.poll(() => playTime(page)).toBeGreaterThan(11);
  await button(page, "Ztlumit").click();
  if (hasMedia)
    await expect
      .poll(() => page.evaluate(() => window.testSound?.muted))
      .toBe(true);
  else await expect(button(page, "Zapnout zvuk")).toBeVisible();
  await button(page, "Zavřít video").click();
  await expect(page.locator("canvas,video,audio")).toHaveCount(0);
  if (hasMedia)
    await expect
      .poll(() =>
        page.evaluate(() =>
          [window.testVideo, window.testSound].every(
            (m) => m.paused && !m.getAttribute("src"),
          ),
        ),
      )
      .toBe(true);
}
test("local file uses one detached decoder for canvas and sound", async ({
  page,
}) => {
  await catalog(page);
  await button(page, "Vlastní video").click();
  await page.locator("input[name=file]").setInputFiles(fixture);
  await button(page, "Přehrát").click();
  await expect
    .poll(() =>
      page.evaluate(
        () => !!window.testVideo && window.testVideo === window.testSound,
      ),
    )
    .toBe(true);
  await verifyPlayback(page);
});
test("manifest, episode, direct stream and malformed torrent filtering", async ({
  page,
}) => {
  await catalog(page);
  await page.route("https://addon.example/**", (route) => {
    const url = route.request().url();
    if (url.endsWith("media.webm")) {
      return serveMovie(route);
    }
    return route.fulfill({
      json: url.endsWith("/manifest.json")
        ? { name: "Example", resources: [{ name: "stream" }] }
        : url.endsWith("/stream/series/tt222:1:1.json")
          ? {
              streams: [
                { title: "Unsupported", infoHash: "xxx" },
                { title: "External video", ytId: "abc123def45" },
                { title: "Publisher", ytId: "demo123film" },
                { url: "https://addon.example/media.webm", title: "WebM" },
              ],
            }
          : { streams: [] },
    });
  });
  await button(page, "Doplňky").click();
  await page
    .getByLabel("Odkaz na doplněk")
    .fill("stremio://addon.example/manifest.json");
  await button(page, "Přidat doplněk").click();
  await expect(button(page, "Odebrat Example")).toBeVisible();
  await button(page, "Zavřít").click();
  await page
    .getByRole("button", { name: /Test show/ })
    .first()
    .click();
  await button(page, "1. Pilot").click();
  await expect(page.getByText("Unsupported")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /External video/ }),
  ).toBeVisible();
  await button(page, "Example · Publisher").click();
  await verifyPlayback(page);
  await button(page, "Example · WebM").click();
  // Switching sources for the same episode now resumes near the end of the
  // 16-second clip. Assert that first, then rewind for the ten-second seek test.
  await expect.poll(() => playTime(page)).toBeGreaterThan(10);
  await page.getByLabel("Pozice").press("Home");
  await expect.poll(() => playTime(page)).toBeLessThan(2);
  await verifyPlayback(page);
});
test("open movie cards and recognized YouTube links render an independent canvas stream", async ({
  page,
}) => {
  await catalog(page);
  await page.route("**/api/media/*/video", serveMovie);
  await button(page, "YouTube").click();
  await page.getByRole("button", { name: /^Sintel/ }).click();
  await expect
    .poll(() => page.evaluate(() => window.testVideo?.getAttribute("src")))
    .toBe("/api/media/eRsGyueVLvQ/video");
  await verifyPlayback(page);
  await page.getByLabel("Vyhledávání").fill("https://youtu.be/YE7VzlLtp-4");
  await page.getByLabel("Vyhledávání").press("Enter");
  await expect
    .poll(() => page.evaluate(() => window.testVideo?.getAttribute("src")))
    .toBe("/api/media/YE7VzlLtp-4/video");
  await verifyPlayback(page);
});
test("unresolvable YouTube IDs show a localized error and stay on the browse screen", async ({
  page,
}) => {
  await catalog(page);
  await button(page, "YouTube").click();
  await page.getByLabel("Vyhledávání").fill("https://youtu.be/fail1234567");
  await page.getByLabel("Vyhledávání").press("Enter");
  await expect(
    page.getByText(/YouTube video se nepodařilo připravit/),
  ).toBeVisible();
  await expect(page.locator("canvas,video,iframe,audio")).toHaveCount(0);
  await expect(page.getByLabel("Vyhledávání")).toBeVisible();
});

test("YouTube cards resolve through Convex and draw WebCodecs frames without video elements", async ({
  page,
}) => {
  const clip = {
    yt: "rasterVid01",
    title: "Raster clip",
    channel: "Studio",
    channelId: "UCLA_DiR1FfKNvjuUpBHmylQ",
    thumbnail: "",
    published: "2026-01-01",
  };
  await page.route("**/api/youtube?*", (route) =>
    route.fulfill({ json: { channels: [], videos: [clip] } }),
  );
  await catalog(page);
  await button(page, "YouTube").click();
  await page.getByLabel("Vyhledávání").fill("raster test");
  await page.getByLabel("Vyhledávání").press("Enter");
  await page.getByRole("button", { name: /Raster clip/ }).click();
  await expect(page.getByRole("status")).toContainText("Připravuji video");
  await expect(page.locator("canvas")).toBeVisible();
  const canvas = page.locator("canvas");
  const bright = () =>
    page.evaluate(() => {
      const c = document.querySelector("canvas");
      if (!c || !c.width || !c.height) return 0;
      const data = c
        .getContext("2d")!
        .getImageData(0, 0, c.width, c.height).data;
      let count = 0;
      for (let i = 0; i < data.length; i += 4)
        if (data[i] > 60 || data[i + 1] > 60 || data[i + 2] > 60) count++;
      return count;
    });
  await expect.poll(bright, { timeout: 10000 }).toBeGreaterThan(100);
  await expect(page.locator(".loading-title")).toHaveCount(0);
  await expect(page.locator(".player")).toHaveClass(/yt-theme/);
  const position = page.getByLabel("Pozice");
  await expect(position).toBeEnabled();
  await position.evaluate((el: HTMLInputElement) => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!;
    setter.call(el, "4");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect
    .poll(() => page.locator(".timeline span").first().innerText())
    .toBe("00:04");
  await expect.poll(bright, { timeout: 10000 }).toBeGreaterThan(100);
  const first = await canvas.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  await expect
    .poll(() => canvas.evaluate((c: HTMLCanvasElement) => c.toDataURL()), {
      timeout: 8000,
    })
    .not.toBe(first);
  await expect(page.locator("iframe,video,audio,embed,object")).toHaveCount(0);
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const key = Object.keys(localStorage).find((k) =>
            k.startsWith("teslos.watching."),
          );
          if (!key) return 0;
          const rows = JSON.parse(localStorage.getItem(key) || "[]");
          return rows.find((r: { videoId: string }) => r.videoId === "rasterVid01")
            ?.position || 0;
        }),
      { timeout: 8000 },
    )
    .toBeGreaterThan(0.4);
  const stats = await (
    await page.request.get("http://localhost:3552/stats")
  ).json();
  expect(stats.resolve.rasterVid01).toBe(1);
  await button(page, "Zavřít video").click();
  await expect(page.locator("canvas,iframe,video,audio")).toHaveCount(0);
  await page.getByRole("button", { name: /Raster clip/ }).click();
  await expect(page.locator("canvas")).toBeVisible();
  await expect.poll(bright, { timeout: 10000 }).toBeGreaterThan(100);
  const cached = await (
    await page.request.get("http://localhost:3552/stats")
  ).json();
  expect(cached.resolve.rasterVid01).toBe(1);
  await button(page, "Zavřít video").click();
});
test("existing credentials reject a wrong password and accept the registered one", async ({
  page,
}) => {
  const email = "login" + Date.now() + "@example.com";
  const account = { email, password: "local-test-password", name: "Tester" };
  const registration = await page.request.post("/api/auth/sign-up/email", {
    headers,
    data: account,
  });
  expect(registration.ok()).toBeTruthy();
  expect(
    (await page.request.post("/api/auth/sign-out", { headers, data: {} })).ok(),
  ).toBeTruthy();
  await catalog(page);
  await button(page, "Přihlásit se").click();
  await button(page, "Přihlásit se na této obrazovce").click();
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Heslo").fill("wrong-password");
  const login = page
    .getByRole("dialog")
    .getByRole("button", { name: "Přihlásit se", exact: true });
  await login.click();
  await expect(page.getByText("Zkontrolujte e-mail a heslo.")).toBeVisible();
  await page.getByLabel("Heslo").fill(account.password);
  await login.click();
  await expect(button(page, "Účet")).toBeVisible();
});
test("invalid direct links and unreachable media show actionable errors", async ({
  page,
}) => {
  await catalog(page);
  await button(page, "Vlastní video").click();
  await page.locator("input[name=video]").fill("http://example.com/file");
  await button(page, "Přehrát").click();
  await expect(
    page.getByText("Vyberte soubor nebo přímou HTTPS adresu."),
  ).toBeVisible();
  await page.route("https://example.com/file", (r) => r.abort());
  await page.locator("input[name=video]").fill("https://example.com/file");
  await button(page, "Přehrát").click();
  await expect(page.getByText(/Zdroj se nepodařilo přehrát/)).toBeVisible();
  await button(page, "Zavřít video").click();
});

test("separate uploaded sound file is decoded and stays synchronized", async ({
  page,
}) => {
  await catalog(page);
  await button(page, "Vlastní video").click();
  await page.locator("input[name=file]").setInputFiles(fixture);
  await page
    .locator("input[name=audioFile]")
    .setInputFiles("tests/fixtures/tone.ogg");
  await button(page, "Přehrát").click();
  await expect
    .poll(() => page.evaluate(() => window.testSound?.src))
    .toMatch(/^blob:/);
  expect(
    await page.evaluate(() => window.testVideo.src !== window.testSound.src),
  ).toBe(true);
  await verifyPlayback(page);
});

test("Stremio device response loads the library and uses its addon until disconnected", async ({
  page,
}) => {
  const code = "TESTCODE",
    authKey = "test-key-only-in-memory";
  await page.route("https://link.stremio.com/api/v2/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/create"))
      return route.fulfill({
        json: { result: { code, link: "https://link.stremio.com/" + code } },
      });
    expect(url.searchParams.get("code")).toBe(code);
    return route.fulfill({ json: { result: { authKey } } });
  });
  await page.route("https://addon.example/**", (route) => {
    if (route.request().url().endsWith("media.webm")) return serveMovie(route);
    expect(route.request().url()).toBe(
      "https://addon.example/stream/movie/tt111.json",
    );
    return route.fulfill({
      json: {
        streams: [{ url: "https://addon.example/media.webm", title: "WebM" }],
      },
    });
  });
  await catalog(page);
  await button(page, "Připojit Stremio").click();
  await expect(
    page.getByRole("link", { name: "Přihlásit se ve Stremiu" }),
  ).toHaveAttribute("href", "https://link.stremio.com/" + code);
  await expect(button(page, "Účet Stremio")).toBeVisible({ timeout: 10000 });
  const cookie = (await page.context().cookies()).find(
    (c) => c.name === "teslos.stremio",
  );
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.expires).toBeGreaterThan(Date.now() / 1000);
  expect(cookie?.value).not.toContain(authKey);
  await page.reload();
  await expect(button(page, "Účet Stremio")).toBeVisible();
  await button(page, "Doplňky").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Example", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Other", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Subtitles", { exact: true })).toBeVisible();
  await expect(dialog.getByText(/Unsafe|Duplicate/)).toHaveCount(0);
  await button(page, "Zavřít").click();
  await button(page, "Knihovna").click();
  await expect(page.getByText("Deleted movie")).toHaveCount(0);
  await button(page, "Linked movie").click();
  await button(page, "Example · WebM").click();
  await verifyPlayback(page);
  await button(page, "Zpět").click();
  await button(page, "Účet Stremio").click();
  await expect(page.getByText("Doplňky se streamy · 1")).toBeVisible();
  let partial = true;
  await page.route("**/api/auth/stremio/session", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    if (data) {
      data.addons = [];
      data.missing = partial ? ["doplňky"] : [];
    }
    return route.fulfill({ response, json: data });
  });
  await button(page, "Obnovit knihovnu a doplňky").click();
  await expect(dialog.getByText("Nepodařilo se načíst doplňky.")).toBeVisible();
  await expect(dialog.getByText("Doplňky se streamy · 1")).toBeVisible();
  partial = false;
  await button(page, "Obnovit knihovnu a doplňky").click();
  await expect(dialog.getByText("Doplňky se streamy · 0")).toBeVisible();
  await button(page, "Odpojit na této obrazovce").click();
  await expect(button(page, "Připojit Stremio")).toBeVisible();
  await expect(page.getByText("Linked movie")).toHaveCount(0);
  await page.reload();
  await expect(button(page, "Připojit Stremio")).toBeEnabled();
  expect(
    (await page.context().cookies()).some((c) => c.name === "teslos.stremio"),
  ).toBe(false);
  expect(
    await page.evaluate(() => JSON.stringify([localStorage, sessionStorage])),
  ).not.toContain(authKey);
});

test("Stremio follows a signed-in account across devices and stays isolated", async ({
  page,
  browser,
}) => {
  const other = await browser.newPage();
  const session = (
    device: Page,
    owner: string | null,
    task: string,
    authKey?: string,
  ) =>
    device.request.post("http://localhost:3100/api/auth/stremio/session", {
      headers,
      data: { owner, task, authKey },
    });
  const authKey = "test-key-only-in-memory";
  const credentials = {
    email: "link" + Date.now() + "@example.com",
    password: "local-test-password",
  };
  expect((await session(page, null, "connect", authKey)).ok()).toBeTruthy();
  const signed = await page.request.post("/api/auth/sign-up/email", {
    headers,
    data: { ...credentials, name: "tester" },
  });
  const owner = (await signed.json()).user.id;
  await page.addInitScript(() =>
    localStorage.setItem(
      "addons",
      JSON.stringify([{ name: "Local", base: "https://local.example" }]),
    ),
  );
  await catalog(page);
  await button(page, "Účet Stremio").click();
  await button(page, "Převést připojení k účtu TeslOS").click();
  await expect(button(page, "Odpojit Stremio od účtu")).toBeEnabled();
  await button(page, "Zavřít").click();
  await button(page, "Doplňky").click();
  await button(page, "Přidat k účtu Local").click();
  await expect(button(page, "Odebrat Local")).toBeVisible();
  await button(page, "Zavřít").click();
  await button(page, "Účet Stremio").click();
  expect((await session(other, owner, "sync")).status()).toBe(409);
  expect(await (await session(other, null, "sync")).json()).toBeNull();
  const login = await other.request.post(
    "http://localhost:3100/api/auth/sign-in/email",
    { headers, data: credentials },
  );
  expect(login.ok()).toBeTruthy();
  const restored = await session(other, owner, "sync");
  expect(await restored.text()).not.toContain(authKey);
  expect((await restored.json()).addons).toHaveLength(3);
  await catalog(other);
  await expect(button(other, "Účet Stremio")).toBeVisible();
  await button(other, "Doplňky").click();
  await expect(
    other.getByRole("dialog").getByText("Example", { exact: true }),
  ).toBeVisible();
  await expect(button(other, "Odebrat Local")).toBeVisible();
  await button(other, "Zavřít").click();
  await button(other, "Účet").click();
  await button(other, "Odhlásit zařízení").click();
  await expect(button(other, "Připojit Stremio")).toBeEnabled();
  await button(page, "Odpojit Stremio od účtu").click();
  await expect(button(page, "Připojit Stremio")).toBeEnabled();
  expect(await (await session(page, owner, "sync")).json()).toBeNull();
  await other.close();
});

test("a slow add-on cannot block results and an unavailable service never starts media", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      "addons",
      JSON.stringify([
        { name: "Slow", base: "https://slow.example" },
        { name: "Fast", base: "https://fast.example" },
      ]),
    ),
  );
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("https://slow.example/**", async (route) => {
    await pending;
    await route.fulfill({ json: { streams: [] } });
  });
  await page.route("https://fast.example/**", (route) =>
    route.fulfill({
      json: { streams: [{ infoHash: "a".repeat(40), name: "HD" }] },
    }),
  );
  await page.route("https://media.teslos.app/stremio/**", (route) =>
    route.abort(),
  );
  await catalog(page);
  await button(page, "Test show").first().click();
  await button(page, "1. Pilot").click();
  try {
    await expect(page.locator(".torrent")).toBeVisible();
    await expect(page.getByText("Hledám zdroje…")).toBeVisible();
  } finally {
    release();
  }
  await expect(page.getByText("Hledám zdroje…")).toHaveCount(0);
  await page.locator(".torrent").click();
  await expect(page.locator(".torrents").getByRole("alert")).toContainText(
    "Stremio Service není dostupná",
  );
  await expect(page.locator("video, audio, iframe")).toHaveCount(0);
});
test("temporary Stremio history opens the correct episode, preserves file 0 and resumes on canvas", async ({
  page,
}) => {
  const connected = await page.request.post("/api/auth/stremio/session", {
    headers,
    data: { task: "connect", authKey: "test-key-only-in-memory", owner: null },
  });
  expect(connected.ok()).toBeTruthy();
  const hash = "AB".repeat(20);
  const trackers = [
    "tracker:https://tracker.example/path?a=1&b=2",
    "dht:" + hash,
  ];
  await page.route("https://addon.example/**", (route) => {
    expect(route.request().url()).toBe(
      "https://addon.example/stream/series/tt222:1:1.json",
    );
    return route.fulfill({
      json: {
        streams: [
          {
            infoHash: hash,
            fileIdx: 0,
            sources: trackers,
            name: "Example HD",
            title: "Test video",
          },
          { infoHash: hash, fileIdx: "bogus", name: "Invalid" },
          ...Array.from({ length: 15 }, (_, i) => ({
            infoHash: (i + 1).toString(16).repeat(40),
            name: "Example SD",
            title: "Clip " + i,
          })),
        ],
      },
    });
  });
  let serviceCalls = 0;
  const paths: string[] = [];
  await page.route("https://media.teslos.app/stremio/**", (route) => {
    const url = new URL(route.request().url());
    serviceCalls++;
    if (url.pathname === "/stremio/settings")
      return route.fulfill({ json: { values: {} } });
    if (url.pathname.endsWith("/master.m3u8")) {
      const media = new URL(url.searchParams.get("mediaURL")!);
      paths.push(media.pathname);
      if (media.pathname.endsWith("/0"))
        expect(media.searchParams.getAll("tr")).toEqual(trackers);
    }
    return serveStremio(route);
  });
  await catalog(page);
  const row = page.locator(".watching");
  await expect(row.locator(".poster")).toHaveCount(2);
  await expect(row.locator(".poster").first()).toHaveText(/In progress series/);
  await expect(row.locator("progress").first()).toHaveAttribute("value", "25");
  await button(page, "Zobrazit vše").click();
  await expect(row.locator(".expanded")).toBeVisible();
  await button(page, "Pokračovat · In progress series").click();
  await expect(button(page, "1. Pilot")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByText("Torrenty · 16")).toBeVisible();
  await expect(button(page, "Přidat doplněk")).toHaveCount(0);
  await expect(page.locator(".torrent")).toHaveCount(12);
  await page.getByLabel("Filtrovat torrenty").fill("HD");
  await expect(page.locator(".torrent")).toHaveCount(1);
  expect(serviceCalls).toBe(0);
  await page.locator(".torrent").click();
  await expect.poll(() => playTime(page)).toBeGreaterThan(4);
  expect(paths).toContain("/stremio/" + hash.toLowerCase() + "/0");
  await verifyPlayback(page);
  await page.getByLabel("Filtrovat torrenty").fill("Clip 0");
  await page.locator(".torrent").click();
  await expect
    .poll(() => paths)
    .toContain("/stremio/" + "1".repeat(40) + "/-1");
  await button(page, "Zavřít video").click();
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(
    hash.toLowerCase(),
  );
  await button(page, "Knihovna").click();
  await expect(page.getByText("In progress series")).toHaveCount(0);
});

test("a local title resumes after a reload and leaves the row on completion", async ({
  page,
}) => {
  await catalog(page);
  await page.route("**/api/media/tt111/video", serveMovie);
  await page.route("**/api/media/tt111/audio", serveMovie);
  await button(page, "Test film").first().click();
  await button(page, "Přehrát ze serveru").click();
  await verifyPlayback(page);
  await page.reload();
  const card = button(page, "Pokračovat · Test film");
  await expect(card).toBeVisible();
  await card.click();
  await expect
    .poll(() => page.evaluate(() => window.testVideo?.currentTime || 0))
    .toBeGreaterThan(10);
  await expect
    .poll(() => page.evaluate(() => window.testSound?.currentTime || 0))
    .toBeGreaterThan(10);
  await expect
    .poll(
      () =>
        page.evaluate(() => window.testVideo?.ended || window.testSound?.ended),
      { timeout: 8500 },
    )
    .toBeTruthy();
  await button(page, "Zavřít video").click();
  await expect(card).toHaveCount(0);
});

test("Stremio artwork keeps color in the hero and on focused cards", async ({
  page,
}) => {
  await catalog(page);
  await expect(page.locator("nav img")).toHaveAttribute("src", "/stremio.png");
  await expect(page.locator(".art")).toHaveCSS("filter", "none");
  const poster = page.locator(".poster").first();
  const cover = poster.locator(".cover");
  await expect(cover).toHaveCSS("filter", "none");
  await poster.focus();
  await poster.hover();
  await expect(cover).not.toHaveCSS("filter", /grayscale/);
});

test("YouTube search, filters, channel uploads and paging", async ({
  page,
}) => {
  const id = "UCLA_DiR1FfKNvjuUpBHmylQ";
  const channel = { id, title: "Space", handle: "@space", avatar: "" };
  const video = {
    yt: "abc123def45",
    title: "First clip",
    channel: "Space",
    channelId: id,
    thumbnail: "",
    published: "2026-01-01",
  };
  await page.route("**/api/youtube?*", (route) => {
    const args = new URL(route.request().url()).searchParams;
    if (args.has("q")) expect(args.get("q")).toBe("documentary");
    const kind = args.get("kind");
    const more = args.has("page");
    return route.fulfill({
      json: {
        channels: kind === "video" ? [] : [channel],
        videos:
          kind === "channel"
            ? []
            : [
                more
                  ? { ...video, yt: "second12345", title: "Second clip" }
                  : video,
              ],
        next: more ? undefined : "next",
      },
    });
  });
  await catalog(page);
  await button(page, "YouTube").click();
  await expect(button(page, "Vložit odkaz")).toHaveCount(0);
  const search = page.getByLabel("Vyhledávání");
  await search.fill("documentary");
  await search.press("Enter");
  await expect(page.locator(".grid").getByText("First clip")).toBeVisible();
  await page.locator(".grid .cover").first().hover();
  await expect(page.locator(".grid .cover").first()).not.toHaveCSS(
    "filter",
    /grayscale/,
  );
  await button(page, "Videa").click();
  await expect(page.locator(".author")).toHaveCount(0);
  await button(page, "Kanály").click();
  await page.locator(".author").click();
  await expect(
    page.getByRole("heading", { name: "Nejnovější videa" }),
  ).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(page.getByText("Second clip")).toBeVisible({ timeout: 8000 });
  await expect(page.getByText("First clip")).toBeVisible();
  await button(page, "Zpět na výsledky").click();
  await expect(button(page, "Kanály")).toBeVisible();
});

test("publisher media starts directly on canvas and missing sources offer file selection", async ({
  page,
}) => {
  const clip = {
    yt: "demo123film",
    title: "Publisher edition",
    channel: "Studio",
    channelId: "UCLA_DiR1FfKNvjuUpBHmylQ",
    thumbnail: "",
    published: "2026-01-01",
  };
  await page.route("**/api/media/demo123film/video", serveMovie);
  await page.route("**/api/youtube?*", (route) =>
    route.fulfill({
      json: {
        channels: [],
        videos: [clip, { ...clip, yt: "other123vid", title: "External" }],
      },
    }),
  );
  await catalog(page);
  await button(page, "YouTube").click();
  const search = page.getByLabel("Vyhledávání");
  await search.fill("test titles");
  await search.press("Enter");
  await expect(
    page.getByRole("button", { name: /External · YouTube/ }),
  ).toBeVisible();
  await button(page, "Publisher edition · Canvas").click();
  await expect
    .poll(() => page.evaluate(() => window.testVideo?.getAttribute("src")))
    .toBe("/api/media/demo123film/video");
  await verifyPlayback(page);
});

test("Stremio server tracks use canvas and an audio element, and trailers require a canvas source", async ({
  page,
}) => {
  await catalog(page);
  await page.route("**/api/media/tt111/video", serveMovie);
  await page.route("**/api/media/tt111/audio", (r) =>
    r.fulfill({ path: "tests/fixtures/tone.ogg", contentType: "audio/ogg" }),
  );
  await page.getByRole("button", { name: "Test film" }).first().click();
  await expect(button(page, "Trailer")).toBeVisible();
  await button(page, "Přehrát ze serveru").click();
  await expect
    .poll(() => page.evaluate(() => window.testVideo?.getAttribute("src")))
    .toBe("/api/media/tt111/video");
  await expect
    .poll(() => page.evaluate(() => window.testSound?.getAttribute("src")))
    .toBe("/api/media/tt111/audio");
  await verifyPlayback(page);
});
test("media relay rejects unknown sources, tracks and invalid byte ranges", async ({
  request,
}) => {
  expect(
    (
      await request.get("/api/media/unknown/video?url=https://example.org")
    ).status(),
  ).toBe(404);
  expect((await request.get("/api/media/tt111/other")).status()).toBe(404);
  expect(
    (
      await request.get("/api/media/tt111/video", {
        headers: { range: "bytes=5-8,12-19" },
      })
    ).status(),
  ).toBe(416);
});

test("overlay controls change audio, captions, playback speed and framing", async ({
  page,
}) => {
  await catalog(page);
  await button(page, "Vlastní video").click();
  await page.locator("input[name=file]").setInputFiles(fixture);
  await button(page, "Přehrát").click();
  await expect
    .poll(() => page.evaluate(() => window.testSound?.currentTime || 0))
    .toBeGreaterThan(0.4);
  const level = page.getByLabel("Hlasitost");
  await level.press("Home");
  await expect
    .poll(() => page.evaluate(() => window.testSound?.muted))
    .toBe(true);
  await level.press("ArrowRight");
  await expect
    .poll(() => page.evaluate(() => window.testSound?.volume))
    .toBe(0.01);
  await expect
    .poll(() => page.evaluate(() => window.testSound?.muted))
    .toBe(false);
  await level.press("End");
  await button(page, "Pauza").click();
  await button(page, "Titulky").click();
  await page.getByLabel("Soubor titulků").setInputFiles({
    name: "movie.srt",
    mimeType: "application/x-subrip",
    buffer: Buffer.from(
      "1\r\n00:00:00,010 --> 00:00:15,000\r\n<i>Zkouška</i>\r\n",
    ),
  });
  await expect(page.locator(".sub-line")).toHaveText("Zkouška");
  await page.getByLabel("Velikost titulků").press("End");
  await expect(page.getByText("Velikost · 180 %")).toBeVisible();
  await page.getByLabel("Posun titulků").press("End");
  await expect(page.locator(".sub-line")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.locator("canvas")).toBeVisible();
  await button(page, "Rychlost přehrávání").click();
  await button(page, "1.5×").click();
  await expect
    .poll(() => page.evaluate(() => window.testSound?.playbackRate))
    .toBe(1.5);
  await expect
    .poll(() => page.evaluate(() => window.testVideo?.playbackRate))
    .toBe(1.5);
  await button(page, "Další možnosti").click();
  await button(page, "Vyplnit obrazovku").click();
  await expect(page.locator("canvas")).toHaveCSS("object-fit", "cover");
  await page.setViewportSize({ width: 375, height: 660 });
  const bounds = await button(page, "Další možnosti").boundingBox();
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(375);
  await button(page, "Zavřít video").click();
});

test("title logo loads progressively, subtitle add-ons load only on demand", async ({
  page,
}) => {
  await page.request.post("/api/auth/stremio/session", {
    headers,
    data: { task: "connect", owner: null, authKey: "test-key-only-in-memory" },
  });
  await page.route("https://images.metahub.space/**", (route) =>
    route.fulfill({ path: "public/stremio.png", contentType: "image/png" }),
  );
  await page.route("https://addon.example/**", (r) =>
    r.fulfill({ json: { streams: [] } }),
  );
  let loads = 0;
  await page.route("https://subs.example/subtitles/movie/tt111.json", (r) => {
    loads++;
    return r.fulfill({
      json: {
        subtitles: [{ url: "https://subs.example/test.vtt", lang: "ces" }],
      },
    });
  });
  await page.route("https://subs.example/test.vtt", (r) =>
    r.fulfill({
      contentType: "text/vtt",
      body: "WEBVTT\n\n00:00.010 --> 00:15.000\nAhoj!\n",
    }),
  );
  let release!: () => void;
  const wait = new Promise<void>((r) => {
    release = r;
  });
  await page.route("**/api/media/tt111/video", async (r) => {
    await wait;
    await serveMovie(r);
  });
  await page.route("**/api/media/tt111/audio", serveMovie);
  await catalog(page);
  await expect(button(page, "Účet Stremio")).toBeVisible();
  await button(page, "Test film").first().click();
  await button(page, "Přehrát ze serveru").click();
  try {
    await expect(page.locator(".logo-progress")).toBeVisible();
    await expect(page.locator(".logo-progress span")).toHaveCSS(
      "background-image",
      /tt111/,
    );
    await expect(page.locator(".logo-progress span")).toHaveCSS(
      "clip-path",
      /inset/,
    );
  } finally {
    release();
  }
  await expect(page.locator(".loading-title")).toHaveCount(0);
  await button(page, "Titulky").click();
  expect(loads).toBe(0);
  await button(page, "Najít titulky v doplňcích").click();
  await page.getByLabel("Jazyk titulků").selectOption("0");
  await expect(page.locator(".sub-line")).toHaveText("Ahoj!");
  expect(loads).toBe(1);
});

test("canvas fallback renders without frame callbacks and respects pause", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(
      HTMLVideoElement.prototype,
      "requestVideoFrameCallback",
      { value: undefined },
    );
  });
  await catalog(page);
  await button(page, "Vlastní video").click();
  await page.locator("input[name=file]").setInputFiles(fixture);
  await button(page, "Přehrát").click();
  await page.waitForFunction(() => window.testVideo?.currentTime > 0.5);
  const canvas = page.locator("canvas");
  const pixels = () => canvas.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  const first = await pixels();
  await expect.poll(pixels).not.toBe(first);
  await button(page, "Pauza").click();
  await page.waitForFunction(() => window.testVideo.paused);
  const time = await page.evaluate(() => window.testVideo.currentTime);
  await page.waitForTimeout(1300);
  expect(await page.evaluate(() => window.testVideo.currentTime)).toBe(time);
  expect(await page.evaluate(() => window.mediaEvents["VIDEO:play"])).toBe(1);
  await button(page, "Přehrát").click();
  await page.waitForFunction(
    (t) => window.testVideo.currentTime > t + 0.3,
    time,
  );
  await button(page, "Zavřít video").click();
});
