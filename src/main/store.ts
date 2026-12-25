import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

/** A small JSON file. Written to one side first, so a crash can't leave half a file. */
export class JsonFile<T> {
  #file: string;

  constructor(file: string) {
    this.#file = file;
  }

  read(fallback: T): T {
    try {
      return JSON.parse(readFileSync(this.#file, "utf8")) as T;
    } catch {
      return fallback;
    }
  }

  write(value: T): void {
    mkdirSync(path.dirname(this.#file), { recursive: true });
    writeFileSync(`${this.#file}.new`, JSON.stringify(value));
    renameSync(`${this.#file}.new`, this.#file);
  }
}
