import { prepareTools } from "../src/main/tools.ts";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";

const bin = resolve("vendor-tools");
const { ytdlp, ffmpegDir } = await prepareTools({
  bin, node: process.execPath, fetch, report: () => {},
});
for (const name of ["ffmpeg", "ffprobe"]) {
  execFileSync(resolve(ffmpegDir, name + ".exe"), ["-version"], { windowsHide: true });
}
const version = execFileSync(ytdlp, ["--ignore-config", "--version"], { encoding: "utf8", windowsHide: true }).trim();
await writeFile(resolve(bin, "version.txt"), version);
console.log("Verified bundled tools, yt-dlp " + version);
const source = "https://github.com/yt-dlp/yt-dlp";
const license = await fetch("https://raw.githubusercontent.com/yt-dlp/yt-dlp/" + version + "/LICENSE");
if (!license.ok) throw new Error("Cannot fetch yt-dlp license");
await writeFile(resolve(bin, "yt-dlp-LICENSE.txt"), await license.text());
const ffmpeg = execFileSync(resolve(ffmpegDir, "ffmpeg.exe"), ["-version"], { encoding: "utf8" });
await writeFile(resolve(bin, "SOURCES.txt"), [
  "yt-dlp " + version, source + "/tree/" + version,
  "https://github.com/yt-dlp/FFmpeg-Builds", "https://github.com/FFmpeg/FFmpeg", ffmpeg,
].join("\n"));
