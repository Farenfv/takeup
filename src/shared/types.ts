export type Kind = "video" | "audio";
export type AudioFormat = "mp3" | "m4a" | "original";

/** What the person asked for when they pressed a save key. */
export interface SaveChoice {
  kind: Kind;
  /** Tallest picture to accept. Null means the best there is. */
  maxHeight: number | null;
  /** Prefer H.264, which old TVs and phones can play, over the sharpest codec. */
  compatible: boolean;
  subtitles: boolean;
  audioFormat: AudioFormat;
}

export interface VideoItem {
  url: string;
  title: string;
  channel: string;
  duration: number | null;
  thumbnail: string | null;
}

export type Lookup =
  | { type: "single"; item: VideoItem; heights: number[] }
  | { type: "playlist"; title: string; items: VideoItem[] };

export type JobState = "waiting" | "saving" | "finishing" | "done" | "failed" | "stopped";

export interface Job {
  id: string;
  item: VideoItem;
  choice: SaveChoice;
  state: JobState;
  /** 0 to 1 */
  progress: number;
  speed: number | null;
  eta: number | null;
  file: string | null;
  error: string | null;
  /** Set while a site has asked for a pause: when this will be tried again. */
  resumeAt: number | null;
}

export const browsers = {
  none: "No browser cookies", chrome: "Chrome", edge: "Edge", firefox: "Firefox",
  brave: "Brave", chromium: "Chromium", opera: "Opera", vivaldi: "Vivaldi", whale: "Whale",
} as const;
export type BrowserChoice = keyof typeof browsers;

export function browserChoice(value: unknown): BrowserChoice {
  return typeof value === "string" && Object.hasOwn(browsers, value) ? value as BrowserChoice : "none";
}

export interface Settings {
  folder: string;
  simultaneous: number;
  browser: BrowserChoice;
}

export type SetupStatus =
  | { state: "working"; message: string; progress: number | null }
  | { state: "ready" }
  | { state: "failed"; message: string };

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

/** The only things the window is allowed to ask the rest of the app to do. */
export interface TakeupApi {
  lookup(url: string): Promise<Result<Lookup>>;
  save(items: VideoItem[], choice: SaveChoice): Promise<Result<null>>;
  stop(id: string): Promise<void>;
  retry(id: string): Promise<void>;
  remove(id: string): Promise<void>;
  clearFinished(): Promise<void>;
  play(id: string): Promise<Result<null>>;
  reveal(id: string): Promise<Result<null>>;
  readClipboard(): Promise<string>;
  getJobs(): Promise<Job[]>;
  getSetup(): Promise<SetupStatus>;
  retrySetup(): Promise<void>;
  getSettings(): Promise<Settings>;
  chooseFolder(): Promise<Settings>;
  setSimultaneous(count: number): Promise<Settings>;
  setBrowser(browser: BrowserChoice): Promise<Settings>;
  onJobs(listener: (jobs: Job[]) => void): void;
  onSetup(listener: (status: SetupStatus) => void): void;
}
