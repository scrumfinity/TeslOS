// Run against a fresh loopback-only backend. No project or cloud credentials.
import { spawn, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { once } from "node:events";

const cache = join(homedir(), ".cache", "convex", "binaries");
const binary =
  process.env.CONVEX_LOCAL_BINARY ||
  (existsSync(cache) &&
    readdirSync(cache)
      .sort()
      .reverse()
      .map((v) => join(cache, v, "convex-local-backend"))
      .find((p) => existsSync(p)));
if (!binary)
  throw Error(
    "Nastavte CONVEX_LOCAL_BINARY na cestu k convex-local-backend podle README.",
  );
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([key]) => !key.includes("CONVEX") && !key.startsWith("BETTER_AUTH"),
  ),
);
const dir = mkdtempSync(join(tmpdir(), "teslos-test-"));
const convex = resolve("node_modules/.bin/convex");
const backendOptions = [
  "--instance-name",
  "teslosqa",
  "--instance-secret",
  randomBytes(32).toString("hex"),
];
const mediaSecret = "local-test-media-secret";
const videoFixture = readFileSync(resolve("tests/fixtures/raster-video.mp4"));
const audioFixture = readFileSync(resolve("tests/fixtures/raster-audio.m4a"));
const resolveCalls = {};
const mockMedia = createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://localhost:3552");
  const cors = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "range",
    "access-control-expose-headers": "content-range, content-length, accept-ranges",
    "access-control-allow-methods": "GET, HEAD, OPTIONS",
  };
  if (req.method === "OPTIONS") {
    res.writeHead(204, cors);
    res.end();
    return;
  }
  if (url.pathname === "/stats") {
    const data = JSON.stringify({ resolve: resolveCalls });
    res.writeHead(200, { ...cors, "content-type": "application/json" });
    res.end(data);
    return;
  }
  if (url.pathname === "/resolve") {
    if (req.headers["x-teslos-secret"] !== mediaSecret) {
      res.writeHead(401, cors);
      res.end();
      return;
    }
    const videoId = url.searchParams.get("videoId") || "";
    resolveCalls[videoId] = (resolveCalls[videoId] || 0) + 1;
    if (videoId === "fail1234567") {
      res.writeHead(502, { ...cors, "content-type": "application/json" });
      res.end(JSON.stringify({ error: "resolve failed" }));
      return;
    }
    await wait(videoId === "rasterVid01" ? 300 : 0);
    const expires = Date.now() + 3600000;
    const data = JSON.stringify({
      video: {
        url: "http://localhost:3552/seg?track=video",
        size: videoFixture.length,
        itag: 137,
      },
      audio: {
        url: "http://localhost:3552/seg?track=audio",
        size: audioFixture.length,
        itag: 140,
      },
      duration: 8,
      expires,
    });
    res.writeHead(200, { ...cors, "content-type": "application/json" });
    res.end(data);
    return;
  }
  if (url.pathname === "/seg") {
    const bytes =
      url.searchParams.get("track") === "audio" ? audioFixture : videoFixture;
    const range = String(req.headers.range || "");
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const end = Math.min(
        bytes.length - 1,
        match[2] ? Number(match[2]) : bytes.length - 1,
      );
      if (start > end || start >= bytes.length) {
        res.writeHead(416, { ...cors, "content-range": "bytes */" + bytes.length });
        res.end();
        return;
      }
      const body = bytes.subarray(start, end + 1);
      res.writeHead(206, {
        ...cors,
        "content-type": "application/octet-stream",
        "accept-ranges": "bytes",
        "content-range": "bytes " + start + "-" + end + "/" + bytes.length,
        "content-length": body.length,
      });
      res.end(req.method === "HEAD" ? undefined : body);
      return;
    }
    res.writeHead(200, {
      ...cors,
      "content-type": "application/octet-stream",
      "accept-ranges": "bytes",
      "content-length": bytes.length,
    });
    res.end(req.method === "HEAD" ? undefined : bytes);
    return;
  }
  res.writeHead(404, cors);
  res.end();
});
let server;
try {
  await new Promise((done) => mockMedia.listen(3552, done));
  for (const path of [
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    "convex",
    "src/lib/media.ts",
  ])
    cpSync(path, join(dir, path), { recursive: true });
  // Replace only the outbound transport in the temporary, isolated backend.
  cpSync("tests/fixtures/stremio.ts", join(dir, "convex/stremioApi.ts"));
  symlinkSync(resolve("node_modules"), join(dir, "node_modules"), "dir");
  const key = execFileSync(binary, ["keygen", "admin-key", ...backendOptions], {
    encoding: "utf8",
  }).trim();
  const file = join(dir, ".env.qa");
  writeFileSync(
    file,
    "CONVEX_SELF_HOSTED_URL=http://127.0.0.1:3550\nCONVEX_SELF_HOSTED_ADMIN_KEY=" +
      key +
      "\n",
    { mode: 0o600 },
  );
  server = spawn(
    binary,
    [
      "-i",
      "127.0.0.1",
      "--disable-beacon",
      "--port",
      "3550",
      "--site-proxy-port",
      "3551",
      ...backendOptions,
    ],
    { cwd: dir, env, stdio: "ignore" },
  );
  const cli = (args, input) =>
    execFileSync(convex, [...args, "--env-file", file], {
      cwd: dir,
      env,
      input,
      stdio: ["pipe", "inherit", "inherit"],
    });
  for (let i = 0; i < 80; i++) {
    if (server.exitCode !== null)
      throw Error(
        "Lokální Convex se nespustil. Zkontrolujte porty 3550 a 3551.",
      );
    if (
      await fetch("http://127.0.0.1:3550/version")
        .then((r) => r.ok)
        .catch(() => false)
    )
      break;
    await wait(100);
  }
  cli(["env", "set", "BETTER_AUTH_URL", "http://localhost:3100"]);
  cli(["env", "set", "BETTER_AUTH_SECRET"], randomBytes(32).toString("hex"));
  cli(["env", "set", "TESLOS_MEDIA_URL", "http://localhost:3552"]);
  cli(["env", "set", "TESLOS_MEDIA_SECRET", mediaSecret]);
  cli(["dev", "--once", "--typecheck", "enable"]);
  const tests = spawn(
    resolve("node_modules/.bin/playwright"),
    ["test", ...process.argv.slice(2)],
    { env, stdio: "inherit" },
  );
  const [code] = await once(tests, "exit");
  process.exitCode = code ?? 1;
} finally {
  mockMedia.close();
  if (server && server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }
  rmSync(dir, { recursive: true, force: true });
}
