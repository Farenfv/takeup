import { findLink, formatDuration } from "../shared/format.ts";
import { browsers, browserChoice } from "../shared/types.ts";
import type { Job, Kind, Lookup, SaveChoice, Settings, SetupStatus, TakeupApi } from "../shared/types.ts";
import { Reels } from "./reels.ts";
import { Shelf } from "./shelf.ts";

declare global {
  interface Window { takeup: TakeupApi }
}

const api = window.takeup;
const get = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const tape = get("tape");
const form = get<HTMLFormElement>("link-form");
const link = get<HTMLInputElement>("link");
const go = get<HTMLButtonElement>("link-go");
const note = get("note");
const quality = get<HTMLSelectElement>("quality");
const audioFormat = get<HTMLSelectElement>("audio-format");
const compatible = get<HTMLInputElement>("compatible");
const subtitles = get<HTMLInputElement>("subtitles");
const saveVideo = get<HTMLButtonElement>("save-video");
const saveAudio = get<HTMLButtonElement>("save-audio");
const settingsDialog = get<HTMLDialogElement>("settings");

const reels = new Reels();
get("deck-reels").append(reels.element);

const COMMON_HEIGHTS = [2160, 1440, 1080, 720, 480, 360];
let loaded: Lookup | null = null;
let looking = false;
let setup: SetupStatus = { state: "working", message: "Starting up", progress: null };

// Short messages

let toastTimer: number | undefined;
function toast(message: string): void {
  const box = get("toast");
  box.textContent = message;
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { box.hidden = true; }, 5000);
}

function say(message: string, problem = false): void {
  note.textContent = message;
  note.classList.toggle("problem", problem);
}

// The deck

function fillQualities(heights: number[]): void {
  const best = heights[0];
  const options = [new Option(loaded?.type === "single" && best ? `Best (${best}p)` : "Best available", "")];
  for (const height of heights) if (height !== best || loaded?.type !== "single") options.push(new Option(`${height}p`, String(height)));
  const previous = quality.value;
  quality.replaceChildren(...options);
  quality.value = options.some((option) => option.value === previous) ? previous : "";
}

function drawDeck(): void {
  form.hidden = loaded !== null;
  get("loaded").hidden = loaded === null;
  tape.classList.toggle("is-loaded", loaded !== null);
  saveVideo.disabled = saveAudio.disabled = loaded === null;
  link.disabled = go.disabled = looking;
  go.textContent = looking ? "Looking" : link.value.trim() ? "Load" : "Paste";
  const settingUp = setup.state === "working";
  reels.set(settingUp && setup.state === "working" ? (setup.progress ?? 0) : 0, looking || settingUp);

  const count = loaded?.type === "playlist" ? loaded.items.length : 1;
  get("save-video-text").textContent = count > 1 ? `Save ${count} videos` : "Save video";
  get("save-audio-text").textContent = count > 1 ? `Save ${count} as audio` : "Save audio";
  if (!loaded) return;

  const first = loaded.type === "single" ? loaded.item : loaded.items[0]!;
  get("loaded-title").textContent = loaded.type === "single" ? loaded.item.title : loaded.title;
  get("loaded-detail").textContent = loaded.type === "single"
    ? [first.channel, formatDuration(first.duration)].filter(Boolean).join(", ")
    : `Playlist with ${count} ${count === 1 ? "video" : "videos"}`;
  const picture = get<HTMLImageElement>("loaded-picture");
  picture.hidden = !first.thumbnail;
  if (first.thumbnail) picture.src = first.thumbnail;
}

async function load(text: string): Promise<void> {
  if (looking) return;
  const url = findLink(text);
  if (!url) {
    link.focus();
    say(text.trim() ? "That isn't a link. Copy the video's address, then paste it here." : "Copy a video's address first, then press Paste.", true);
    return;
  }
  loaded = null;
  looking = true;
  link.value = url;
  say(setup.state === "ready" ? "Reading the link" : "This will load once setup is done");
  drawDeck();
  const answer = await api.lookup(url);
  looking = false;
  if (answer.ok) {
    loaded = answer.value;
    fillQualities(loaded.type === "single" ? loaded.heights : COMMON_HEIGHTS);
    say("");
    drawDeck();
    get("loaded-title").focus();
  } else {
    say(answer.error, true);
    if (/\[B[13]\]/.test(answer.error) && browser.value !== "firefox") offerFirefox();
    drawDeck();
    link.focus();
    link.select();
  }
}

