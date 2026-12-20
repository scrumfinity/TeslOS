import { readFileSync } from "node:fs";
import { test, expect, type Page, type Route } from "@playwright/test";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const headers = { origin: "http://localhost:3100" };
const fixture = "tests/fixtures/pattern.webm";
async function catalog(page: Page) {
  await page.route("https://v3-cinemeta.strem.io/**", (route) => {
    const movie = { id: "tt111", name: "Test film", type: "movie" };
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
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect
    .poll(
      () =>
        page.evaluate(() => document.querySelector("audio")?.currentTime ?? 0),
      { timeout: 8000 },
    )
    .toBeGreaterThan(0.4);
  const state = await page.evaluate(() => {
    const video = document.querySelector("video")!,
      audio = document.querySelector("audio")!,
      canvas = document.querySelector("canvas")!;
    const pixels = canvas.getContext("2d")!.getImageData(0, 0, 100, 80).data;
    return {
      drift: Math.abs(audio.currentTime - video.currentTime),
      sound: !audio.muted && video.muted,
      pixels: pixels.some((v, i) => i % 4 !== 3 && v > 60),
    };
  });
  expect(state.drift).toBeLessThan(0.28);
  expect(state.sound && state.pixels).toBe(true);
  await button(page, "Pauza").click();
  await button(page, "Vpřed 10 sekund").click();
  await expect
    .poll(() =>
      page.evaluate(() => document.querySelector("audio")!.currentTime),
    )
    .toBeGreaterThan(10);
  await button(page, "Přehrát").click();
  await expect
    .poll(() =>
      page.evaluate(() => document.querySelector("video")!.currentTime),
    )
    .toBeGreaterThan(11);
  await button(page, "Ztlumit").click();
  await expect(page.locator("audio")).toHaveJSProperty("muted", true);
  await button(page, "Zavřít video").click();
  await expect(page.locator("audio")).toHaveCount(0);
}
test("local file draws frames and plays through a separate audio element", async ({
  page,
}) => {
  await catalog(page);
  await button(page, "Vlastní video").click();
  await page.locator("input[name=file]").setInputFiles(fixture);
  await button(page, "Přehrát").click();
  await verifyPlayback(page);
});
test("manifest, episode, direct stream and torrent filtering", async ({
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
  await button(page, "Example · WebM").click();
  await verifyPlayback(page);
});
test("open movie cards and recognized YouTube links render an independent canvas stream", async ({
  page,
}) => {
  await catalog(page);
  await page.route("https://upload.wikimedia.org/**", serveMovie);
  await button(page, "YouTube").click();
  await page.getByRole("button", { name: /^Sintel/ }).click();
  await expect(page.locator("video")).toHaveAttribute(
    "src",
    /upload\.wikimedia\.org.*Sintel/,
  );
  await verifyPlayback(page);
  await page.getByLabel("Vyhledávání").fill("https://youtu.be/YE7VzlLtp-4");
  await page.getByLabel("Vyhledávání").press("Enter");
  await expect(page.locator("video")).toHaveAttribute(
    "src",
    /upload\.wikimedia\.org.*Big_Buck_Bunny/,
  );
  await verifyPlayback(page);
});
test("unmatched YouTube links offer a local canvas source without loading an iframe", async ({
  page,
}) => {
  await catalog(page);
  await button(page, "YouTube").click();
  await page.getByLabel("Vyhledávání").fill("https://youtu.be/abc123def45");
  await page.getByLabel("Vyhledávání").press("Enter");
  await expect(
    page.getByRole("link", { name: "Otevřít na YouTube" }),
  ).toHaveAttribute("href", "https://www.youtube.com/watch?v=abc123def45");
  await expect(page.locator("iframe,canvas")).toHaveCount(0);
  await button(page, "Vybrat zdroj pro canvas").click();
  await page.locator("input[name=file]").setInputFiles(fixture);
  await button(page, "Přehrát").click();
  await verifyPlayback(page);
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
