// "Puck on a string": uniform circular motion, and Newton's first law when the
// string is cut. The markup is in src/components/visuals/Circle.astro and the
// 3D scene is circle3d.ts.
//
// Moving at speed v around a circle of radius r, the puck accelerates toward the
// center at a = v²/r. On a frictionless table the only sideways force is the
// string's pull, so F_T = m v²/r. Cut the string and nothing pushes it sideways:
// it carries on in a straight line, along the tangent.

import { FreeBodyDiagram } from './fbd';
import { CircleScene, TABLE_EDGE } from './circle3d';
import { Plot, fmt, label, linePath, makeClock, niceStep, onResize, readSlider, set, snap, svg, type Point } from './svg';

const G = 9.8;
const TRAIL_SECONDS = 2.2;

export function setUpCircle(root: HTMLElement) {
  const stageBox = root.querySelector<HTMLElement>('[data-stage]')!;
  const playButton = root.querySelector<HTMLButtonElement>('[data-play]')!;
  const cutButton = root.querySelector<HTMLButtonElement>('[data-cut]')!;
  const resetButton = root.querySelector<HTMLButtonElement>('[data-reset]')!;
  const status = root.querySelector<HTMLElement>('[data-status]')!;
  const out = (name: string) => root.querySelector<HTMLElement>(`[data-out="${name}"]`)!;
  const fbd = new FreeBodyDiagram(root.querySelector<HTMLElement>('[data-fbd]')!);
  const graphSvg = root.querySelector<SVGSVGElement>('[data-graph]')!;
  const toggle = (name: string) => root.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  const toggles = { velocity: toggle('show-velocity'), accel: toggle('show-accel'), trail: toggle('show-trail') };
  const sliders = { r: readSlider(root, 'radius'), v: readSlider(root, 'speed'), m: readSlider(root, 'mass') };

  let theta = Math.PI / 2;
  let cut = false;
  let atEdge = false;
  /** After the cut: where the puck is and how it moves. */
  let free = { x: 0, z: 0, vx: 0, vz: 0 };
  let trail: { x: number; z: number; t: number }[] = [];
  let time = 0;
  let wasSpinning = false;

  const r = () => sliders.r.value;
  const v = () => sliders.v.value;
  const tension = () => (sliders.m.value * v() * v()) / r();

  const position = () => (cut ? { x: free.x, z: free.z } : { x: r() * Math.cos(theta), z: -r() * Math.sin(theta) });
  const velocity = () => (cut ? { vx: free.vx, vz: free.vz } : { vx: -v() * Math.sin(theta), vz: -v() * Math.cos(theta) });

  const scene = new CircleScene(stageBox, {
    grab: () => {
      wasSpinning = clock.running;
      clock.stop();
      root.classList.add('is-dragging');
    },
    puck: (x, z) => {
      if (cut) return;
      sliders.r.value = snap(Math.hypot(x, z), sliders.r.input);
      theta = Math.atan2(-z, x);
      trail = [];
      draw();
    },
    speed: (speed) => {
      if (cut) return;
      sliders.v.value = snap(speed, sliders.v.input);
      draw();
    },
    release: () => {
      root.classList.remove('is-dragging');
      if (wasSpinning) start();
    },
  });

  function step(dt: number) {
    time += dt;
    if (!cut) {
      theta += (v() / r()) * dt;
      if (theta > Math.PI * 2) theta -= Math.PI * 2;
    } else if (!atEdge) {
      free.x += free.vx * dt;
      free.z += free.vz * dt;
      if (Math.hypot(free.x, free.z) >= TABLE_EDGE) {
        const k = TABLE_EDGE / Math.hypot(free.x, free.z);
        free.x *= k;
        free.z *= k;
        atEdge = true;
      }
    }
    const p = position();
    trail.push({ ...p, t: time });
    while (trail.length && trail[0].t < time - (cut ? 6 : TRAIL_SECONDS)) trail.shift();
    return !atEdge;
  }

  const clock = makeClock(
    (dt) => {
      const going = step(dt);
      draw();
      return going;
    },
    () => {
      playButton.textContent = '▶ Spin';
      playButton.setAttribute('aria-pressed', 'false');
    },
  );

  function start() {
    if (atEdge) return;
    playButton.textContent = '❚❚ Pause';
    playButton.setAttribute('aria-pressed', 'true');
    clock.start();
  }

  function draw() {
    const p = position();
    const vel = velocity();
    const T = cut ? 0 : tension();
    scene.update({
      ...p,
      ...vel,
      tension: T,
      cut,
      trail,
      accel: cut ? 0 : (v() * v()) / r(),
      show: { velocity: toggles.velocity.checked, accel: toggles.accel.checked, trail: toggles.trail.checked },
    });

    const weight = sliders.m.value * G;
    fbd.draw(
      [
        { kind: 'gravity', symbol: ['F', 'g'], name: 'gravity', x: 0, y: -weight },
        { kind: 'normal', symbol: ['F', 'N'], name: 'from the table', x: 0, y: weight },
        ...(cut ? [] : [{ kind: 'pull' as const, symbol: ['F', 'T'], name: 'string, toward the center', x: -T, y: 0 }]),
      ],
      { maxForce: Math.max(weight, T, 0.5), net: { x: -T, y: 0, words: 'toward the center of the circle' } },
    );

    out('period').textContent = cut ? '—' : `${fmt((2 * Math.PI * r()) / v(), 2)} s`;
    out('accel').textContent = `${fmt(cut ? 0 : (v() * v()) / r())} m/s²`;
    out('tension').textContent = `${fmt(T, 2)} N`;
    out('speed').textContent = `${fmt(v())} m/s`;
    cutButton.disabled = cut;
    // Once cut, the puck's path is set: radius and speed no longer apply.
    sliders.r.input.disabled = cut;
    sliders.v.input.disabled = cut;
    status.innerHTML = describe(T);
    drawGraph();
  }

  const FT = '<i>F</i><sub>T</sub>';
  function describe(T: number) {
    if (cut && atEdge) return 'It slid in a straight line to the edge of the table. Press Reset to tie it back on.';
    if (cut) {
      return `The string is cut, so nothing pushes the puck sideways anymore. It keeps going in a straight line at ${fmt(v())} m/s (Newton's first law): along the tangent, not straight outward.`;
    }
    return `The string pulls toward the center with ${FT} = <i>mv</i>²/<i>r</i> = ${fmt(T, 2)} N. That pull is always at right angles to the velocity, so it turns the puck without speeding it up or slowing it down.`;
  }

  // ---- The graph: tension against speed ---------------------------------------

  let graphWidth = 0;
  function drawGraph() {
    if (!graphWidth) return;
    const width = graphWidth;
    const narrow = width < 460;
    const height = narrow ? 220 : 240;
    graphSvg.replaceChildren();
    set(graphSvg, { viewBox: `0 0 ${width} ${height}`, height });
    const left = 46;
    const right = 16;
    const top = 30;
    const bottom = height - 44;
    const maxV = Number(sliders.v.input.max);
    const m = sliders.m.value;
    const fmax = (m * maxV * maxV) / r();
    const step = niceStep(fmax / 4);
    const hi = Math.ceil(fmax / step) * step;
    const plot = new Plot(left, top, width - left - right, bottom - top, 0, maxV, 0, hi);

    let lines = '';
    for (let s = 0; s <= maxV; s += 1) lines += `M${plot.px(s)} ${top} L${plot.px(s)} ${bottom} `;
    for (let f = 0; f <= hi + 1e-9; f += step) lines += `M${left} ${plot.py(f)} L${left + plot.w} ${plot.py(f)} `;
    svg('path', { d: lines }, svg('g', { class: 'grid' }, graphSvg));
    svg('rect', { x: left, y: top, width: plot.w, height: plot.h, class: 'frame' }, graphSvg);
    for (let f = 0; f <= hi + 1e-9; f += step) label(graphSvg, left - 7, plot.py(f) + 5, fmt(f, step < 1 ? 1 : 0), { class: 'tick-label', 'text-anchor': 'end' });
    for (let s = 0; s <= maxV; s += narrow ? 2 : 1) label(graphSvg, plot.px(s), bottom + 20, String(s), { class: 'tick-label', 'text-anchor': 'middle' });
    label(graphSvg, left + plot.w, bottom + 38, 'speed v (m/s)', { class: 'axis-label', 'text-anchor': 'end' });
    label(graphSvg, left, top - 10, `tension needed (N), at r = ${fmt(r())} m`, { class: 'panel-title' });

    const pts: Point[] = [];
    for (let i = 0; i <= 120; i++) {
      const s = (maxV * i) / 120;
      pts.push([plot.px(s), plot.py((m * s * s) / r())]);
    }
    svg('path', { d: linePath(pts), class: 'curve pull' }, graphSvg);
    // Twice the speed needs four times the pull.
    const s = v();
    if (2 * s <= maxV) {
      const x1 = plot.px(s);
      const y1 = plot.py(tension());
      const x2 = plot.px(2 * s);
      const y2 = plot.py(4 * tension());
      svg('path', { d: `M${x1} ${y1} L${x2} ${y1} L${x2} ${y2}`, class: 'double-guide' }, graphSvg);
      svg('circle', { cx: x2, cy: y2, r: 5, class: 'graph-dot ghost-dot' }, graphSvg);
      const nearEdge = x2 > left + plot.w - 130;
      label(graphSvg, x2 + (nearEdge ? -8 : 8), (y1 + y2) / 2 + 5, '2× speed → 4× pull', {
        class: 'slip-label guide-label',
        'text-anchor': nearEdge ? 'end' : 'start',
      });
    }
    svg('circle', { cx: plot.px(s), cy: plot.py(cut ? 0 : tension()), r: 6, class: 'graph-dot pull-dot' }, graphSvg);
  }
  onResize(graphSvg.parentElement!, (width) => {
    graphWidth = width;
    draw();
  });

  // ---- Controls ------------------------------------------------------------

  playButton.addEventListener('click', () => {
    if (clock.running) clock.stop();
    else start();
  });

  cutButton.addEventListener('click', () => {
    if (cut) return;
    const p = position();
    const vel = velocity();
    free = { ...p, ...vel };
    cut = true;
    start();
  });

  resetButton.addEventListener('click', () => {
    clock.stop();
    cut = false;
    atEdge = false;
    theta = Math.PI / 2;
    trail = [];
    draw();
  });

  for (const slider of Object.values(sliders)) {
    slider.input.addEventListener('input', () => {
      slider.show();
      if (slider === sliders.r) trail = [];
      draw();
    });
  }
  for (const box of Object.values(toggles)) box.addEventListener('change', draw);

  root.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((button) => {
    button.addEventListener('click', () => {
      scene.view(button.dataset.view === 'above' ? 'above' : 'side');
      root.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
    });
  });

  scene.frame(false);
  scene.stage.onResize(() => scene.frame(false));
  draw();
}