/** Firefox is the one browser whose sign-in Windows lets other apps read while it's open. */
function offerFirefox(): void {
  const button = document.createElement("button");
  button.id = "use-firefox";
  button.type = "button";
  button.textContent = "Switch to Firefox";
  button.addEventListener("click", async () => {
    button.disabled = true;
    showSettings(await api.setBrowser("firefox"));
    await load(link.value);
  });
  note.append(" ", button);
}

function eject(): void {
  loaded = null;
  link.value = "";
  say("");
  fillQualities(COMMON_HEIGHTS);
  drawDeck();
  link.focus();
}

async function save(kind: Kind): Promise<void> {
  if (!loaded) return;
  const choice: SaveChoice = {
    kind,
    maxHeight: quality.value ? Number(quality.value) : null,
    compatible: compatible.checked,
    subtitles: subtitles.checked,
    audioFormat: audioFormat.value as SaveChoice["audioFormat"],
  };
  const answer = await api.save(loaded.type === "single" ? [loaded.item] : loaded.items, choice);
  if (!answer.ok) toast(answer.error);
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  await load(link.value.trim() || (await api.readClipboard()));
});
link.addEventListener("input", () => { say(""); drawDeck(); });
link.addEventListener("paste", (event) => {
  const text = event.clipboardData?.getData("text") ?? "";
  if (!findLink(text)) return;
  event.preventDefault();
  void load(text);
});
get("eject").addEventListener("click", eject);
saveVideo.addEventListener("click", () => void save("video"));
saveAudio.addEventListener("click", () => void save("audio"));

// A link can be pasted or dropped anywhere in the window.
document.addEventListener("paste", (event) => {
  if (event.defaultPrevented || event.target === link || settingsDialog.open) return;
  void load(event.clipboardData?.getData("text") ?? "");
});
document.addEventListener("dragover", (event) => event.preventDefault());
document.addEventListener("drop", (event) => {
  event.preventDefault();
  void load(event.dataTransfer?.getData("text/uri-list") || event.dataTransfer?.getData("text") || "");
});

// Choices are remembered between visits.
for (const control of [audioFormat, compatible, subtitles]) {
  const box = control instanceof HTMLInputElement ? control : null;
  const stored = localStorage.getItem(control.id);
  if (stored !== null) {
    if (box) box.checked = stored === "true";
    else control.value = stored;
  }
  control.addEventListener("change", () => localStorage.setItem(control.id, box ? String(box.checked) : control.value));
}

// Setup

function showSetup(status: SetupStatus): void {
  const wasReady = setup.state === "ready";
  setup = status;
  get("setup-retry")?.remove();
  if (status.state === "working") {
    const percent = status.progress === null ? "" : ` ${Math.floor(status.progress * 100)}%`;
    if (status.message !== "Starting up") say(`First-time setup. ${status.message}${percent}`);
  } else if (status.state === "failed") {
    say(`${status.message} `, true);
    const retry = document.createElement("button");
    retry.id = "setup-retry";
    retry.type = "button";
    retry.textContent = "Try again";
    retry.addEventListener("click", () => void api.retrySetup());
    note.append(retry);
  } else if (!wasReady && !note.classList.contains("problem")) {
    say(looking ? "Reading the link" : "");
  }
  drawDeck();
}

// Shelf

const shelf = new Shelf(get("jobs"), api, toast);
function showJobs(jobs: Job[]): void {
  shelf.show(jobs);
  get("shelf-empty").hidden = jobs.length > 0;
  get("clear").hidden = !jobs.some((job) => ["done", "failed", "stopped"].includes(job.state));
}
get("clear").addEventListener("click", () => void api.clearFinished());

// Settings

const browser = get<HTMLSelectElement>("browser");
for (const [value, label] of Object.entries(browsers)) browser.add(new Option(label, value));

function showSettings(settings: Settings): void {
  get("folder").textContent = settings.folder;
  get<HTMLSelectElement>("simultaneous").value = String(settings.simultaneous);
  browser.value = settings.browser;
}
get("settings-open").addEventListener("click", () => settingsDialog.showModal());
get("folder-change").addEventListener("click", async () => showSettings(await api.chooseFolder()));
get<HTMLSelectElement>("simultaneous").addEventListener("change", async (event) =>
  showSettings(await api.setSimultaneous(Number((event.target as HTMLSelectElement).value))));
browser.addEventListener("change", async () =>
  showSettings(await api.setBrowser(browserChoice(browser.value))));

api.onJobs(showJobs);
api.onSetup(showSetup);
fillQualities(COMMON_HEIGHTS);
drawDeck();
link.focus();
void api.getJobs().then(showJobs);
void api.getSetup().then(showSetup);
void api.getSettings().then(showSettings);
