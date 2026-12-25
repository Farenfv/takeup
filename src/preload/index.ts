import { contextBridge, ipcRenderer } from "electron";
import type { TakeupApi } from "../shared/types.ts";

const ask = (channel: string) => (...args: unknown[]) => ipcRenderer.invoke(channel, ...args);
const listen = (channel: string) => (listener: (value: never) => void) => {
  ipcRenderer.on(channel, (_event, value) => listener(value as never));
};

const api = {
  lookup: ask("lookup"), save: ask("save"), stop: ask("stop"), retry: ask("retry"), remove: ask("remove"),
  clearFinished: ask("clearFinished"), play: ask("play"), reveal: ask("reveal"), readClipboard: ask("readClipboard"),
  getJobs: ask("getJobs"), getSetup: ask("getSetup"), retrySetup: ask("retrySetup"), getSettings: ask("getSettings"),
  chooseFolder: ask("chooseFolder"), setSimultaneous: ask("setSimultaneous"),
  setFirefoxSignIn: ask("setFirefoxSignIn"),
  onJobs: listen("jobs"), onSetup: listen("setup"),
} as TakeupApi;

contextBridge.exposeInMainWorld("takeup", api);
