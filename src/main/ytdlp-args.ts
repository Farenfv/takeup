import { isYouTube } from "./pacer.ts";
import { browserChoice, type BrowserChoice, type SaveChoice } from "../shared/types.ts";

export const PROGRESS_TAG = "@@progress";
export const FINISHING_TAG = "@@finishing";
export const FILE_TAG = "@@file";

export interface ToolPaths {
  ytdlp: string;
  ffmpegDir: string;
  /** A Node-compatible program. yt-dlp needs one to read YouTube's player. */
  node: string;
  browser?: BrowserChoice;
  publicPlayer?: "android_vr" | "web_embedded,web_safari";
}

function common(tools: ToolPaths, url?: string): string[] {
  const args = ["--ignore-config", "--encoding", "utf-8", "--no-warnings", "--js-runtimes", `node:${tools.node}`];
  if (!url || !isYouTube(url)) return args;
  const browser = browserChoice(tools.browser);
  if (browser !== "none") return [...args, "--cookies-from-browser", browser];
  const clients = tools.publicPlayer ?? "default,web_embedded";
  return [...args, "--extractor-args", `youtube:player_client=${clients}`];
}

export function lookupArgs(url: string, tools: ToolPaths): string[] {
  return [...common(tools, url), "--dump-single-json", "--flat-playlist", "--no-playlist", "--playlist-items", "1:500", "--", url];
}

/** `source` is the link, or a file holding what an earlier lookup already learned about it. */
export type Source = { url: string } | { infoFile: string };

export function saveArgs(source: Source, choice: SaveChoice, folder: string, tools: ToolPaths): string[] {
  return [
    ...common(tools, "url" in source ? source.url : undefined),
    "--no-playlist",
    "--newline",
    "--concurrent-fragments",
    "1",
    "--progress",
    "--progress-template",
    `download:${PROGRESS_TAG}|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s|%(info.vcodec)s|%(info.acodec)s`,
    "--progress-template",
    `postprocess:${FINISHING_TAG}`,
    "--print",
    `after_move:${FILE_TAG}|%(filepath)s`,
    "--ffmpeg-location",
    tools.ffmpegDir,
    "--windows-filenames",
    "--paths",
    folder,
    "--output",
    "%(title).150B.%(ext)s",
    "--embed-metadata",
    ...(choice.kind === "video" ? videoArgs(choice) : audioArgs(choice)),
    ...("infoFile" in source ? ["--load-info-json", source.infoFile] : ["--", source.url]),
  ];
}

function videoArgs(choice: SaveChoice): string[] {
  const cap = choice.maxHeight === null ? "" : `[height<=${choice.maxHeight}]`;
  return [
    "--format",
    `bv*${cap}+ba[ext=m4a]/bv*${cap}+ba/b${cap}/b`,
    ...(choice.compatible ? ["--format-sort", "vcodec:h264,res,fps"] : []),
    "--merge-output-format",
    "mp4",
    ...(choice.subtitles ? ["--write-subs", "--sub-langs", "en.*,en", "--embed-subs"] : []),
  ];
}

function audioArgs(choice: SaveChoice): string[] {
  const shared = ["--extract-audio", "--embed-thumbnail", "--convert-thumbnails", "jpg"];
  switch (choice.audioFormat) {
    case "mp3":
      return ["--format", "ba/b", ...shared, "--audio-format", "mp3", "--audio-quality", "0"];
    case "m4a":
      return ["--format", "ba[ext=m4a]/ba/b", ...shared, "--audio-format", "m4a"];
    case "original":
      return ["--format", "ba/b", ...shared];
  }
}
