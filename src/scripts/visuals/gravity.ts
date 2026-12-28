// "Gravity between two bodies": Newton's law of gravitation, F = G M m / r²,
// and Newton's third law. The markup is in src/components/visuals/Gravity.astro
// and the 3D scene is gravity3d.ts.
//
// Units: planet A's mass in 10²⁴ kg, moon B's in 10²² kg, distance in 10⁸ m.
// So F = 6.67×10⁻¹¹ × (M×10²⁴)(m×10²²)/(r×10⁸)² = 6.67×10¹⁹ × M m / r² newtons.

import { FreeBodyDiagram } from './fbd';
import { GravityScene } from './gravity3d';
import { Plot, fmt, label, linePath, onResize, readSlider, set, snap, svg, type Point } from './svg';

const K = 6.67e19;
const START = { M: 6, m: 7, r: 4 };
const force = (M: number, m: number, r: number) => (K * M * m) / (r * r);
const F0 = force(START.M, START.m, START.r);

/** 1.98 × 10²⁰, with real superscripts. */
function sci(x: number, digits = 2) {
  if (x === 0) return '0';
  const power = Math.floor(Math.log10(Math.abs(x)));
  const mantissa = x / Math.pow(10, power);
  const sup = String(power)
    .split('')
    .map((c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(c)] ?? (c === '-' ? '⁻' : c))
    .join('');
  return `${mantissa.toFixed(digits)} × 10${sup}`;
}

