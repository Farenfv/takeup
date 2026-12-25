import { browsers, type BrowserChoice } from "../shared/types.ts";
import type { Lookup, VideoItem } from "../shared/types.ts";
import { FILE_TAG, FINISHING_TAG, PROGRESS_TAG } from "./ytdlp-args.ts";

export type OutputEvent =
  | { type: "progress"; progress: number; speed: number | null; eta: number | null }
  | { type: "finishing" }
  | { type: "file"; path: string };

const number = (text: string | undefined): number | null => {
  const value = Number.parseFloat(text ?? "");
  return Number.isFinite(value) ? value : null;
};

/** Picture and sound arrive as separate files. The picture is nearly all of the work. */
const PICTURE_SHARE = 0.92;

export function parseLine(line: string): OutputEvent | null {
  if (line.startsWith(`${FILE_TAG}|`)) return { type: "file", path: line.slice(FILE_TAG.length + 1).trim() };
  if (line.startsWith(FINISHING_TAG)) return { type: "finishing" };
  if (!line.startsWith(`${PROGRESS_TAG}|`)) return null;

  const [, done, total, estimate, speed, eta, vcodec, acodec] = line.trim().split("|");
  const size = number(total) ?? number(estimate);
  const part = size ? Math.min(1, (number(done) ?? 0) / size) : 0;
  const soundOnly = vcodec === "none";
  const pictureOnly = acodec === "none" && !soundOnly;
  return {
    type: "progress",
    progress: pictureOnly ? part * PICTURE_SHARE : soundOnly ? PICTURE_SHARE + part * (1 - PICTURE_SHARE) : part,
    speed: number(speed),
    eta: number(eta),
  };
}

type Json = Record<string, unknown>;
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const webAddress = (value: unknown): string | null => (/^https?:\/\//i.test(text(value)) ? text(value) : null);

function toItem(raw: Json, fallbackUrl: string | null): VideoItem | null {
  const url = webAddress(raw.webpage_url) ?? webAddress(raw.url) ?? fallbackUrl;
  const title = text(raw.title);
  if (!url || title === "[Private video]" || title === "[Deleted video]") return null;
  const thumbnails = Array.isArray(raw.thumbnails) ? (raw.thumbnails as Json[]) : [];
  const thumbnail = webAddress(raw.thumbnail) ?? webAddress(thumbnails.at(-1)?.url);
  return {
    url,
    title: title || "Untitled",
    channel: text(raw.channel) || text(raw.uploader),
    duration: typeof raw.duration === "number" ? raw.duration : null,
    thumbnail: thumbnail?.startsWith("https:") ? thumbnail : null,
  };
}

export function parseLookup(json: string, url: string): Lookup {
  const raw = JSON.parse(json) as Json;
  if (raw._type === "playlist") {
    const entries = Array.isArray(raw.entries) ? (raw.entries as (Json | null)[]) : [];
    const items = entries.flatMap((entry) => (entry ? (toItem(entry, null) ?? []) : []));
    if (items.length === 0) throw new Error("There are no videos to save at this link.");
    return { type: "playlist", title: text(raw.title) || "Playlist", items };
  }
  if (raw.is_live === true) throw new Error("This is live right now. Try again once the stream has ended.");
  const item = toItem(raw, url);
  if (!item) throw new Error("This video is private or has been deleted.");
  const formats = Array.isArray(raw.formats) ? (raw.formats as Json[]) : [];
  const heights = formats.flatMap((f) => (typeof f.height === "number" && text(f.vcodec) !== "none" && f.height >= 144 ? [f.height] : []));
  return { type: "single", item, heights: [...new Set(heights)].sort((a, b) => b - a) };
}

/** True when the site means "slow down", not "you can't have this". */
export function isRateLimit(stderr: string): boolean {
  return /HTTP Error 429|429 Too Many Requests|content isn.{1,3}t available, try again later/i.test(stderr);
}

const EXPLANATIONS: [RegExp, string][] = [
  [/confirm your age|age.restricted/i, "This video is age-restricted, so it can't be saved without signing in."],
  [/private video/i, "This video is private."],
  [/members.only|join this channel/i, "This video is for channel members only."],
  [/not available in your country|geo.?restrict/i, "This video isn't available in your country."],
  [/video (is )?unavailable|has been removed|no longer available/i, "This video is no longer available."],
  [/is not a valid URL|unsupported url/i, "Takeup can't find a video at this link. Check that you copied all of it."],
  [/getaddrinfo|timed out|connection (reset|refused|aborted)|failed to resolve/i, "The connection dropped. Check your internet, then try again."],
  [/no space left/i, "Your drive is full. Free up some space, then try again."],
  [/requested format is not available/i, "That quality isn't available for this video. Pick another one."],
  [/HTTP Error 403/i, "The site refused the download. Restart Takeup to get the latest fixes, then try again."],
];

export function needsVerification(stderr: string): boolean {
  return /confirm you.{1,3}re not a bot/i.test(stderr);
}

export function browserProblem(stderr: string): "protected" | "missing" | "locked" | null {
  if (/DPAPI|failed to decrypt|app.bound|NoneType.*decode/i.test(stderr)) return "protected";
  if (/could not find.*cookie|no such file.*cookies/i.test(stderr)) return "missing";
  if (/could not copy.*cookie|cookies? database|database is locked/i.test(stderr)) return "locked";
  return null;
}

export function explainError(stderr: string, browser: BrowserChoice = "none"): string {
  if (isRateLimit(stderr)) return "This site is limiting downloads from your connection. Wait a while, then try again.";
  const signedIn = browser !== "none";
  const name = browsers[browser];
  const problem = signedIn ? browserProblem(stderr) : null;
  if (problem === "protected") return browser === "firefox"
    ? "[B1] Takeup couldn't read Firefox's sign-in. Restart Firefox, then try again."
    : `[B1] Windows won't let Takeup read ${name}'s sign-in. Sign in to YouTube in Firefox, then switch to it.`;
  if (problem === "missing") return `[B2] Takeup couldn't find a ${name} sign-in. Install ${name} and sign in to YouTube there, or pick another browser in Settings.`;
  if (problem === "locked") return browser === "firefox"
    ? "[B3] Firefox's sign-in is in use. Close Firefox, then try again."
    : `[B3] ${name} locks its sign-in while it's open. Sign in to YouTube in Firefox and switch to it, or close ${name} fully and try again.`;
  if (needsVerification(stderr)) {
    return signedIn
      ? `YouTube still needs verification. Open the video in ${name}, sign in and complete any checks, then try again.`
      : "YouTube needs verification. Sign in to YouTube in your browser, then choose it in Takeup Settings and retry.";
  }
  const known = EXPLANATIONS.find(([pattern]) => pattern.test(stderr));
  if (known) return known[1];
  const last = stderr.split(/\r?\n/).filter((line) => line.startsWith("ERROR:")).at(-1);
  return last ? last.replace(/^ERROR:\s*(\[[^\]]+\]\s*(\S+:\s+)?)?/, "").slice(0, 240) : "The download stopped unexpectedly. Try again.";
}
