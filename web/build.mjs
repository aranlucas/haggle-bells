import { build } from "esbuild";
import { copyFile, mkdir } from "node:fs/promises";

await mkdir("dist", { recursive: true });
await build({ entryPoints: ["web/core.ts"], bundle: true, format: "esm", target: "es2022", outfile: "dist/core.js" });
await copyFile("web/index.html", "dist/index.html");
