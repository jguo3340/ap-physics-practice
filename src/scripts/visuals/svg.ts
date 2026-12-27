// Small drawing helpers shared by the interactive visuals in src/components/visuals.
//
// Each visual draws into an <svg> whose coordinates are real screen pixels: when
// the box changes size, the visual lays itself out again. That keeps the text the
// same readable size on a phone and on a laptop, instead of shrinking a fixed
// drawing down to fit a narrow screen.

const NS = 'http://www.w3.org/2000/svg';

export type Attrs = Record<string, string | number>;
export type Point = [number, number];

/** Makes an SVG element, sets its attributes, and adds it to `parent`. */
export function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  parent?: Element,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  set(el, attrs);
  parent?.appendChild(el);
  return el;
}

export function set(el: Element, attrs: Attrs) {
  for (const key in attrs) el.setAttribute(key, String(attrs[key]));
}

/** Adds a text label. */
export function label(parent: Element, x: number, y: number, text: string, attrs: Attrs = {}) {
  const el = svg('text', { x, y, ...attrs }, parent);
  el.textContent = text;
  return el;
}

/**
 * A label with subscripts: pass the pieces in order, and every second piece is
 * written as a subscript. subLabel(g, x, y, ['v', 'y', ' = 0']) draws v_y = 0.
 */
export function subLabel(parent: Element, x: number, y: number, pieces: string[], attrs: Attrs = {}) {
  const el = svg('text', { x, y, ...attrs }, parent);
  setSubText(el, pieces);
  return el;
}

/** Replaces a label's text with pieces whose every second one is a subscript. */
export function setSubText(el: SVGTextElement, pieces: string[]) {
  el.replaceChildren();
  pieces.forEach((piece, i) => {
    if (!piece) return;
    const span = svg('tspan', i % 2 ? { class: 'sub', 'baseline-shift': 'sub' } : {}, el);
    span.textContent = piece;
  });
}

/** "M x y L x y ..." through the points. */
export function linePath(points: Point[]): string {
  return points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
}

/**
 * An arrow from (x1, y1) to (x2, y2) with an open, hand-drawn style head, as one
 * path. Returns an empty path when the arrow is too short to draw.
 */
export function arrowPath(x1: number, y1: number, x2: number, y2: number, head = 10): string {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = Math.hypot(dx, dy);
  if (length < 3) return '';
  const size = Math.min(head, length * 0.6);
  const ux = dx / length;
  const uy = dy / length;
  // Two short strokes swept back at about 30° from the shaft.
  const back = (side: number): Point => [
    x2 - size * (ux * 0.87 - uy * 0.5 * side),
    y2 - size * (uy * 0.87 + ux * 0.5 * side),
  ];
  const [ax, ay] = back(1);
  const [bx, by] = back(-1);
  return `M${x1.toFixed(1)} ${y1.toFixed(1)} L${x2.toFixed(1)} ${y2.toFixed(1)} M${ax.toFixed(1)} ${ay.toFixed(1)} L${x2.toFixed(1)} ${y2.toFixed(1)} L${bx.toFixed(1)} ${by.toFixed(1)}`;
}

/** A number with a real minus sign and no "−0.0". */
export function fmt(value: number, digits = 1): string {
  const rounded = Number(value.toFixed(digits));
  const text = (Object.is(rounded, -0) ? 0 : rounded).toFixed(digits);
  return text.replace('-', '−');
}

let counter = 0;
/** An id that is unique on the page, for filters and clip paths. */
export function uniqueId(prefix: string) {
  counter += 1;
  return `${prefix}-${counter}`;
}

/** Calls `draw` now and again whenever the element changes width. */
export function onResize(el: Element, draw: (width: number) => void) {
  let lastWidth = -1;
  const observer = new ResizeObserver(([entry]) => {
    const width = Math.round(entry.contentRect.width);
    if (width > 0 && width !== lastWidth) {
      lastWidth = width;
      draw(width);
    }
  });
  observer.observe(el);
}

/**
 * Runs `step(seconds)` once a frame while playing. `step` returns false to stop.
 * Frames are skipped while the tab is hidden, and a long pause never turns into
 * one big jump.
 */
export function makeClock(step: (dt: number) => boolean, onStop: () => void) {
  let frame = 0;
  let last = 0;
  let running = false;

  const tick = (now: number) => {
    const dt = last ? Math.min((now - last) / 1000, 0.05) : 0;
    last = now;
    if (step(dt)) {
      frame = requestAnimationFrame(tick);
    } else {
      running = false;
      onStop();
    }
  };

  return {
    get running() {
      return running;
    },
    start() {
      if (running) return;
      running = true;
      last = 0;
      frame = requestAnimationFrame(tick);
    },
    stop() {
      if (!running) return;
      running = false;
      cancelAnimationFrame(frame);
      onStop();
    },
  };
}

/** Maps a time range and a value range onto a box on the screen. */
export class Plot {
  constructor(
    public x: number,
    public y: number,
    public w: number,
    public h: number,
    public t0: number,
    public t1: number,
    public v0: number,
    public v1: number,
  ) {}

  px(t: number) {
    return this.x + ((t - this.t0) / (this.t1 - this.t0)) * this.w;
  }

  py(v: number) {
    return this.y + ((this.v1 - v) / (this.v1 - this.v0)) * this.h;
  }

  /** The curve value(t) from t0 to t1, as a path. */
  curve(value: (t: number) => number, from: number, to: number, steps = 80): string {
    if (to <= from) return '';
    const points: Point[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = from + ((to - from) * i) / steps;
      points.push([this.px(t), this.py(value(t))]);
    }
    return linePath(points);
  }
}

/** Range input helpers: read a slider as a number and show its value next to it. */
export function readSlider(root: Element, name: string) {
  const input = root.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  const output = root.querySelector<HTMLOutputElement>(`output[for="${input.id}"]`);
  const unit = input.dataset.unit ?? '';
  const digits = Number(input.dataset.digits ?? 1);
  const show = () => {
    if (output) output.textContent = `${fmt(Number(input.value), digits)}${unit ? ` ${unit}` : ''}`;
  };
  show();
  return {
    input,
    get value() {
      return Number(input.value);
    },
    set value(v: number) {
      input.value = String(v);
      show();
    },
    show,
  };
}
