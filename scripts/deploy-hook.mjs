import { spawn } from "node:child_process";
import { createHmac, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";

const limit = 2 * 1024 * 1024;

// Only a notification crosses this boundary. Never pass the request, its
// contents, or a user-selected branch or commit to a command.
export function hookServer({ secret, repository, repositoryId, notify }) {
  if (!repository || !repositoryId || !secret || secret.length < 32)
    throw new Error("Incomplete hook configuration");
  return createServer(
    { requestTimeout: 12_000, headersTimeout: 8_000 },
    async (req, res) => {
      const reply = (status) =>
        res.writeHead(status, { "Cache-Control": "no-store" }).end();
      if (req.method !== "POST" || req.url !== "/github") return reply(404);
      const signature = req.headers["x-hub-signature-256"];
      if (!/^sha256=[a-f0-9]{64}$/.test(signature ?? "")) return reply(403);
      if (Number(req.headers["content-length"]) > limit) return reply(413);
      const mac = createHmac("sha256", secret);
      const parts = [];
      let size = 0;
      try {
        for await (const data of req) {
          size += data.length;
          if (size > limit) return reply(413);
          parts.push(data);
          mac.update(data);
        }
        if (
          !timingSafeEqual(mac.digest(), Buffer.from(signature.slice(7), "hex"))
        )
          return reply(403);
        const body = JSON.parse(Buffer.concat(parts).toString("utf8"));
        if (
          body?.repository?.full_name !== repository ||
          String(body.repository.id) !== repositoryId
        )
          return reply(403);
        const event = req.headers["x-github-event"];
        if (event === "ping") return reply(204);
        if (event !== "push" || body.deleted || body.ref !== "refs/heads/main")
          return reply(204);
        notify();
        return reply(202);
      } catch {
        if (!res.headersSent) reply(400);
      }
    },
  );
}

// Coalesce bursts. The worker always fetches the current main, even for a
// redelivery, and skips the build when that version is already serving.
export function latestOnly(run) {
  let running = false;
  let pending = false;
  return async () => {
    pending = true;
    if (running) return;
    running = true;
    try {
      while (pending) {
        pending = false;
        await run();
      }
    } finally {
      running = false;
    }
  };
}

if (import.meta.main) {
  const cwd = import.meta.dirname;
  const repository = process.env.HAGGLE_REPOSITORY;
  const notify = latestOnly(
    () =>
      new Promise((resolve) => {
        const child = spawn("bash", [join(cwd, "pull-main.sh")], {
          cwd,
          env: {
            HOME: process.env.HOME,
            PATH: process.env.PATH,
            HAGGLE_REPOSITORY: repository,
          },
          stdio: ["ignore", "inherit", "inherit"],
        });
        child.on("error", () =>
          console.error("Could not start the release worker."),
        );
        child.on("close", (code) => {
          if (code !== 0)
            console.error("Release worker exited with status", code);
          resolve();
        });
      }),
  );
  hookServer({
    secret: readFileSync(join(cwd, "webhook.secret"), "utf8").trim(),
    repository,
    repositoryId: process.env.HAGGLE_REPOSITORY_ID,
    notify,
  }).listen(Number(process.env.PORT || 8091), "0.0.0.0");
}
