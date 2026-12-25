import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeTheme, net, session, shell } from "electron";
import { access } from "node:fs/promises";
import path from "node:path";
import { browserChoice } from "../shared/types.ts";
import type { Job, Result, Settings, SetupStatus } from "../shared/types.ts";
import { lookup, save, sweepWorkspaces } from "./downloader.ts";
import { isYouTube, Pacer, RateLimited } from "./pacer.ts";
import { Queue } from "./queue.ts";
import { JsonFile } from "./store.ts";
import { prepareTools } from "./tools.ts";
import { checkChoice, checkItems, checkUrl } from "./validate.ts";
import type { ToolPaths } from "./ytdlp-args.ts";

const LOOKUP_LIMIT = 90_000;
const PAGE = path.join(__dirname, "index.html");

app.setAppUserModelId("io.github.farenfv.takeup");

if (!app.requestSingleInstanceLock()) app.quit();
else void app.whenReady().then(main);

function main(): void {
  const data = app.getPath("userData");
  const settingsFile = new JsonFile<Partial<Settings>>(path.join(data, "takeup-settings.json"));
  const jobsFile = new JsonFile<Job[]>(path.join(data, "takeup-shelf.json"));
  const saved: Partial<Settings> & { firefoxSignIn?: boolean } = settingsFile.read({});
  const settings: Settings = {
    folder: saved.folder ?? app.getPath("downloads"),
    simultaneous: saved.simultaneous ?? 2,
    browser: browserChoice(saved.browser ?? (saved.firefoxSignIn === true ? "firefox" : "none")),
  };

  let window: BrowserWindow | null = null;
  const send = (channel: string, value: unknown) => {
    if (window && !window.isDestroyed()) window.webContents.send(channel, value);
  };

  // Installed copies work offline. Development builds fetch tools on demand.
  let setup: SetupStatus = { state: "working", message: "Starting up", progress: null };
  let tools: Promise<ToolPaths>;
  const report = (status: SetupStatus) => {
    setup = status;
    send("setup", status);
  };
  const startSetup = () => {
    tools = prepareTools({
      bin: path.join(data, "tools"),
      bundled: app.isPackaged ? path.join(process.resourcesPath, "tools") : undefined,
      node: process.execPath, fetch: (url) => net.fetch(url), report,
    });
    tools.catch((error: unknown) => {
      console.error("Setup failed:", error);
      report({ state: "failed", message: "Takeup couldn't start its tools. Retry setup or reinstall Takeup if files are missing." });
    });
  };
  const getTools = async (url: string): Promise<ToolPaths> => {
    const ready = await tools.catch(() => { throw new Error("Takeup isn't set up yet. Finish setup, then try again."); });
    return { ...ready, browser: isYouTube(url) ? settings.browser : "none" };
  };
  startSetup();

  // Downloads. Progress arrives many times a second; the window needs far fewer.
  let timer: NodeJS.Timeout | undefined;
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    send("jobs", queue.jobs);
    try {
      jobsFile.write(queue.jobs);
    } catch (error) {
      console.error("Could not save the shelf:", error);
    }
    const active = queue.jobs.filter((job) => job.state === "saving" || job.state === "finishing");
    if (window && !window.isDestroyed()) {
      window.setProgressBar(active.length ? active.reduce((sum, job) => sum + job.progress, 0) / active.length : -1);
    }
  };
  const pacer = new Pacer();
  const queue = new Queue({
    pacer,
    jobs: jobsFile.read([]),
    limit: settings.simultaneous,
    changed: () => { timer ??= setTimeout(flush, 200); },
    start: (job, onEvent) => save(job, settings.folder, () => getTools(job.item.url), onEvent),
  });
  void sweepWorkspaces(settings.folder);

  // Requests from the window.
  const handle = (channel: string, action: (...args: unknown[]) => unknown) => {
    ipcMain.handle(channel, (event, ...args) => {
      if (event.senderFrame !== window?.webContents.mainFrame) throw new Error("Unknown sender");
      return action(...args);
    });
  };
  const result = async <T>(action: () => Promise<T> | T): Promise<Result<T>> => {
    try {
      return { ok: true, value: await action() };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
  const savedFile = async (id: unknown): Promise<string> => {
    const file = queue.find(String(id))?.file;
    if (!file) throw new Error("This one hasn't been saved yet.");
    await access(file).catch(() => { throw new Error("That file has been moved or deleted."); });
    return file;
  };

  handle("lookup", (url) => result(async () => {
    const checked = checkUrl(url);
    const ready = await getTools(checked);
    pacer.started(checked);
    try {
      return await lookup(checked, ready, AbortSignal.timeout(LOOKUP_LIMIT));
    } catch (error) {
      if (error instanceof RateLimited) pacer.limited(checked);
      throw error;
    }
  }));
  handle("save", (items, choice) => result(() => {
    queue.add(checkItems(items), checkChoice(choice));
    return null;
  }));
  handle("stop", (id) => queue.stop(String(id)));
  handle("retry", (id) => queue.retry(String(id)));
  handle("remove", (id) => queue.remove(String(id)));
  handle("clearFinished", () => queue.clearFinished());
  handle("play", (id) => result(async () => {
    const problem = await shell.openPath(await savedFile(id));
    if (problem) throw new Error("Windows couldn't open that file. Check that you have a media player installed.");
    return null;
  }));
  handle("reveal", (id) => result(async () => {
    shell.showItemInFolder(await savedFile(id));
    return null;
  }));
  handle("readClipboard", () => clipboard.readText());
  handle("getJobs", () => queue.jobs);
  handle("getSetup", () => setup);
  handle("retrySetup", () => {
    if (setup.state !== "failed") return;
    report({ state: "working", message: "Trying again", progress: null });
    startSetup();
  });
  handle("getSettings", () => settings);
  handle("chooseFolder", async () => {
    const picked = await dialog.showOpenDialog(window!, { defaultPath: settings.folder, properties: ["openDirectory", "createDirectory"] });
    if (picked.filePaths[0]) {
      settings.folder = picked.filePaths[0];
      settingsFile.write(settings);
    }
    return settings;
  });
  handle("setSimultaneous", (count) => {
    settings.simultaneous = Math.min(4, Math.max(1, Math.round(Number(count)) || 2));
    settingsFile.write(settings);
    queue.setLimit(settings.simultaneous);
    return settings;
  });

  handle("setBrowser", (value) => {
    settings.browser = browserChoice(value);
    settingsFile.write(settings);
    return settings;
  });

  // The window needs no camera, location or other special permission.
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));

  const frame = () => (nativeTheme.shouldUseDarkColors
    ? { color: "#17143a", symbolColor: "#e9ebf7", height: 44 }
    : { color: "#cdd5e8", symbolColor: "#1b1842", height: 44 });

  window = new BrowserWindow({
    width: 940, height: 820, minWidth: 620, minHeight: 560,
    show: false,
    title: "Takeup",
    backgroundColor: frame().color,
    titleBarStyle: "hidden",
    titleBarOverlay: frame(),
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
  });
  window.removeMenu();
  window.once("ready-to-show", () => window?.show());
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  nativeTheme.on("updated", () => {
    if (window && !window.isDestroyed()) window.setTitleBarOverlay(frame());
  });
  window.on("close", (event) => {
    if (!queue.busy || !window) return;
    const answer = dialog.showMessageBoxSync(window, {
      type: "question", buttons: ["Keep downloading", "Stop and close"], defaultId: 0, cancelId: 0,
      message: "Downloads are still running", detail: "Closing Takeup stops them. You can start them again next time.",
    });
    if (answer === 0) event.preventDefault();
  });
  window.on("closed", () => { window = null; });
  void window.loadFile(PAGE);

  app.on("second-instance", () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.on("window-all-closed", () => {
    queue.stopAll();
    flush();
    app.quit();
  });
}
