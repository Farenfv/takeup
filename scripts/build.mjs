import { build } from "esbuild";
import { copyFile, mkdir, rm } from "node:fs/promises";

await rm("dist", { recursive: true, force: true });
await mkdir("dist/fonts", { recursive: true });

const shared = { bundle: true, minify: true, target: "chrome140", logLevel: "info" };
await Promise.all([
  build({ ...shared, entryPoints: ["src/main/index.ts"], outfile: "dist/main.cjs", platform: "node", format: "cjs", target: "node24", external: ["electron"] }),
  build({ ...shared, entryPoints: ["src/preload/index.ts"], outfile: "dist/preload.cjs", platform: "node", format: "cjs", external: ["electron"] }),
  build({ ...shared, entryPoints: ["src/renderer/app.ts"], outfile: "dist/app.js", platform: "browser", format: "iife" }),
]);

const anybody = "node_modules/@fontsource-variable/anybody/";
const atkinson = "node_modules/@fontsource-variable/atkinson-hyperlegible-next/";
await Promise.all([
  copyFile("src/renderer/index.html", "dist/index.html"),
  copyFile("src/renderer/style.css", "dist/style.css"),
  copyFile(`${anybody}files/anybody-latin-standard-normal.woff2`, "dist/fonts/anybody.woff2"),
  copyFile(`${atkinson}files/atkinson-hyperlegible-next-latin-wght-normal.woff2`, "dist/fonts/atkinson.woff2"),
  copyFile(`${atkinson}files/atkinson-hyperlegible-next-latin-ext-wght-normal.woff2`, "dist/fonts/atkinson-ext.woff2"),
  copyFile(`${anybody}LICENSE`, "dist/fonts/anybody-LICENSE.txt"),
  copyFile(`${atkinson}LICENSE`, "dist/fonts/atkinson-LICENSE.txt"),
]);
