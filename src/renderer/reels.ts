import { reelRadius } from "../shared/format.ts";

const SVG = "http://www.w3.org/2000/svg";
const HUB = 13;
const FULL = 34;
const LEFT = 42;
const RIGHT = 118;
const MIDDLE = 38;

function shape(name: string, attributes: Record<string, string | number>, parent: Element): SVGElement {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  parent.append(element);
  return element;
}

/** Two tape reels. Tape winds from the left one to the right one as work gets done. */
export class Reels {
  readonly element: SVGElement;
  #tape: [SVGElement, SVGElement];

  constructor() {
    this.element = document.createElementNS(SVG, "svg");
    this.element.setAttribute("viewBox", "0 0 160 76");
    this.element.setAttribute("class", "reels");
    this.#tape = [this.#reel(LEFT), this.#reel(RIGHT)];
    this.set(0, false);
  }

  #reel(x: number): SVGElement {
    const tape = shape("circle", { cx: x, cy: MIDDLE, class: "wound" }, this.element);
    const hub = shape("g", { class: "hub" }, this.element) as SVGGElement;
    hub.style.transformOrigin = `${x}px ${MIDDLE}px`;
    shape("circle", { cx: x, cy: MIDDLE, r: HUB, class: "hub-plate" }, hub);
    shape("circle", { cx: x, cy: MIDDLE, r: 7, class: "hub-hole" }, hub);
    for (let i = 0; i < 6; i++) {
      shape("rect", { x: x - 1.4, y: MIDDLE - 8.5, width: 2.8, height: 4, class: "hub-plate", transform: `rotate(${i * 60} ${x} ${MIDDLE})` }, hub);
    }
    return tape;
  }

  set(progress: number, turning: boolean): void {
    this.#tape[0].setAttribute("r", reelRadius(1 - progress, HUB, FULL).toFixed(2));
    this.#tape[1].setAttribute("r", reelRadius(progress, HUB, FULL).toFixed(2));
    this.element.classList.toggle("turning", turning);
  }
}
