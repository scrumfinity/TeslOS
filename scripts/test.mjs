// Run against a fresh loopback-only backend. No project or cloud credentials.
import { spawn, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  cpSync,
  existsSync,
  mkdtempSync,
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
let server;
try {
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
  cli(["dev", "--once", "--typecheck", "enable"]);
  const tests = spawn(
    resolve("node_modules/.bin/playwright"),
    ["test", ...process.argv.slice(2)],
    { env, stdio: "inherit" },
  );
  const [code] = await once(tests, "exit");
  process.exitCode = code ?? 1;
} finally {
  if (server && server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }
  rmSync(dir, { recursive: true, force: true });
}
