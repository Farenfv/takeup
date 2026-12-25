import { prepareTools } from "../src/main/tools.ts";
import assert from "node:assert/strict";
import { mkdtemp, rm, unlink } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

const root = resolve(process.argv[2] ?? "release/win-unpacked");
const bin = await mkdtemp(resolve("release/clean profile-"));
const options = {
  bin, bundled: resolve(root, "resources/tools"), node: resolve(root, "Takeup.exe"),
  fetch: () => { throw new Error("Unexpected setup download"); }, report: () => {},
};
process.env.PATH = resolve(process.env.SystemRoot, "System32");
process.env.ELECTRON_RUN_AS_NODE = "1";
try {
  const tools = await prepareTools(options);
  assert.match(execFileSync(tools.node, ["--version"], { encoding: "utf8", windowsHide: true }), /^v\d+/);
  const run = (name, args) => execFileSync(resolve(tools.ffmpegDir, name + ".exe"), args, { windowsHide: true });
  const audio = resolve(bin, "silence.mp3");
  run("ffmpeg", ["-v","error","-f","lavfi","-i","anullsrc","-t","0.2",audio]);
  assert.match(run("ffprobe", ["-v","error","-show_entries","stream=codec_name",audio]).toString(), /codec_name=mp3/);
  await unlink(tools.ytdlp);
  await prepareTools(options);
  console.log("Clean setup, bundled Node, MP3 conversion, probe and offline repair passed.");
} finally {
  await rm(bin, { recursive: true, force: true });
}
