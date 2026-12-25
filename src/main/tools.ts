import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { access, copyFile, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { SetupStatus } from "../shared/types.ts";
import type { ToolPaths } from "./ytdlp-args.ts";

const run = promisify(execFile);
const DAY = 24 * 60 * 60 * 1000;

const YTDLP = {
  base: "https://github.com/yt-dlp/yt-dlp/releases/latest/download/",
  file: "yt-dlp.exe",
  sums: "SHA2-256SUMS",
};
const FFMPEG = {
  base: "https://github.com/yt-dlp/FFmpeg-Builds/releases/latest/download/",
  file: "ffmpeg-master-latest-win64-gpl-shared.zip",
  sums: "checksums.sha256",
};

type Fetch = (url: string) => Promise<Response>;
type Report = (status: SetupStatus) => void;

const exists = (file: string) => access(file).then(() => true, () => false);

export function findChecksum(sums: string, file: string): string | null {
  for (const line of sums.split(/\r?\n/)) {
    const [hash, name] = line.trim().split(/\s+\*?/);
    if (name === file && hash && /^[0-9a-f]{64}$/i.test(hash)) return hash.toLowerCase();
  }
  return null;
}

/** Downloads a file and keeps it only if it matches the publisher's checksum. */
async function fetchVerified(source: typeof YTDLP, target: string, fetch: Fetch, onProgress: (p: number | null) => void): Promise<void> {
  const sums = await fetch(source.base + source.sums);
  if (!sums.ok) throw new Error(`Checksum list returned ${sums.status}`);
  const expected = findChecksum(await sums.text(), source.file);
  if (!expected) throw new Error(`No checksum published for ${source.file}`);

  const response = await fetch(source.base + source.file);
  if (!response.ok || !response.body) throw new Error(`${source.file} returned ${response.status}`);
  const size = Number(response.headers.get("content-length")) || null;
  const partial = `${target}.partial`;
  const hash = createHash("sha256");
  const out = createWriteStream(partial);
  const closed = new Promise<void>((resolve, reject) => out.once("close", resolve).once("error", reject));
  closed.catch(() => {});
  let received = 0;
  try {
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      hash.update(chunk);
      received += chunk.length;
      if (!out.write(chunk)) await Promise.race([new Promise((resolve) => out.once("drain", resolve)), closed]);
      onProgress(size && received / size);
    }
    out.end();
    await closed;
    if (hash.digest("hex") !== expected) throw new Error(`${source.file} did not match its checksum`);
    await rename(partial, target);
  } catch (error) {
    out.destroy();
    await rm(partial, { force: true }).catch(() => {});
    throw error;
  }
}

async function installFfmpeg(bin: string, target: string, fetch: Fetch, onProgress: (p: number | null) => void): Promise<void> {
  const zip = path.join(bin, "ffmpeg.zip");
  const unpacked = path.join(bin, "ffmpeg-unpacked");
  try {
    await fetchVerified(FFMPEG, zip, fetch, onProgress);
    onProgress(null);
    await rm(unpacked, { recursive: true, force: true });
    await mkdir(unpacked);
    // Windows ships a tar that reads zip files.
    await run(path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe"), ["-xf", zip, "-C", unpacked], { windowsHide: true });
    const [top] = await readdir(unpacked);
    if (!top) throw new Error("The FFmpeg download was empty");
    await rm(target, { recursive: true, force: true });
    await rename(path.join(unpacked, top), target);
  } finally {
    await rm(zip, { force: true }).catch(() => {});
    await rm(unpacked, { recursive: true, force: true }).catch(() => {});
  }
}

/** Sites change often, so ask yt-dlp to update itself once a day. */
async function updateYtdlp(ytdlp: string, stamp: string): Promise<void> {
  const last = Number(await readFile(stamp, "utf8").catch(() => "0"));
  if (Date.now() - last < DAY) return;
  try {
    await run(ytdlp, ["--ignore-config", "--update"], { windowsHide: true, timeout: 12_000 });
    await writeFile(stamp, String(Date.now()));
  } catch (error) {
    console.warn("Could not update yt-dlp; using the current copy.", error);
  }
}

export async function prepareTools(options: { bin: string; bundled?: string; node: string; fetch: Fetch; report: Report }): Promise<ToolPaths> {
  const { bin, node, fetch, report } = options;
  const bundled = options.bundled;
  if (bundled) {
    report({ state: "working", message: "Checking installed tools", progress: null });
    const version = (await readFile(path.join(bundled, "version.txt"), "utf8")).trim();
    if (!/^\d{4}\.\d{2}\.\d{2}(?:\.\d+)*$/.test(version)) throw new Error("Invalid tool version");
    const writable = path.join(bin, version);
    await mkdir(writable, { recursive: true });
    const ytdlp = path.join(writable, "yt-dlp.exe");
    const stamp = path.join(writable, "last-update");
    const probe = (file: string, args: string[]) => run(file, args, { windowsHide: true, timeout: 15000 });
    const checkDownloader = () => probe(ytdlp, ["--ignore-config", "--version"]);
    // Keep updates outside Program Files. Restore a missing or broken copy locally.
    if (await exists(ytdlp)) {
      await updateYtdlp(ytdlp, stamp);
    }
    if (!(await checkDownloader().then(() => true, () => false))) {
      await copyFile(path.join(bundled, "yt-dlp.exe"), ytdlp);
      await checkDownloader();
      await writeFile(stamp, String(Date.now()));
    }
    const ffmpegDir = path.join(bundled, "ffmpeg", "bin");
    await Promise.all(["ffmpeg.exe", "ffprobe.exe"].map(name => probe(path.join(ffmpegDir, name), ["-version"])));
    report({ state: "ready" });
    return { ytdlp, ffmpegDir, node };
  }
  const ytdlp = path.join(bin, "yt-dlp.exe");
  const ffmpeg = path.join(bin, "ffmpeg");
  const ffmpegDir = path.join(ffmpeg, "bin");
  const stamp = path.join(bin, "last-update");
  await mkdir(bin, { recursive: true });

  if (await exists(ytdlp)) {
    await updateYtdlp(ytdlp, stamp);
  } else {
    await fetchVerified(YTDLP, ytdlp, fetch, (progress) => report({ state: "working", message: "Getting the downloader (1 of 2)", progress }));
    await writeFile(stamp, String(Date.now()));
  }
  if (!(await exists(path.join(ffmpegDir, "ffmpeg.exe")))) {
    await installFfmpeg(bin, ffmpeg, fetch, (progress) =>
      report({ state: "working", message: progress === null ? "Unpacking the converter" : "Getting the converter (2 of 2)", progress }));
  }
  report({ state: "ready" });
  return { ytdlp, ffmpegDir, node };
}
