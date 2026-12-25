import type { VideoItem } from "../shared/types.ts";

/** Thrown when a site says "slow down" rather than "no". */
export class RateLimited extends Error {}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
/** yt-dlp's own guidance is to leave 5 to 10 seconds between YouTube downloads. */
const GAP = 7 * SECOND;
const PAUSES = [15 * MINUTE, 30 * MINUTE, 60 * MINUTE];

export function isYouTube(url: string): boolean {
  try {
    return /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

/**
 * Keeps YouTube downloads a polite distance apart, and stops asking for a while
 * when YouTube says there have been too many. Other sites are not held up.
 */
export class Pacer {
  #nextStart = 0;
  #pausedUntil = 0;
  #strikes = 0;
  #now: () => number;

  constructor(now: () => number = Date.now) {
    this.#now = now;
  }

  /** When this item may start. A time in the past means now. */
  readyAt(item: VideoItem): number {
    return isYouTube(item.url) ? Math.max(this.#nextStart, this.#pausedUntil) : 0;
  }

  /** When a pause ends, or null if there isn't one. */
  pausedUntil(item: VideoItem): number | null {
    return isYouTube(item.url) && this.#pausedUntil > this.#now() ? this.#pausedUntil : null;
  }

  started(url: string): void {
    if (isYouTube(url)) this.#nextStart = this.#now() + GAP;
  }

  limited(url: string): void {
    // Several downloads can be refused at once; that is still one refusal.
    if (!isYouTube(url) || this.#pausedUntil > this.#now()) return;
    this.#pausedUntil = this.#now() + PAUSES[Math.min(this.#strikes, PAUSES.length - 1)]!;
    this.#strikes++;
  }

  worked(url: string): void {
    if (!isYouTube(url)) return;
    this.#pausedUntil = 0;
    this.#strikes = 0;
  }

  /** The person asked to try now, perhaps from a different connection. */
  resume(): void {
    this.#pausedUntil = 0;
  }
}
