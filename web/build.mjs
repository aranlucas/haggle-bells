import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";

// Writes the practice page: one file that runs with no server and no phone.
const out = process.argv[2] ?? "dist-preview";
const hosted = process.argv.includes("--with-login");
const { outputFiles } = await build({
  entryPoints: ["web/preview.tsx"],
  bundle: true,
  minify: true,
  write: false,
  format: "iife",
  target: "es2022",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
});
let css = await readFile("app/globals.css", "utf8");
for (const [, path] of css.matchAll(
  /url\(["']?((?:\/workshop\/|\.\.\/node_modules\/)[^)"']+)["']?\)/g,
)) {
  const file = path.startsWith("/") ? "public" + path : "app/" + path;
  const mime = path.endsWith(".woff2") ? "font/woff2" : "image/webp";
  css = css.replaceAll(
    path,
    "data:" + mime + ";base64," + (await readFile(file)).toString("base64"),
  );
}
const icon = await readFile("app/icon.svg", "utf8");
const script = outputFiles[0].text.replaceAll("</script", "<\\/script");

await mkdir(out, { recursive: true });
if (hosted)
  await build({
    entryPoints: ["scripts/practice-questions.ts"],
    bundle: true,
    platform: "node",
    packages: "external",
    format: "esm",
    target: "node24",
    outfile: out + "/pip.mjs",
  });
await writeFile(
  `${out}/index.html`,
  `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,${encodeURIComponent(icon)}">
<title>Haggle Bells</title>
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src '${hosted ? "self" : "none"}'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
<style>${css}</style>
</head>
<body><div id="root"${hosted ? " data-login" : ""}></div>
<script>${script}</script>
</body>
</html>
`,
);