export function setUpGravity(root: HTMLElement) {
  const stageBox = root.querySelector<HTMLElement>('[data-stage]')!;
  const status = root.querySelector<HTMLElement>('[data-status]')!;
  const law = root.querySelector<HTMLElement>('[data-law]')!;
  const out = (name: string) => root.querySelector<HTMLElement>(`[data-out="${name}"]`)!;
  const fbdA = new FreeBodyDiagram(root.querySelector<HTMLElement>('[data-fbd="A"]')!);
  const fbdB = new FreeBodyDiagram(root.querySelector<HTMLElement>('[data-fbd="B"]')!);
  const graphSvg = root.querySelector<SVGSVGElement>('[data-graph]')!;
  const fieldBox = root.querySelector<HTMLInputElement>('input[name="show-field"]')!;
  const sliders = { M: readSlider(root, 'massA'), m: readSlider(root, 'massB'), r: readSlider(root, 'distance') };
  const R_MIN = Number(sliders.r.input.min);
  const R_MAX = Number(sliders.r.input.max);

  // Where the two centers are, along the line joining them.
  let xA = -START.r / 2;
  let xB = START.r / 2;

  const scene = new GravityScene(stageBox, {
    grab: () => {},
    move: (which, x) => {
      // Move only the one you're holding, keeping the distance within the slider's range.
      if (which === 'A') xA = Math.min(Math.max(x, xB - R_MAX), xB - R_MIN);
      else xB = Math.max(Math.min(x, xA + R_MAX), xA + R_MIN);
      const r = snap(xB - xA, sliders.r.input);
      if (which === 'A') xA = xB - r;
      else xB = xA + r;
      sliders.r.value = r;
      draw();
    },
    release: () => recenter(),
  });

  /** Slides both bodies so the pair is centered again, once you let go. */
  function recenter() {
    const r = sliders.r.value;
    const mid = (xA + xB) / 2;
    if (Math.abs(mid) < 1e-6) {
      scene.frame(true);
      return;
    }
    const steps = 18;
    let i = 0;
    const tick = () => {
      i += 1;
      const m = mid * (1 - i / steps);
      xA = m - r / 2;
      xB = m + r / 2;
      draw();
      if (i < steps) requestAnimationFrame(tick);
      else scene.frame(true);
    };
    requestAnimationFrame(tick);
  }

  function draw() {
    const M = sliders.M.value;
    const m = sliders.m.value;
    const r = sliders.r.value;
    const F = force(M, m, r);
    scene.update({ xA, xB, massA: M, massB: m, share: F / F0, showField: fieldBox.checked });
    scene.setDistance(`<i>r</i> = ${fmt(r)} × 10⁸ m`);

    fbdA.draw([{ kind: 'gravity', symbol: ['F', 'B on A'], name: 'pull of moon B', x: F, y: 0 }], {
      maxForce: F,
      net: { x: F, y: 0, words: 'toward moon B' },
    });
    fbdB.draw([{ kind: 'gravity', symbol: ['F', 'A on B'], name: 'pull of planet A', x: -F, y: 0 }], {
      maxForce: F,
      net: { x: -F, y: 0, words: 'toward planet A' },
    });
    // The free-body diagrams use plain numbers; write the force in powers of ten instead.
    for (const li of root.querySelectorAll<HTMLElement>('.fbd-list b')) li.textContent = `${sci(F)} N`;
    for (const net of root.querySelectorAll<HTMLElement>('[data-net] b')) net.textContent = `${sci(F)} N`;

    out('force').textContent = `${sci(F)} N`;
    out('ratio').textContent = `${fmt(F / F0, 2)}×`;
    out('accelA').textContent = `${sci(F / (M * 1e24))} m/s²`;
    out('accelB').textContent = `${sci(F / (m * 1e22))} m/s²`;
    law.innerHTML = `<i>F</i> = <i>G</i><i>M</i><i>m</i>/<i>r</i>² = (6.67 × 10⁻¹¹)(${fmt(M)} × 10²⁴)(${fmt(m, 0)} × 10²²) / (${fmt(r)} × 10⁸)² = <b>${sci(F)} N</b>`;
    const ratio = (M * 1e24) / (m * 1e22);
    status.innerHTML = `Planet A pulls moon B with ${sci(F)} N, and moon B pulls planet A back with exactly the same force: a Newton's third-law pair. Planet A has ${fmt(ratio, 0)} times the mass, so the same force gives it ${fmt(ratio, 0)} times less acceleration.`;
    drawGraph(F);
  }

  // ---- The graph: force against distance ----------------------------------------

  let graphWidth = 0;
  function drawGraph(F: number) {
    if (!graphWidth) return;
    const width = graphWidth;
    const narrow = width < 460;
    const height = narrow ? 220 : 240;
    graphSvg.replaceChildren();
    set(graphSvg, { viewBox: `0 0 ${width} ${height}`, height });
    const left = 50;
    const right = 16;
    const top = 30;
    const bottom = height - 44;
    const M = sliders.M.value;
    const m = sliders.m.value;
    // Force as a multiple of the starting setup's force, so the numbers stay readable.
    const fAt = (r: number) => force(M, m, r) / F0;
    const hi = Math.max(4, Math.ceil(fAt(R_MIN * 1.25)));
    const plot = new Plot(left, top, width - left - right, bottom - top, 0, R_MAX, 0, hi);
    const step = hi > 10 ? Math.ceil(hi / 5) : 1;

    let lines = '';
    for (let r = 0; r <= R_MAX; r += 1) lines += `M${plot.px(r)} ${top} L${plot.px(r)} ${bottom} `;
    for (let f = 0; f <= hi; f += step) lines += `M${left} ${plot.py(f)} L${left + plot.w} ${plot.py(f)} `;
    svg('path', { d: lines }, svg('g', { class: 'grid' }, graphSvg));
    svg('rect', { x: left, y: top, width: plot.w, height: plot.h, class: 'frame' }, graphSvg);
    for (let f = 0; f <= hi; f += step) label(graphSvg, left - 7, plot.py(f) + 5, `${f}×`, { class: 'tick-label', 'text-anchor': 'end' });
    for (let r = 0; r <= R_MAX; r += narrow ? 2 : 1) label(graphSvg, plot.px(r), bottom + 20, String(r), { class: 'tick-label', 'text-anchor': 'middle' });
    label(graphSvg, left + plot.w, bottom + 38, 'distance r (× 10⁸ m)', { class: 'axis-label', 'text-anchor': 'end' });
    label(graphSvg, left, top - 10, 'pull, compared with the starting setup', { class: 'panel-title' });

    const clipId = `gravity-clip-${Math.random().toString(36).slice(2, 8)}`;
    const clip = svg('clipPath', { id: clipId }, svg('defs', {}, graphSvg));
    svg('rect', { x: left, y: top, width: plot.w, height: plot.h }, clip);
    const pts: Point[] = [];
    for (let i = 0; i <= 200; i++) {
      const r = R_MIN * 0.8 + ((R_MAX - R_MIN * 0.8) * i) / 200;
      pts.push([plot.px(r), plot.py(fAt(r))]);
    }
    svg('path', { d: linePath(pts), class: 'curve gravity', 'clip-path': `url(#${clipId})` }, graphSvg);

    // Twice as far, a quarter of the pull.
    const r = sliders.r.value;
    const f = F / F0;
    if (2 * r <= R_MAX) {
      const x1 = plot.px(r);
      const y1 = plot.py(f);
      const x2 = plot.px(2 * r);
      const y2 = plot.py(f / 4);
      svg('path', { d: `M${x1} ${y1} L${x1} ${y2} L${x2} ${y2}`, class: 'double-guide' }, graphSvg);
      svg('circle', { cx: x2, cy: y2, r: 5, class: 'graph-dot ghost-dot gravity-ghost' }, graphSvg);
      const nearEdge = x2 > left + plot.w - 150;
      label(graphSvg, x2 + (nearEdge ? -8 : 8), y2 - 10, '2× as far → ¼ the pull', { class: 'slip-label guide-label', 'text-anchor': nearEdge ? 'end' : 'start' });
    }
    svg('circle', { cx: plot.px(r), cy: plot.py(f), r: 6, class: 'graph-dot weight-dot' }, graphSvg);
  }
  onResize(graphSvg.parentElement!, (width) => {
    graphWidth = width;
    draw();
  });

  // ---- Controls ------------------------------------------------------------

  for (const [name, slider] of Object.entries(sliders)) {
    slider.input.addEventListener('input', () => {
      slider.show();
      if (name === 'r') {
        const mid = (xA + xB) / 2;
        xA = mid - slider.value / 2;
        xB = mid + slider.value / 2;
      }
      draw();
    });
  }
  fieldBox.addEventListener('change', draw);
  sliders.r.input.addEventListener('change', () => scene.frame(true));

  root.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((button) => {
    button.addEventListener('click', () => {
      const [M, m, r] = button.dataset.preset!.split(',').map(Number);
      sliders.M.value = M;
      sliders.m.value = m;
      sliders.r.value = r;
      xA = -r / 2;
      xB = r / 2;
      draw();
      scene.frame(true);
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((button) => {
    button.addEventListener('click', () => {
      scene.view(button.dataset.view === 'above' ? 'above' : '3d');
      root.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
    });
  });

  draw();
  scene.frame(false);
  scene.stage.onResize(() => scene.frame(false));
}
