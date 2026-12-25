import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import { test } from "node:test";
import { Pacer, RateLimited } from "../src/main/pacer.ts";
import { Queue } from "../src/main/queue.ts";
import type { OutputEvent } from "../src/main/ytdlp-output.ts";
import type { Job, SaveChoice } from "../src/shared/types.ts";

const choice: SaveChoice = { kind: "video", maxHeight: null, compatible: false, subtitles: false, audioFormat: "mp3" };
const item = (title: string) => ({ url: `https://x.test/${title}`, title, channel: "", duration: null, thumbnail: null });

function setup(limit = 2, jobs: Job[] = [], pacer = new Pacer()) {
  const started = new Map<string, { emit: (e: OutputEvent) => void; finish: (file: string) => void; fail: (e: Error) => void; stopped: boolean }>();
  const queue = new Queue({
    jobs, limit, pacer, changed: () => {},
    start(job, emit) {
      const { promise, resolve, reject } = Promise.withResolvers<string>();
      const control = { emit, finish: resolve, fail: reject, stopped: false };
      started.set(job.item.title, control);
      return { finished: promise, stop() { control.stopped = true; reject(new Error("Stopped")); } };
    },
  });
  const state = (title: string) => queue.jobs.find((j) => j.item.title === title)?.state;
  return { queue, started, state };
}

test("runs up to the limit, in the order added", async () => {
  const { queue, started, state } = setup(2);
  queue.add([item("a"), item("b"), item("c")], choice);
  assert.deepEqual([...started.keys()], ["a", "b"]);
  started.get("a")!.finish("a.mp4");
  await tick();
  assert.equal(state("a"), "done");
  assert.equal(state("c"), "saving");
});

test("one failure does not hold up the rest, and can be retried", async () => {
  const { queue, started, state } = setup(1);
  queue.add([item("a"), item("b")], choice);
  started.get("a")!.fail(new Error("No signal"));
  await tick();
  const failed = queue.jobs.find((j) => j.item.title === "a")!;
  assert.equal(failed.error, "No signal");
  assert.equal(state("b"), "saving");
  queue.retry(failed.id);
  assert.equal(state("a"), "waiting");
});

test("stopping ends the download and frees its place", async () => {
  const { queue, started, state } = setup(1);
  queue.add([item("a"), item("b")], choice);
  queue.stop(queue.jobs.find((j) => j.item.title === "a")!.id);
  await tick();
  assert.ok(started.get("a")!.stopped);
  assert.equal(state("a"), "stopped");
  assert.equal(state("b"), "saving");
});

test("progress never runs backwards", () => {
  const { queue, started } = setup(1);
  queue.add([item("a")], choice);
  started.get("a")!.emit({ type: "progress", progress: 0.8, speed: 1, eta: 1 });
  started.get("a")!.emit({ type: "progress", progress: 0.2, speed: 1, eta: 1 });
  assert.equal(queue.jobs[0]!.progress, 0.8);
});

test("downloads cut off by closing the app come back as stopped", () => {
  const first = setup(1);
  first.queue.add([item("a")], choice);
  assert.equal(setup(1, structuredClone(first.queue.jobs)).state("a"), "stopped");
});

const youtube = (id: string) => ({ ...item(id), url: `https://www.youtube.com/watch?v=${id}` });

test("YouTube downloads start apart; other sites are not held up", () => {
  const { queue, started } = setup(4);
  queue.add([youtube("a"), youtube("b"), item("c")], choice);
  assert.deepEqual([...started.keys()].sort(), ["a", "c"]);
});

test("being told to slow down pauses the download, then it carries on", async () => {
  const now = Date.now();
  const { queue, started, state } = setup(1, [], new Pacer(() => now));
  queue.add([youtube("a"), item("b")], choice);
  started.get("a")!.fail(new RateLimited("Slow down"));
  await tick();
  const paused = queue.jobs.find((j) => j.item.title === "a")!;
  assert.equal(paused.state, "waiting");
  assert.equal(paused.resumeAt, now + 15 * 60_000);
  assert.equal(state("b"), "saving");
});

test("trying again by hand skips the pause", async () => {
  const { queue, started, state } = setup(1);
  queue.add([youtube("a")], choice);
  started.get("a")!.fail(new RateLimited("Slow down"));
  await tick();
  const id = queue.jobs[0]!.id;
  queue.stop(id);
  assert.equal(state("a"), "stopped");
  queue.retry(id);
  assert.equal(queue.jobs[0]!.resumeAt, null);
});

test("pauses grow, count once per refusal, and reset after a success", () => {
  let now = 0;
  const pacer = new Pacer(() => now);
  const video = youtube("a");
  pacer.limited(video.url);
  pacer.limited(video.url);
  assert.equal(pacer.pausedUntil(video), 15 * 60_000);
  now = 15 * 60_000;
  assert.equal(pacer.pausedUntil(video), null);
  pacer.limited(video.url);
  assert.equal(pacer.pausedUntil(video), 45 * 60_000);
  pacer.worked(video.url);
  assert.equal(pacer.pausedUntil(video), null);
  assert.equal(pacer.readyAt(item("x")), 0);
});
