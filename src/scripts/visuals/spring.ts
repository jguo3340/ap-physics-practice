// "Spring scale": Hooke's law, F_s = k Δx, and springs in a row or side by side.
// The markup is in src/components/visuals/Spring.astro and the 3D scene is
// spring3d.ts.
//
// The hanger bounces until a little damping settles it where the spring's pull
// matches its weight: k Δx = m g. Two identical springs in a row act like one
// spring with k/2 (each feels the whole load); side by side, like 2k (they share it).

import { FreeBodyDiagram, type FbdForce } from './fbd';
import { SpringScene, maxStretch, type Layout } from './spring3d';
import { Plot, fmt, label, makeClock, onResize, readSlider, set, svg } from './svg';

const G = 9.8;
const HANGER = 0.1;
/** Your hand can pull or push this hard, at most. */
const MAX_HAND = 6;

export function setUpSpring(root: HTMLElement) {
  const stageBox = root.querySelector<HTMLElement>('[data-stage]')!;
  const recordButton = root.querySelector<HTMLButtonElement>('[data-record]')!;
  const clearButton = root.querySelector<HTMLButtonElement>('[data-clear]')!;
  const status = root.querySelector<HTMLElement>('[data-status]')!;
  const fitText = root.querySelector<HTMLElement>('[data-fit]')!;
  const reveal = root.querySelector<HTMLElement>('[data-reveal]')!;
  const out = (name: string) => root.querySelector<HTMLElement>(`[data-out="${name}"]`)!;
  const fbd = new FreeBodyDiagram(root.querySelector<HTMLElement>('[data-fbd]')!);
  const graphSvg = root.querySelector<SVGSVGElement>('[data-graph]')!;
  const mysteryBox = root.querySelector<HTMLInputElement>('input[name="mystery"]')!;
  const kSlider = readSlider(root, 'k');
  const kOutput = root.querySelector<HTMLOutputElement>(`output[for="${kSlider.input.id}"]`)!;
  const layout = (): Layout => (root.querySelector<HTMLInputElement>('input[name="layout"]:checked')?.value as Layout) ?? 'one';

  let y = 0; // stretch, meters, + down
  let v = 0;
  let held = false;
  let mysteryK = 0;
  /** Measured points: stretch (m) and the weight hanging (N). */
  let points: { x: number; f: number }[] = [];

  const k = () => (mysteryBox.checked ? mysteryK : kSlider.value);
  const kEff = () => (layout() === 'series' ? k() / 2 : layout() === 'parallel' ? 2 * k() : k());
  const mass = () => HANGER + scene.weights.massOn('hanger');
  const equilibrium = () => (mass() * G) / kEff();
  const settled = () => !held && v === 0 && Math.abs(y - equilibrium()) < 1e-6;

  const scene: SpringScene = new SpringScene(stageBox, {
    grab: () => {
      held = true;
      v = 0;
      clock.stop();
      draw();
    },
    stretch: (meters) => {
      // Your hand can only pull or push so hard.
      const e = equilibrium();
      const reach = MAX_HAND / kEff();
      y = Math.min(Math.max(meters, Math.max(e - reach, -0.05), 0), Math.min(e + reach, maxStretch(layout())));
      draw();
    },
    release: () => {
      held = false;
      go();
    },
    weights: () => go(),
  });
  scene.weights.put(2, 'hanger');

  function go() {
    draw();
    if (!held) clock.start();
  }

  function step(dt: number) {
    const m = mass();
    const kk = kEff();
    // A little damping, so it settles in a few seconds.
    const b = 2 * 0.13 * Math.sqrt(kk * m);
    const steps = Math.max(1, Math.ceil(dt / 0.002));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      const a = (m * G - kk * y - b * v) / m;
      v += a * h;
      y += v * h;
      if (y > maxStretch(layout())) {
        y = maxStretch(layout());
        v = 0;
      }
    }
    if (Math.abs(v) < 0.01 && Math.abs(y - equilibrium()) < 0.0015) {
      y = equilibrium();
      v = 0;
      return false;
    }
    return true;
  }

  const clock = makeClock(
    (dt) => {
      const going = step(dt);
      draw();
      return going;
    },
    () => draw(),
  );

  function draw() {
    const m = mass();
    const weight = m * G;
    const springForce = kEff() * y;
    const hand = held ? springForce - weight : 0;
    scene.update({ layout: layout(), stretch: y, mass: m, springForce, weight, hand, held });

    const forces: FbdForce[] = [
      { kind: 'gravity', symbol: ['F', 'g'], name: 'gravity (weight)', x: 0, y: -weight },
      { kind: 'pull', symbol: ['F', 's'], name: layout() === 'one' ? 'spring' : 'springs', x: 0, y: springForce },
    ];
    if (held && Math.abs(hand) > 0.05) forces.push({ kind: 'applied', symbol: ['F', 'hand'], name: 'your hand', x: 0, y: -hand });
    const net = held ? 0 : weight - springForce;
    fbd.draw(forces, {
      maxForce: Math.max(weight, Math.abs(springForce), 1),
      net: { x: 0, y: -net, words: net > 0 ? 'down' : 'up' },
    });

    out('mass').textContent = `${fmt(m, 2)} kg`;
    out('stretch').textContent = `${fmt(y * 100)} cm`;
    out('spring').textContent = `${fmt(springForce, 2)} N`;
    out('weight').textContent = `${fmt(weight, 2)} N`;
    status.innerHTML = describe(weight, springForce);
    recordButton.disabled = !settled();
    drawGraph(weight, springForce);
  }

  const FS = '<i>F</i><sub>s</sub>';
  function describe(weight: number, springForce: number) {
    const springs = layout() === 'one' ? 'the spring' : 'the springs';
    if (held) {
      return `You're holding it ${y > equilibrium() ? 'below' : 'above'} where it would rest. ${FS} = <i>k</i>Δ<i>x</i> = ${fmt(springForce, 2)} N, so your hand makes up the difference from the weight, ${fmt(weight, 2)} N. Let go!`;
    }
    if (settled()) {
      return `At rest: ${springs} ${layout() === 'one' ? 'pulls' : 'pull'} up exactly as hard as gravity pulls down, <i>k</i>Δ<i>x</i> = <i>mg</i> = ${fmt(weight, 2)} N. Press <b>Record point</b> to add it to the graph.`;
    }
    const net = weight - springForce;
    return `Bouncing: ${FS} = ${fmt(springForce, 2)} N and the weight is ${fmt(weight, 2)} N, so the net force is ${fmt(Math.abs(net), 2)} N ${net > 0 ? 'down' : 'up'}. It always points back toward the resting place.`;
  }

  // ---- The graph: force against stretch ---------------------------------------

  let graphWidth = 0;
  function drawGraph(weight: number, springForce: number) {
    if (!graphWidth) return;
    const width = graphWidth;
    const narrow = width < 460;
    const height = narrow ? 230 : 250;
    graphSvg.replaceChildren();
    set(graphSvg, { viewBox: `0 0 ${width} ${height}`, height });
    const left = 46;
    const right = 16;
    const top = 30;
    const bottom = height - 44;
    const maxX = layout() === 'series' ? 1.2 : 0.6;
    const maxF = 12;
    const xStep = (maxX > 0.8 ? 0.2 : 0.1) * (narrow ? 2 : 1);
    const plot = new Plot(left, top, width - left - right, bottom - top, 0, maxX, 0, maxF);

    let lines = '';
    for (let x = 0; x <= maxX + 1e-9; x += maxX / 6) lines += `M${plot.px(x)} ${top} L${plot.px(x)} ${bottom} `;
    for (let f = 0; f <= maxF; f += 2) lines += `M${left} ${plot.py(f)} L${left + plot.w} ${plot.py(f)} `;
    svg('path', { d: lines }, svg('g', { class: 'grid' }, graphSvg));
    svg('rect', { x: left, y: top, width: plot.w, height: plot.h, class: 'frame' }, graphSvg);
    for (let f = 0; f <= maxF; f += narrow ? 4 : 2) label(graphSvg, left - 7, plot.py(f) + 5, String(f), { class: 'tick-label', 'text-anchor': 'end' });
    for (let x = 0; x <= maxX + 1e-9; x += xStep) {
      label(graphSvg, plot.px(x), bottom + 20, String(Math.round(x * 100)), { class: 'tick-label', 'text-anchor': 'middle' });
    }
    label(graphSvg, left + plot.w, bottom + 38, 'stretch Δx (cm)', { class: 'axis-label', 'text-anchor': 'end' });
    label(graphSvg, left, top - 10, 'force (N)', { class: 'panel-title' });

    const clipId = `spring-clip-${Math.random().toString(36).slice(2, 8)}`;
    const clip = svg('clipPath', { id: clipId }, svg('defs', {}, graphSvg));
    svg('rect', { x: left, y: top, width: plot.w, height: plot.h }, clip);
    const inside = svg('g', { 'clip-path': `url(#${clipId})` }, graphSvg);

    // The weight, as a level line: where the spring's line crosses it is where the hanger rests.
    svg('path', { d: `M${left} ${plot.py(weight)} L${left + plot.w} ${plot.py(weight)}`, class: 'curve gravity weight-line' }, inside);
    // Hooke's law, unless the spring is a mystery.
    if (!mysteryBox.checked) {
      svg('path', { d: `M${plot.px(0)} ${plot.py(0)} L${plot.px(maxX)} ${plot.py(kEff() * maxX)}`, class: 'curve pull' }, inside);
    }
    // The best line through the measured points (and the origin): its slope is k.
    if (points.length >= 2) {
      const slope = points.reduce((s, p) => s + p.x * p.f, 0) / points.reduce((s, p) => s + p.x * p.x, 0);
      svg('path', { d: `M${plot.px(0)} ${plot.py(0)} L${plot.px(maxX)} ${plot.py(slope * maxX)}`, class: 'fit-line' }, inside);
      fitText.innerHTML = `Slope of the best line through your points: <b>${fmt(slope, 1)} N/m</b>. That's the spring constant${layout() === 'one' ? '' : ' of the pair'}.`;
    } else {
      fitText.textContent = points.length ? 'Record one more point to draw a line through them.' : 'Hang different weights, wait for each to settle, and record a point.';
    }
    for (const p of points) svg('circle', { cx: plot.px(p.x), cy: plot.py(p.f), r: 5.5, class: 'graph-dot weight-dot' }, graphSvg);
    // Right now: the spring's pull at the current stretch.
    if (y <= maxX) svg('circle', { cx: plot.px(Math.max(y, 0)), cy: plot.py(Math.max(springForce, 0)), r: 6, class: 'graph-dot pull-dot' }, graphSvg);
  }
  onResize(graphSvg.parentElement!, (width) => {
    graphWidth = width;
    draw();
  });

  // ---- Controls ------------------------------------------------------------

  recordButton.addEventListener('click', () => {
    if (!settled()) return;
    const f = mass() * G;
    if (!points.some((p) => Math.abs(p.f - f) < 1e-6)) points = [...points, { x: y, f }];
    draw();
  });
  clearButton.addEventListener('click', () => {
    points = [];
    draw();
  });

  /** A different spring: old points don't belong to it. */
  const newSpring = () => {
    points = [];
    go();
  };
  kSlider.input.addEventListener('input', () => {
    kSlider.show();
    newSpring();
  });
  root.querySelectorAll<HTMLInputElement>('input[name="layout"]').forEach((input) => input.addEventListener('change', () => {
    y = Math.min(y, maxStretch(layout()));
    newSpring();
  }));
  mysteryBox.addEventListener('change', () => {
    if (mysteryBox.checked) {
      mysteryK = 25 + 5 * Math.floor(Math.random() * 11);
      kSlider.input.disabled = true;
      kOutput.textContent = '? N/m';
      reveal.textContent = 'A mystery spring is on the stand. Find its k from the graph, then untick the box to check.';
    } else {
      kSlider.input.disabled = false;
      kSlider.show();
      reveal.innerHTML = `The mystery spring's <i>k</i> was <b>${mysteryK} N/m</b>. How close did you get?`;
    }
    newSpring();
  });

  scene.frame(false);
  scene.stage.onResize(() => scene.frame(false));
  y = equilibrium();
  go();
}
