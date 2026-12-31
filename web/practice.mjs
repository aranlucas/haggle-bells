import { spawn } from "node:child_process";
import { once } from "node:events";
import { cp, mkdtemp, rm, symlink } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const root = join(import.meta.dirname, "..");
const host = "127.0.0.1";
async function localPort() {
  const picker = createServer().listen(0, host);
  await once(picker, "listening");
  const port = String(picker.address().port);
  await new Promise((resolve) => picker.close(resolve));
  return port;
}

const web = !process.argv.includes("--offline");
const researchKeys = [
  "HAGGLE_MODEL_URL",
  "ZEROROUTER_ROOT",
  "ZEROROUTER_API_KEY",
  "HAGGLE_PINECONE_RERANK_URL",
  "HAGGLE_PRIVATE_TRANSCRIPTS",
];
if (
  web &&
  !process.env.HAGGLE_MODEL_URL &&
  !(process.env.ZEROROUTER_ROOT && process.env.ZEROROUTER_API_KEY)
)
  throw new Error(
    "Web practice needs HAGGLE_MODEL_URL or ZEROROUTER_ROOT and ZEROROUTER_API_KEY.",
  );

// Next embeds the Eve proxy port at build time. A fresh build keeps a practice
// desk separate even if a live agent is using the default port and checkout.
const [port, backend] = await Promise.all([localPort(), localPort()]);
const url = "http://localhost:" + port;
const cwd = await mkdtemp(join(tmpdir(), "haggle-build-"));
const data = await mkdtemp(join(tmpdir(), "haggle-practice-"));
const env = {
  ...(web
    ? Object.fromEntries(
        researchKeys
          .filter((k) => process.env[k])
          .map((k) => [k, process.env[k]]),
      )
    : {}),
  ...Object.fromEntries(
    ["PATH", "HOME", "TMPDIR", "TEMP", "TMP", "SystemRoot", "USERPROFILE"].map(
      (k) => [k, process.env[k]],
    ),
  ),
  HAGGLE_DATA: data,
  HAGGLE_PRACTICE: web ? "web" : "yes",
  HAGGLE_LOCAL_DEMO: "yes",
  HAGGLE_URL: url,
  HAGGLE_PACE: "160",
  PORT: port,
  EVE_NEXT_PRODUCTION_PORT: backend,
  NEXT_TELEMETRY_DISABLED: "1",
};

let child;
let stopping = false;
// A terminal interrupt reaches the process group and may also be forwarded
// by pnpm. A second signal must not interrupt removal of the temporary build.
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    child?.kill(signal);
  });

async function run(command, args) {
  child = spawn(command, args, { cwd, env, stdio: "inherit" });
  const [code] = await once(child, "exit");
  if (code !== 0 && !stopping)
    throw new Error(command + " stopped before the practice session finished.");
}

// Next can print “Ready” before the agent even starts. Verify this desk and
// its mode before printing the local address.
async function ready() {
  const timeout = AbortSignal.timeout(20_000);
  while (!stopping && !timeout.aborted) {
    const response = await fetch(
      "http://" + host + ":" + port + "/eve/v1/board",
      {
        redirect: "error",
        signal: timeout,
      },
    ).catch(() => null);
    if (response?.ok) {
      const board = await response.json();
      if (board.offline !== !web || board.live !== false || !board.simulated)
        throw new Error("The agent did not confirm practice mode.");
      return;
    }
    await delay(150);
  }
  if (!stopping)
    throw new Error("The local practice agent did not become ready.");
}

try {
  for (const name of [
    "app",
    "agent",
    "src",
    "public",
    "mcp",
    "package.json",
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
    "tsconfig.json",
    "next.config.ts",
  ]) {
    await cp(join(root, name), join(cwd, name), { recursive: true });
  }
  // Webpack follows the existing install across workspace roots. No second install or .env files.
  await symlink(
    join(root, "node_modules"),
    join(cwd, "node_modules"),
    "junction",
  );
  if (!stopping) await run("pnpm", ["run", "build", "--webpack"]);
  if (!stopping) {
    const ended = run(process.execPath, [
      "node_modules/next/dist/bin/next",
      "start",
      "-H",
      host,
      "-p",
      port,
    ]);
    try {
      await Promise.race([ready(), ended]);
      if (!stopping && child.exitCode === null) {
        console.log(
          (web
            ? "\nReal web search. Simulated calls and prices.\n"
            : "\nFictional shops only. Open this private practice desk on this computer.\n") +
            url +
            "/\n\nPress Ctrl+C to close the desk and clear this practice session.\n",
        );
      }
    } catch (error) {
      child.kill();
      await ended.catch(() => {});
      throw error;
    }
    await ended;
  }
} finally {
  stopping = true;
  // Both paths are private mkdtemp directories created by this launch.
  await Promise.all(
    [cwd, data].map((dir) =>
      rm(dir, { recursive: true, force: true, maxRetries: 3 }),
    ),
  );
}
