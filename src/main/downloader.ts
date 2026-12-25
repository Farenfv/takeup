import { spawn, type ChildProcess } from "node:child_process";
import { access, mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import type { Job, Lookup } from "../shared/types.ts";
import { RateLimited } from "./pacer.ts";
import type { Running } from "./queue.ts";
import { lookupArgs, saveArgs, type ToolPaths } from "./ytdlp-args.ts";
import { explainError, isRateLimit, parseLine, parseLookup, type OutputEvent } from "./ytdlp-output.ts";

/**
 * What recent lookups learned, so saving doesn't ask the site the same question again.
 * Fewer requests means faster starts and less chance of being rate limited.
 * If the details have gone stale, yt-dlp falls back to the link by itself.
 */
const recent = new Map<string, { json: string; at: number }>();
const FRESH_FOR = 60 * 60 * 1000;

function remember(url: string, json: string): void {
  recent.set(url, { json, at: Date.now() });
  for (const key of recent.keys()) if (recent.size > 20) recent.delete(key);
}

function recall(url: string): string | null {
  const entry = recent.get(url);
  return entry && Date.now() - entry.at < FRESH_FOR ? entry.json : null;
}

function start(tools: ToolPaths, args: string[]): ChildProcess {
  return spawn(tools.ytdlp, args, {
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    // Lets yt-dlp use this app's own program as its Node runtime.
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", PYTHONIOENCODING: "utf-8" },
  });
}

/** yt-dlp starts helpers of its own, so end the whole family. */
function killTree(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null) return;
  if (process.platform === "win32") spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
  else child.kill("SIGKILL");
}

const failure = (stderr: string, tools: ToolPaths): Error => new (isRateLimit(stderr) ? RateLimited : Error)(explainError(stderr, tools.firefoxSignIn));

function exitCode(child: ChildProcess): Promise<number | null> {
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
}

export async function lookup(url: string, tools: ToolPaths, signal: AbortSignal): Promise<Lookup> {
  const known = tools.firefoxSignIn ? null : recall(url);
  if (known) return parseLookup(known, url);
  const child = start(tools, lookupArgs(url, tools));
  const onAbort = () => killTree(child);
  signal.addEventListener("abort", onAbort, { once: true });
  const out: Buffer[] = [];
  let errors = "";
  child.stdout?.on("data", (chunk: Buffer) => out.push(chunk));
  child.stderr?.on("data", (chunk: Buffer) => { errors += chunk.toString("utf8"); });
  try {
    const code = await exitCode(child);
    if (signal.aborted) throw new Error("Looking up this link took too long. Try again.");
    if (code !== 0) throw failure(errors, tools);
    const json = Buffer.concat(out).toString("utf8");
    const found = parseLookup(json, url);
    if (found.type === "single" && !tools.firefoxSignIn) {
      remember(found.item.url, json);
      if (url !== found.item.url) remember(url, json);
    }
    return found;
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

/** Finds a name that isn't taken: "Song.mp3", then "Song (2).mp3", and so on. */
export async function freePath(folder: string, name: string): Promise<string> {
  const { name: stem, ext } = path.parse(name);
  for (let n = 1; ; n++) {
    const candidate = path.join(folder, n === 1 ? name : `${stem} (${n})${ext}`);
    try {
      await access(candidate);
    } catch {
      return candidate;
    }
  }
}

/** Each job works in its own folder, so a stopped download never leaves scraps behind. */
export function save(job: Job, folder: string, getTools: () => Promise<ToolPaths>, onEvent: (event: OutputEvent) => void): Running {
  const workspace = path.join(folder, `.takeup-${job.id}`);
  let child: ChildProcess | undefined;
  let stopped = false;

  const run = async (): Promise<string> => {
    try {
      const tools = await getTools();
      await mkdir(workspace, { recursive: true });
      const known = tools.firefoxSignIn ? null : recall(job.item.url);
      const infoFile = path.join(workspace, "lookup.info.json");
      if (known) await writeFile(infoFile, known);
      if (stopped) throw new Error("Stopped");
      child = start(tools, saveArgs(known ? { infoFile } : { url: job.item.url }, job.choice, workspace, tools));
      let errors = "";
      let file: string | null = null;
      child.stderr?.on("data", (chunk: Buffer) => { errors += chunk.toString("utf8"); });
      const lines = createInterface({ input: child.stdout! });
      lines.on("line", (line) => {
        const event = parseLine(line);
        if (event?.type === "file") file = event.path;
        if (event) onEvent(event);
      });
      const code = await exitCode(child);
      if (stopped) throw new Error("Stopped");
      if (code !== 0 || !file) throw failure(errors, tools);
      const target = await freePath(folder, path.basename(file));
      await rename(path.join(workspace, path.basename(file)), target);
      return target;
    } finally {
      await rm(workspace, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
    }
  };

  return {
    finished: run(),
    stop() {
      stopped = true;
      if (child) killTree(child);
    },
  };
}

/** Clears workspaces left by a crash or power cut. */
export async function sweepWorkspaces(folder: string): Promise<void> {
  const names = await readdir(folder).catch(() => []);
  const leftovers = names.filter((name) => /^\.takeup-[0-9a-f-]{36}$/.test(name));
  await Promise.all(leftovers.map((name) => rm(path.join(folder, name), { recursive: true, force: true }).catch(() => {})));
}
