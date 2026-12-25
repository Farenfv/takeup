export function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return "";
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

export function formatSpeed(bytesPerSecond: number | null): string {
  if (!bytesPerSecond || !Number.isFinite(bytesPerSecond)) return "";
  const mb = bytesPerSecond / 1_000_000;
  return mb >= 1 ? `${mb.toFixed(1)} MB/s` : `${Math.max(1, Math.round(bytesPerSecond / 1000))} KB/s`;
}

/**
 * Radius of the tape wound on a reel holding `fraction` of the tape.
 * Tape has constant thickness, so the wound area, not the radius, grows evenly.
 */
export function reelRadius(fraction: number, hub: number, full: number): number {
  const f = Math.min(1, Math.max(0, fraction));
  return Math.sqrt(hub * hub + f * (full * full - hub * hub));
}

/** Pulls the first web link out of pasted text, or returns null. */
export function findLink(text: string): string | null {
  const match = text.match(/https?:\/\/[^\s<>"']+/i);
  const candidate = match?.[0] ?? (/^(www\.|m\.)?(youtube\.com|youtu\.be)\/\S+$/i.test(text.trim()) ? `https://${text.trim()}` : null);
  if (!candidate) return null;
  try {
    return new URL(candidate).href;
  } catch {
    return null;
  }
}
