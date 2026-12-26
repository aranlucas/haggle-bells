import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";

// `--preview` marks the page to run the practice shops by itself, with no agent behind it.
const preview = process.argv.includes("--preview");
const out = preview ? "dist-preview" : "dist";
const page = await readFile("web/index.html", "utf8");

await mkdir(out, { recursive: true });
await build({ entryPoints: ["web/core.ts"], bundle: true, format: "esm", target: "es2022", outfile: `${out}/core.js` });
await writeFile(`${out}/index.html`, preview ? page.replace('<html lang="en">', '<html lang="en" data-preview>') : page);
