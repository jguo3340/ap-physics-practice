// An exam-style free-body diagram, drawn next to a 3D scene: a dot for the
// object, one arrow per force starting at the dot, and a key with each
// force's size underneath. The net force is written under the diagram, not
// drawn on it, the way AP free-body diagrams are graded.
//
// Arrow lengths are to scale: `maxForce` newtons fill the diagram's radius.

import { fmt } from './svg';

/** pull = tension, a spring, or a push from an object; applied = your hand (orange, like the grips). */
export type ForceKind = 'gravity' | 'normal' | 'friction' | 'pull' | 'applied';

export interface FbdForce {
  kind: ForceKind;
  /** The symbol in pieces; every second piece is a subscript: ['F', 'g'] is F_g. */
  symbol: string[];
  /** A few words for the key, e.g. "gravity (weight)" */
  name: string;
  /** Components in newtons, with y up. */
  x: number;
  y: number;
  /** Drawn faint and dashed: a force inside the chosen system, which cancels its partner. */
  internal?: boolean;
}

export interface FbdOptions {
  /** Newtons that fill the diagram's radius. */
  maxForce: number;
  /** Turns the dashed axes, in degrees counterclockwise, e.g. to line up with a ramp. */
  tilt?: number;
  /** What the dashed axes are, written under the diagram, e.g. "along the ramp and perpendicular to it". */
  axes?: string;
  /** Net force in newtons, with words for its direction. */
  net?: { x: number; y: number; words: string };
}

const NS = 'http://www.w3.org/2000/svg';
const SIZE = 220;
const C = SIZE / 2;
const R = 76;

/** "F_g" written with a real subscript. Every second piece is a subscript. */
export const symbolHtml = (pieces: string[]) =>
  pieces
    .map((p, i) => (i % 2 ? `<sub>${p}</sub>` : `<i>${p}</i>`))
    .join('')
    .replace(/<(i|sub)><\/\1>/g, '');

export class FreeBodyDiagram {
  private svg: SVGSVGElement;
  private list: HTMLUListElement;
  private net: HTMLElement;
  private axes: HTMLElement | null;

  constructor(root: HTMLElement) {
    this.svg = root.querySelector<SVGSVGElement>('svg')!;
    this.list = root.querySelector<HTMLUListElement>('ul')!;
    this.net = root.querySelector<HTMLElement>('[data-net]')!;
    this.axes = root.querySelector<HTMLElement>('[data-axes]');
    this.svg.setAttribute('viewBox', `0 0 ${SIZE} ${SIZE}`);
  }

  draw(forces: FbdForce[], options: FbdOptions) {
    const svg = this.svg;
    svg.replaceChildren();
    const scale = R / Math.max(options.maxForce, 1e-6);

    // Dashed axes, turned to match the problem.
    const tilt = ((options.tilt ?? 0) * Math.PI) / 180;
    const axis = (angle: number) => {
      const dx = Math.cos(angle) * (R + 22);
      const dy = -Math.sin(angle) * (R + 22);
      add(svg, 'path', { d: `M${C - dx} ${C - dy} L${C + dx} ${C + dy}`, class: 'fbd-axis' });
    };
    axis(tilt);
    axis(tilt + Math.PI / 2);
    if (this.axes) this.axes.textContent = options.axes ? `Dashed lines: ${options.axes}.` : '';

    // Arrows from the dot, longest first so short ones stay on top.
    const shown = forces.filter((f) => Math.hypot(f.x, f.y) * scale > 1.5);
    const placed: { x: number; y: number }[] = [];
    for (const f of [...shown].sort((a, b) => Math.hypot(b.x, b.y) - Math.hypot(a.x, a.y))) {
      const length = Math.hypot(f.x, f.y) * scale;
      const ux = f.x / Math.hypot(f.x, f.y);
      const uy = -f.y / Math.hypot(f.x, f.y);
      const tx = C + ux * length;
      const ty = C + uy * length;
      add(svg, 'path', { d: arrow(C, C, tx, ty), class: `fbd-arrow ${f.kind}${f.internal ? ' internal' : ''}` });

      // Label just past the tip, nudged sideways if another label is already there.
      let lx = C + ux * (length + 16);
      let ly = C + uy * (length + 16) + 5;
      for (const p of placed) {
        if (Math.abs(p.x - lx) < 26 && Math.abs(p.y - ly) < 16) {
          lx += -uy * 22;
          ly += ux * 18;
        }
      }
      lx = Math.min(Math.max(lx, 14), SIZE - 14);
      ly = Math.min(Math.max(ly, 18), SIZE - 10);
      placed.push({ x: lx, y: ly });
      const text = add(svg, 'text', { x: lx, y: ly, class: `fbd-label ${f.kind}`, 'text-anchor': 'middle' });
      f.symbol.forEach((piece, i) => {
        const span = add(text, 'tspan', i % 2 ? { class: 'sub', 'baseline-shift': 'sub' } : { 'font-style': 'italic' });
        span.textContent = piece;
      });
    }
    add(svg, 'circle', { cx: C, cy: C, r: 5, class: 'fbd-dot' });

    // The key: each force's symbol, size, and name.
    this.list.replaceChildren(
      ...forces.map((f) => {
        const li = document.createElement('li');
        li.className = `${f.kind}${f.internal ? ' internal' : ''}`;
        li.innerHTML = `<span class="fbd-symbol">${symbolHtml(f.symbol)}</span> = <b>${fmt(Math.hypot(f.x, f.y), Math.hypot(f.x, f.y) >= 100 ? 0 : 1)} N</b> <span class="fbd-name">${f.name}${f.internal ? ', inside the system' : ''}</span>`;
        return li;
      }),
    );

    if (options.net) {
      const size = Math.hypot(options.net.x, options.net.y);
      this.net.innerHTML =
        size < 0.05
          ? 'Net force: <b>0 N</b>, so the forces balance'
          : `Net force: <b>${fmt(size, size >= 100 ? 0 : 1)} N</b> ${options.net.words}`;
    }
  }
}

function add(parent: Element, tag: string, attrs: Record<string, string | number>) {
  const el = document.createElementNS(NS, tag);
  for (const key in attrs) el.setAttribute(key, String(attrs[key]));
  parent.appendChild(el);
  return el;
}

function arrow(x1: number, y1: number, x2: number, y2: number) {
  const length = Math.hypot(x2 - x1, y2 - y1);
  const head = Math.min(10, length * 0.5);
  const ux = (x2 - x1) / length;
  const uy = (y2 - y1) / length;
  const side = (s: number) => [x2 - head * (ux * 0.87 - uy * 0.5 * s), y2 - head * (uy * 0.87 + ux * 0.5 * s)];
  const [ax, ay] = side(1);
  const [bx, by] = side(-1);
  const f = (n: number) => n.toFixed(1);
  return `M${f(x1)} ${f(y1)} L${f(x2)} ${f(y2)} M${f(ax)} ${f(ay)} L${f(x2)} ${f(y2)} L${f(bx)} ${f(by)}`;
}
