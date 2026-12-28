// "Ferris wheel": circular motion in a vertical circle at constant speed, and
// why riders feel lighter at the top. The markup is in
// src/components/visuals/Wheel.astro and the 3D scene is wheel3d.ts.
//
// The rider's acceleration always points at the hub, with size v²/R. The seat
// has to supply whatever gravity doesn't: F_seat = m a − m g (as vectors).
//   bottom: F_N = m g + m v²/R   (heavier)
//   top:    F_N = m g − m v²/R   (lighter; zero when v² = g R)
// A bathroom scale under the rider reads F_N, the vertical part of the seat's push.

import { FreeBodyDiagram, type FbdForce } from './fbd';
import { WheelScene } from './wheel3d';
import { Plot, fmt, label, linePath, makeClock, niceStep, onResize, readSlider, set, svg, type Point } from './svg';

const G = 9.8;

export function setUpWheel(root: HTMLElement) {
  const stageBox = root.querySelector<HTMLElement>('[data-stage]')!;
  const playButton = root.querySelector<HTMLButtonElement>('[data-play]')!;
  const status = root.querySelector<HTMLElement>('[data-status]')!;
  const out = (name: string) => root.querySelector<HTMLElement>(`[data-out="${name}"]`)!;
  const fbd = new FreeBodyDiagram(root.querySelector<HTMLElement>('[data-fbd]')!);
  const graphSvg = root.querySelector<SVGSVGElement>('[data-graph]')!;
  const accelBox = root.querySelector<HTMLInputElement>('input[name="show-accel"]')!;
  const sliders = { R: readSlider(root, 'radius'), v: readSlider(root, 'speed'), m: readSlider(root, 'mass') };

  let angle = 0;
  let wasTurning = false;

  /** The rider's centripetal acceleration in units of g. */
  const A = () => (sliders.v.value * sliders.v.value) / (sliders.R.value * G);
  /** The seat's push in units of the rider's weight. */
  const seat = (a = angle) => ({ x: -A() * Math.sin(a), y: 1 + A() * Math.cos(a) });

  const scene = new WheelScene(stageBox, {
    grab: () => {
      wasTurning = clock.running;
      clock.stop();
    },
    angle: (a) => {
      angle = (a + Math.PI * 2) % (Math.PI * 2);
      draw();
    },
    release: () => {
      if (wasTurning) start();
    },
  });

  const clock = makeClock(
    (dt) => {
      angle = (angle + (sliders.v.value / sliders.R.value) * dt) % (Math.PI * 2);
      draw();
      return sliders.v.value > 0;
    },
    () => {
      playButton.textContent = '▶ Turn';
      playButton.setAttribute('aria-pressed', 'false');
    },
  );

  function start() {
    if (sliders.v.value <= 0) return;
    playButton.textContent = '❚❚ Pause';
    playButton.setAttribute('aria-pressed', 'true');
    clock.start();
  }

  function draw() {
    const s = seat();
    const weight = sliders.m.value * G;
    scene.update({ angle, seatX: s.x, seatY: s.y, accel: A(), showAccel: accelBox.checked });
    scene.setDial(`scale: ${fmt(Math.max(s.y, 0) * weight, 0)} N`);

    const a = A();
    const forces: FbdForce[] = [{ kind: 'gravity', symbol: ['F', 'g'], name: 'gravity', x: 0, y: -weight }];
    if (Math.abs(s.y) > 0.005) {
      forces.push({
        kind: s.y > 0 ? 'normal' : 'pull',
        symbol: s.y > 0 ? ['F', 'N'] : ['F', 'bar'],
        name: s.y > 0 ? 'seat pushing up: the scale reads this' : 'lap bar holding the rider down',
        x: 0,
        y: s.y * weight,
      });
    }
    if (Math.abs(s.x) > 0.005) {
      forces.push({ kind: 'friction', symbol: ['f', 's'], name: 'seat friction, toward the hub', x: s.x * weight, y: 0 });
    }
    const toHub = { x: -Math.sin(angle), y: Math.cos(angle) };
    fbd.draw(forces, {
      maxForce: Math.max(weight, Math.hypot(s.x, s.y) * weight),
      net: { x: toHub.x * a * weight, y: toHub.y * a * weight, words: 'toward the hub of the wheel' },
    });

    const reading = s.y * weight;
    out('accel').textContent = `${fmt(a * G)} m/s²`;
    out('reading').textContent = `${fmt(Math.max(reading, 0), 0)} N`;
    out('weight').textContent = `${fmt(weight, 0)} N`;
    out('feels').textContent = `${fmt(Math.max(s.y, 0), 2)}×`;
    out('period').textContent = sliders.v.value > 0 ? `${fmt((2 * Math.PI * sliders.R.value) / sliders.v.value, 1)} s` : '—';
    status.innerHTML = describe(s);
    drawGraph();
  }

  function where() {
    const deg = (angle * 180) / Math.PI;
    if (deg < 20 || deg > 340) return 'bottom';
    if (deg > 160 && deg < 200) return 'top';
    return deg < 180 ? 'rising' : 'falling';
  }

  const FN = '<i>F</i><sub>N</sub>';
  function describe(s: { x: number; y: number }) {
    const a = A();
    const place = where();
    if (sliders.v.value === 0) return "The wheel isn't turning: the scale reads the rider's true weight everywhere.";
    if (place === 'bottom') {
      return `At the bottom the acceleration points <b>up</b>, toward the hub. The seat must push up harder than gravity pulls down: ${FN} = <i>mg</i> + <i>mv</i>²/<i>R</i>. The rider feels ${fmt(s.y, 2)}× as heavy.`;
    }
    if (place === 'top') {
      if (s.y < 0) {
        return `Going over the top this fast, gravity alone isn't enough to turn the rider: the lap bar has to pull down. Without it, the rider would lift off the seat. (That happens once <i>v</i>² > <i>gR</i>.)`;
      }
      return `At the top the acceleration points <b>down</b>, toward the hub. Gravity does part of the turning, so the seat pushes up less: ${FN} = <i>mg</i> − <i>mv</i>²/<i>R</i>. The rider feels ${fmt(s.y, 2)}× as heavy.${a > 0.9 ? ' Speed up a little more and they float!' : ''}`;
    }
    return `On the way ${place === 'rising' ? 'up' : 'down'} the side, the acceleration points sideways toward the hub, so the seat has to push sideways too (friction from the seat). Its vertical push is ${fmt(s.y, 2)}× the rider's weight.`;
  }

  // ---- The graph: what the scale reads around the wheel -----------------------

  let graphWidth = 0;
  function drawGraph() {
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
    const weight = sliders.m.value * G;
    const a = A();
    const hi0 = weight * (1 + a);
    const lo0 = weight * (1 - a);
    const step = niceStep((Math.max(hi0, weight) - Math.min(lo0, 0)) / 4);
    const hi = Math.ceil((hi0 * 1.05) / step) * step;
    const lo = Math.min(0, Math.floor(lo0 / step) * step);
    const plot = new Plot(left, top, width - left - right, bottom - top, 0, 360, lo, hi);

    let lines = '';
    for (let d = 0; d <= 360; d += 45) lines += `M${plot.px(d)} ${top} L${plot.px(d)} ${bottom} `;
    for (let f = lo; f <= hi + 1e-9; f += step) lines += `M${left} ${plot.py(f)} L${left + plot.w} ${plot.py(f)} `;
    svg('path', { d: lines }, svg('g', { class: 'grid' }, graphSvg));
    svg('rect', { x: left, y: top, width: plot.w, height: plot.h, class: 'frame' }, graphSvg);
    if (lo < 0) svg('path', { d: `M${left} ${plot.py(0)} L${left + plot.w} ${plot.py(0)}`, class: 'zero' }, graphSvg);
    for (let f = lo; f <= hi + 1e-9; f += step) label(graphSvg, left - 7, plot.py(f) + 5, fmt(f, 0), { class: 'tick-label', 'text-anchor': 'end' });
    const names: [number, string][] = narrow
      ? [[0, 'bottom'], [180, 'top'], [360, 'bottom']]
      : [[0, 'bottom'], [90, 'side'], [180, 'top'], [270, 'side'], [360, 'bottom']];
    for (const [d, name] of names) {
      label(graphSvg, plot.px(d), bottom + 20, name, { class: 'tick-label', 'text-anchor': d === 0 ? 'start' : d === 360 ? 'end' : 'middle' });
    }
    label(graphSvg, left + plot.w, bottom + 38, 'position around the wheel', { class: 'axis-label', 'text-anchor': 'end' });
    label(graphSvg, left, top - 10, 'what the scale reads (N)', { class: 'panel-title' });

    svg('path', { d: `M${left} ${plot.py(weight)} L${left + plot.w} ${plot.py(weight)}`, class: 'curve gravity weight-line' }, graphSvg);
    const pts: Point[] = [];
    for (let i = 0; i <= 180; i++) {
      const d = i * 2;
      pts.push([plot.px(d), plot.py(seat((d * Math.PI) / 180).y * weight)]);
    }
    svg('path', { d: linePath(pts), class: 'curve normal-curve' }, graphSvg);
    const d = (angle * 180) / Math.PI;
    const x = plot.px(d);
    svg('path', { d: `M${x} ${top} L${x} ${bottom}`, class: 'cursor' }, graphSvg);
    svg('circle', { cx: x, cy: plot.py(seat().y * weight), r: 6, class: 'graph-dot normal-dot' }, graphSvg);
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
  for (const slider of Object.values(sliders)) {
    slider.input.addEventListener('input', () => {
      slider.show();
      draw();
    });
  }
  accelBox.addEventListener('change', draw);

  root.querySelectorAll<HTMLButtonElement>('[data-place]').forEach((button) => {
    button.addEventListener('click', () => {
      clock.stop();
      angle = (Number(button.dataset.place) * Math.PI) / 180;
      draw();
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((button) => {
    button.addEventListener('click', () => {
      scene.view(button.dataset.view === 'front' ? 'front' : '3d');
      root.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
    });
  });

  scene.frame(false);
  scene.stage.onResize(() => scene.frame(false));
  draw();
}
