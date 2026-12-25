import type { SaveChoice, VideoItem } from "../shared/types.ts";

/** Everything the window sends is checked here before it reaches a program or the disk. */
export function checkUrl(value: unknown): string {
  if (typeof value !== "string" || value.length > 4000) throw new Error("That doesn't look like a link.");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("That doesn't look like a link.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Only web links can be saved.");
  return url.href;
}

const record = (value: unknown): Record<string, unknown> => {
  if (typeof value !== "object" || value === null) throw new Error("Unexpected request.");
  return value as Record<string, unknown>;
};
const text = (value: unknown): string => (typeof value === "string" ? value.slice(0, 500) : "");

export function checkItems(value: unknown): VideoItem[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 500) throw new Error("Nothing to save.");
  return value.map((entry) => {
    const raw = record(entry);
    return {
      url: checkUrl(raw.url),
      title: text(raw.title) || "Untitled",
      channel: text(raw.channel),
      duration: typeof raw.duration === "number" ? raw.duration : null,
      thumbnail: typeof raw.thumbnail === "string" && raw.thumbnail.startsWith("https://") ? raw.thumbnail : null,
    };
  });
}

export function checkChoice(value: unknown): SaveChoice {
  const raw = record(value);
  const height = raw.maxHeight;
  return {
    kind: raw.kind === "audio" ? "audio" : "video",
    maxHeight: typeof height === "number" && Number.isInteger(height) && height > 0 ? height : null,
    compatible: raw.compatible === true,
    subtitles: raw.subtitles === true,
    audioFormat: raw.audioFormat === "m4a" || raw.audioFormat === "original" ? raw.audioFormat : "mp3",
  };
}
