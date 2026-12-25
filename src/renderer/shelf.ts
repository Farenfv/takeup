import { formatDuration, formatSpeed } from "../shared/format.ts";
import type { Job, TakeupApi } from "../shared/types.ts";
import { Reels } from "./reels.ts";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ""): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

function formatName({ choice }: Job): string {
  if (choice.kind === "audio") return choice.audioFormat === "original" ? "Audio" : choice.audioFormat.toUpperCase();
  return choice.maxHeight ? `${choice.maxHeight}p` : "Best";
}

function statusText(job: Job): string {
  switch (job.state) {
    case "waiting":
      return job.resumeAt
        ? `YouTube asked for a break. Trying again at ${new Date(job.resumeAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
        : "Waiting its turn";
    case "saving": {
      if (job.progress === 0) return "Starting";
      const left = job.eta ? `, ${formatDuration(job.eta)} left` : "";
      const speed = job.speed ? ` at ${formatSpeed(job.speed)}` : "";
      return `${Math.floor(job.progress * 100)}%${speed}${left}`;
    }
    case "finishing": return "Putting the file together";
    case "done": return "Saved";
    case "failed": return job.error ?? "Didn't save";
    case "stopped": return "Stopped";
  }
}

type Action = "play" | "reveal" | "stop" | "retry" | "remove";
const LABELS: Record<Action, string> = { play: "Play", reveal: "Show in folder", stop: "Stop", retry: "Try again", remove: "Remove" };
const ACTIONS: Record<Job["state"], Action[]> = {
  waiting: ["stop"], saving: ["stop"], finishing: ["stop"],
  done: ["play", "reveal", "remove"], failed: ["retry", "remove"], stopped: ["retry", "remove"],
};

class Row {
  readonly element = el("li", "spine");
  #reels = new Reels();
  #status = el("p", "spine-status");
  #actions = el("div", "spine-actions");
  #state: Job["state"] | null = null;
  #act: (action: Action, id: string) => void;

  constructor(job: Job, act: (action: Action, id: string) => void) {
    this.#act = act;
    this.element.classList.add(job.choice.kind);
    const words = el("div", "spine-words");
    const title = el("h3", "", job.item.title);
    title.title = job.item.title;
    words.append(title, this.#status);
    const reels = el("div", "spine-reels");
    reels.setAttribute("aria-hidden", "true");
    reels.append(this.#reels.element);
    this.element.append(el("span", "spine-format", formatName(job)), words, reels, this.#actions);
  }

  update(job: Job): void {
    this.#reels.set(job.progress, job.state === "saving" || job.state === "finishing");
    const text = statusText(job);
    if (this.#status.textContent !== text) this.#status.textContent = text;
    if (this.#state === job.state) return;
    const hadFocus = this.#actions.contains(document.activeElement);
    this.#state = job.state;
    this.element.dataset.state = job.state;
    this.#actions.replaceChildren(...ACTIONS[job.state].map((action) => {
      const button = el("button", "quiet", LABELS[action]);
      button.type = "button";
      button.setAttribute("aria-label", `${LABELS[action]}: ${job.item.title}`);
      button.addEventListener("click", () => this.#act(action, job.id));
      return button;
    }));
    if (hadFocus) this.#actions.querySelector("button")?.focus();
  }
}

export class Shelf {
  #rows = new Map<string, Row>();
  #list: HTMLElement;
  #act: (action: Action, id: string) => void;

  constructor(list: HTMLElement, api: TakeupApi, onProblem: (message: string) => void) {
    this.#list = list;
    this.#act = async (action, id) => {
      const answer = await api[action](id);
      if (answer && !answer.ok) onProblem(answer.error);
    };
  }

  show(jobs: Job[]): void {
    const wanted = new Set(jobs.map((job) => job.id));
    for (const [id, row] of this.#rows) {
      if (wanted.has(id)) continue;
      row.element.remove();
      this.#rows.delete(id);
    }
    jobs.forEach((job, index) => {
      let row = this.#rows.get(job.id);
      if (!row) {
        row = new Row(job, this.#act);
        this.#rows.set(job.id, row);
      }
      if (this.#list.children[index] !== row.element) this.#list.insertBefore(row.element, this.#list.children[index] ?? null);
      row.update(job);
    });
  }
}
