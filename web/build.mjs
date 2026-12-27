import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";

// Writes the practice page: one file that runs with no server and no phone.
const out = "dist-preview";
const { outputFiles } = await build({
  entryPoints: ["web/preview.tsx"], bundle: true, minify: true, write: false, format: "iife", target: "es2022", jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
});
const css = await readFile("app/globals.css", "utf8");
const icon = await readFile("app/icon.svg", "utf8");
const script = outputFiles[0].text.replaceAll("</script", "<\\/script");

await mkdir(out, { recursive: true });
await writeFile(`${out}/index.html`, `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,${encodeURIComponent(icon)}">
<title>Haggle Bells</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Chango&family=Fredoka:wght@400;600&display=swap">
<style>${css}</style>
</head>
<body><div id="root"></div>
<script>${script}</script>
</body>
</html>
`);
