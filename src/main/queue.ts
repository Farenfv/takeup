import type { Job, SaveChoice, VideoItem } from "../shared/types.ts";
import { RateLimited, type Pacer } from "./pacer.ts";
import type { OutputEvent } from "./ytdlp-output.ts";

export interface Running {
  /** Resolves with the saved file's path. */
  finished: Promise<string>;
  stop(): void;
}

export type StartJob = (job: Job, onEvent: (event: OutputEvent) => void) => Running;

const ACTIVE = new Set<Job["state"]>(["waiting", "saving", "finishing"]);
const MAX_REMEMBERED = 300;
/** How many times to come back after being told to slow down. */
const MAX_PAUSES = 3;

/** Newest first. Runs a few jobs at a time, oldest waiting job next. */
export class Queue {
  #jobs: Job[];
  #running = new Map<string, Running>();
  #start: StartJob;
  #changed: () => void;
  #limit: number;
  #pacer: Pacer;
  #pauses = new Map<string, number>();
  #wake: NodeJS.Timeout | undefined;

  constructor(options: { jobs: Job[]; start: StartJob; changed: () => void; limit: number; pacer: Pacer }) {
    // Anything still active in a saved list was cut off when the app closed.
    this.#jobs = options.jobs.map((job) => (ACTIVE.has(job.state) ? { ...job, state: "stopped", speed: null, eta: null, resumeAt: null } : job));
    this.#start = options.start;
    this.#changed = options.changed;
    this.#limit = options.limit;
    this.#pacer = options.pacer;
  }

  get jobs(): Job[] {
    return this.#jobs;
  }

  get busy(): boolean {
    return this.#jobs.some((job) => ACTIVE.has(job.state));
  }

  find(id: string): Job | undefined {
    return this.#jobs.find((job) => job.id === id);
  }

  setLimit(limit: number): void {
    this.#limit = limit;
    this.#fill();
  }

  add(items: VideoItem[], choice: SaveChoice): void {
    for (const item of items) {
      this.#jobs.unshift({
        id: crypto.randomUUID(), item, choice, state: "waiting",
        progress: 0, speed: null, eta: null, file: null, error: null, resumeAt: null,
      });
    }
    this.#fill();
    this.#changed();
  }

  stop(id: string): void {
    const job = this.find(id);
    if (!job || !ACTIVE.has(job.state)) return;
    this.#pauses.delete(id);
    this.#settle(job, { state: "stopped" });
    this.#running.get(id)?.stop();
  }

  stopAll(): void {
    for (const job of this.#jobs) this.stop(job.id);
  }

  retry(id: string): void {
    const job = this.find(id);
    // A stopped job may still be shutting down; its slot frees when it has.
    if (!job || this.#running.has(id) || (job.state !== "failed" && job.state !== "stopped")) return;
    Object.assign(job, { state: "waiting", progress: 0, error: null });
    this.#pacer.resume();
    this.#fill();
    this.#changed();
  }

  remove(id: string): void {
    this.stop(id);
    this.#jobs = this.#jobs.filter((job) => job.id !== id);
    this.#changed();
  }

  clearFinished(): void {
    this.#jobs = this.#jobs.filter((job) => ACTIVE.has(job.state));
    this.#changed();
  }

  #settle(job: Job, change: Partial<Job>): void {
    Object.assign(job, { speed: null, eta: null, resumeAt: null }, change);
    this.#changed();
  }

  #fill(): void {
    clearTimeout(this.#wake);
    const waiting = () => this.#jobs.filter((job) => job.state === "waiting" && !this.#running.has(job.id));
    while (this.#running.size < this.#limit) {
      const next = waiting().findLast((job) => this.#pacer.readyAt(job.item) <= Date.now());
      if (!next) break;
      this.#run(next);
    }
    const held = waiting();
    for (const job of held) job.resumeAt = this.#pacer.pausedUntil(job.item);
    if (held.length === 0 || this.#running.size >= this.#limit) return;
    const soonest = Math.min(...held.map((job) => this.#pacer.readyAt(job.item)));
    this.#wake = setTimeout(() => { this.#fill(); this.#changed(); }, Math.max(50, soonest - Date.now()));
    this.#wake.unref();
  }

  #run(job: Job): void {
    Object.assign(job, { state: "saving", resumeAt: null });
    this.#pacer.started(job.item.url);
    const running = this.#start(job, (event) => {
      if (job.state !== "saving") return;
      if (event.type === "progress") {
        job.progress = Math.max(job.progress, event.progress);
        job.speed = event.speed;
        job.eta = event.eta;
      } else if (event.type === "finishing" && job.progress >= 0.9) {
        Object.assign(job, { state: "finishing", progress: 1, speed: null, eta: null });
      }
      this.#changed();
    });
    this.#running.set(job.id, running);
    running.finished
      .then(
        (file) => { 
          if (job.state === "stopped") return;
          this.#pacer.worked(job.item.url);
          this.#pauses.delete(job.id);
          this.#settle(job, { state: "done", progress: 1, file });
        },
        (error: unknown) => {
          if (job.state === "stopped") return;
          if (error instanceof RateLimited) {
            this.#pacer.limited(job.item.url);
            const pauses = (this.#pauses.get(job.id) ?? 0) + 1;
            this.#pauses.set(job.id, pauses);
            if (this.#pacer.pausedUntil(job.item) !== null && pauses <= MAX_PAUSES) {
              this.#settle(job, { state: "waiting", progress: 0 });
              return;
            }
          }
          this.#pauses.delete(job.id);
          this.#settle(job, { state: "failed", error: error instanceof Error ? error.message : String(error) });
        },
      )
      .finally(() => {
        this.#running.delete(job.id);
        this.#jobs = this.#jobs.filter((j, index) => index < MAX_REMEMBERED || ACTIVE.has(j.state));
        this.#fill();
        this.#changed();
      });
  }
}
