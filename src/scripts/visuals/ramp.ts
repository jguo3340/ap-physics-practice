// "Block on a ramp": static and kinetic friction, free-body diagrams, and
// Newton's second law along a slope. The markup is in
// src/components/visuals/Ramp.astro and the 3D scene is ramp3d.ts.
//
// Directions: "along" means along the ramp, positive up the ramp.
//   Perpendicular to the ramp nothing accelerates, so F_N = mg cos θ.
//   Along the ramp, without friction:  F_T − mg sin θ
//   At rest, static friction cancels that, if it can: |f_s| ≤ μs F_N.
//   Otherwise the block slides, and kinetic friction, μk F_N, points against the sliding.

import { FreeBodyDiagram, type FbdForce } from './fbd';
import { RampScene, travel, type RampState } from './ramp3d';
import { Plot, fmt, label, linePath, makeClock, niceStep, onResize, readSlider, set, snap, svg, type Point } from './svg';

const G = 9.8;
const rad = (degrees: number) => (degrees * Math.PI) / 180;

type Phase = 'rest' | 'slide' | 'held' | 'end';

interface Params {
  angle: number;
  mass: number;
  mus: number;
  muk: number;
  pull: number;
}

/** Everything about the forces at one moment. */
interface Forces {
  weight: number;
  normal: number;
  /** Along the ramp, before friction: F_T − mg sin θ. */
  drive: number;
  /** Friction needed to keep the block still (along the ramp, + up). */
  needed: number;
  maxStatic: number;
  kinetic: number;
  friction: number;
  kind: 'static' | 'kinetic';
  net: number;
  accel: number;
}

function forcesAt(p: Params, phase: Phase, v: number): Forces {
  const weight = p.mass * G;
  const normal = weight * Math.cos(rad(p.angle));
  const drive = p.pull - weight * Math.sin(rad(p.angle));
  const maxStatic = p.mus * normal;
  const kinetic = p.muk * normal;
  let friction: number;
  let kind: Forces['kind'];
  if ((phase === 'slide' || phase === 'end') && v !== 0) {
    friction = -Math.sign(v) * kinetic;
    kind = 'kinetic';
  } else if (Math.abs(drive) <= maxStatic + 1e-9) {
    friction = -drive;
    kind = 'static';
  } else {
    friction = -Math.sign(drive) * kinetic;
    kind = 'kinetic';
  }
  const net = drive + friction;
  return { weight, normal, drive, needed: -drive, maxStatic, kinetic, friction, kind, net, accel: net / p.mass };
}

export function setUpRamp(root: HTMLElement) {
  const stageBox = root.querySelector<HTMLElement>('[data-stage]')!;
  const resetButton = root.querySelector<HTMLButtonElement>('[data-reset]')!;
  const speedButton = root.querySelector<HTMLButtonElement>('[data-speed]')!;
  const status = root.querySelector<HTMLElement>('[data-status]')!;
  const out = (name: string) => root.querySelector<HTMLElement>(`[data-out="${name}"]`)!;
  const meter = {
    fill: root.querySelector<HTMLElement>('[data-meter-fill]')!,
    max: root.querySelector<HTMLElement>('[data-meter-max]')!,
    kin: root.querySelector<HTMLElement>('[data-meter-kin]')!,
    need: out('need'),
    limit: out('limit'),
    kinetic: out('kinetic'),
    box: root.querySelector<HTMLElement>('[data-meter]')!,
  };
  const graphSvg = root.querySelector<SVGSVGElement>('[data-graph]')!;
  const fbd = new FreeBodyDiagram(root.querySelector<HTMLElement>('[data-fbd]')!);
  const fbdNote = root.querySelector<HTMLElement>('[data-fbd-of]')!;
  const partsBox = root.querySelector<HTMLInputElement>('input[name="show-parts"]')!;

  const sliders = {
    angle: readSlider(root, 'angle'),
    pull: readSlider(root, 'pull'),
    mass: readSlider(root, 'mass'),
    mus: readSlider(root, 'mus'),
    muk: readSlider(root, 'muk'),
  };
  const params = (): Params => ({
    angle: sliders.angle.value,
    mass: sliders.mass.value,
    mus: sliders.mus.value,
    muk: sliders.muk.value,
    pull: sliders.pull.value,
  });

  let p = params();
  let s = 3.6;
  let v = 0;
  let phase: Phase = 'rest';
  /** Where the block was when it last started sliding, to put it back there. */
  let startedAt = s;
  /** Its velocity just before it reached the end of the ramp. */
  let endSpeed = 0;
  let speed = 1;

  const scene = new RampScene(stageBox, {
    grab: (what) => {
      root.classList.add('is-dragging');
      if (what === 'block') {
        phase = 'held';
        v = 0;
        clock.stop();
        draw();
      }
    },
    angle: (degrees) => setSlider('angle', degrees),
    pull: (newtons) => setSlider('pull', newtons),
    block: (to) => {
      const { min, max } = travel(p.mass);
      s = Math.min(Math.max(to, min), max);
      draw();
    },
    release: (what) => {
      root.classList.remove('is-dragging');
      if (what === 'block') {
        phase = 'rest';
        startedAt = s;
        go();
      }
      scene.frame(true);
    },
  });

  /** A drag set a slider: snap it to the slider's steps, and react only if the value changed. */
  function setSlider(name: keyof typeof sliders, value: number) {
    const slider = sliders[name];
    const snapped = snap(value, slider.input);
    if (snapped === slider.value) return;
    slider.value = snapped;
    changed();
  }

  /** Something about the setup changed. */
  function changed() {
    // Kinetic friction can't be more than static friction.
    if (sliders.muk.value > sliders.mus.value) sliders.muk.value = sliders.mus.value;
    p = params();
    const { min, max } = travel(p.mass);
    // After a slide to the end, any change puts the block back where it started, to try again.
    if (phase === 'end') putBack();
    s = Math.min(Math.max(s, min), max);
    go();
  }

  function putBack() {
    const { min, max } = travel(p.mass);
    s = Math.min(Math.max(startedAt, min), max);
    v = 0;
    phase = 'rest';
  }

  /** Lets physics take over: the clock runs until the block is still. */
  function go() {
    draw();
    if (phase === 'rest' || phase === 'slide') clock.start();
  }

  function step(dt: number) {
    const steps = Math.max(1, Math.ceil(dt / 0.004));
    const h = dt / steps;
    const { min, max } = travel(p.mass);
    for (let i = 0; i < steps; i++) {
      const f = forcesAt(p, phase, v);
      if (phase === 'rest') {
        if (Math.abs(f.drive) <= f.maxStatic + 1e-9) return false;
        // Static friction can't hold it: it starts to slide.
        phase = 'slide';
        startedAt = s;
      }
      if (phase !== 'slide') return false;
      const dir = v !== 0 ? Math.sign(v) : Math.sign(f.drive);
      const a = (f.drive - dir * f.kinetic) / p.mass;
      let next = v + a * h;
      if (v !== 0 && Math.sign(next) !== Math.sign(v)) {
        // It came to a stop during this step. Can static friction hold it now?
        next = 0;
        if (Math.abs(f.drive) <= f.maxStatic + 1e-9) {
          s += (v / 2) * h;
          v = 0;
          phase = 'rest';
          return false;
        }
      }
      s += ((v + next) / 2) * h;
      v = next;
      if (s <= min || s >= max) {
        s = Math.min(Math.max(s, min), max);
        endSpeed = v;
        phase = 'end';
        return false;
      }
    }
    return true;
  }

  const clock = makeClock(
    (dt) => {
      const going = step(dt * speed);
      draw();
      return going;
    },
    () => draw(),
  );

  // ---- Drawing -------------------------------------------------------------

  function draw() {
    const velocity = phase === 'end' ? endSpeed : v;
    const f = forcesAt(p, phase, velocity);
    const state: RampState = {
      angle: p.angle,
      mass: p.mass,
      s,
      weight: f.weight,
      normal: f.normal,
      friction: f.friction,
      pull: p.pull,
      frictionKind: f.kind,
      showParts: partsBox.checked,
    };
    scene.update(state);
    drawFbd(f);
    drawMeter(f);
    drawGraph(f);

    out('normal').textContent = `${fmt(f.normal)} N`;
    out('friction').innerHTML = `${fmt(Math.abs(f.friction))} N <small>${f.kind}</small>`;
    out('accel').textContent = `${fmt(Math.abs(moving() ? f.accel : 0))} m/s²`;
    out('speed').textContent = `${fmt(Math.abs(velocity))} m/s`;
    status.innerHTML = describe(f);
  }

  const moving = () => phase === 'slide' || (phase === 'end' && endSpeed !== 0);

  /** "up the ramp" or "down the ramp"; on a flat floor, "to the right" or "to the left". */
  const way = (x: number) => (p.angle === 0 ? (x > 0 ? 'to the right' : 'to the left') : x > 0 ? 'up the ramp' : 'down the ramp');

  function drawFbd(f: Forces) {
    const a = rad(p.angle);
    const up = { x: Math.cos(a), y: Math.sin(a) };
    const out = { x: -Math.sin(a), y: Math.cos(a) };
    const forces: FbdForce[] = [
      { kind: 'gravity', symbol: ['F', 'g'], name: 'gravity (weight)', x: 0, y: -f.weight },
      { kind: 'normal', symbol: ['F', 'N'], name: 'normal force', x: out.x * f.normal, y: out.y * f.normal },
    ];
    if (Math.abs(f.friction) > 0.05) {
      forces.push({
        kind: 'friction',
        symbol: ['f', f.kind === 'static' ? 's' : 'k'],
        name: `${f.kind} friction`,
        x: up.x * f.friction,
        y: up.y * f.friction,
      });
    }
    if (Math.abs(p.pull) > 0.05) {
      forces.push({
        kind: 'pull',
        symbol: ['F', 'T'],
        name: 'rope (tension)',
        x: up.x * p.pull,
        y: up.y * p.pull,
      });
    }
    const showNet = moving() || phase === 'held';
    const net = showNet ? f.net : 0;
    fbd.draw(forces, {
      maxForce: Math.max(f.weight, Math.abs(p.pull), 1),
      tilt: p.angle,
      axes: p.angle > 0 ? 'along the ramp and perpendicular to it' : undefined,
      net: { x: up.x * net, y: up.y * net, words: `${way(net)}, so the acceleration points that way` },
    });
    fbdNote.textContent =
      phase === 'end' ? 'of the block, just before it reached the end' : phase === 'held' ? 'of the block, the moment you let go' : 'of the block';
  }

  function drawMeter(f: Forces) {
    const need = Math.abs(f.needed);
    const scale = Math.max(need, f.maxStatic, 1) * 1.15;
    const pct = (x: number) => `${Math.min((x / scale) * 100, 100).toFixed(1)}%`;
    meter.fill.style.width = pct(need);
    meter.max.style.left = pct(f.maxStatic);
    meter.kin.style.left = pct(f.kinetic);
    const slips = need > f.maxStatic + 1e-9;
    meter.box.classList.toggle('slips', slips);
    meter.need.textContent = `${fmt(need)} N`;
    meter.limit.textContent = `${fmt(f.maxStatic)} N`;
    meter.kinetic.textContent = `${fmt(f.kinetic)} N`;
  }

  // Status lines are HTML, for real subscripts.
  const MS = 'μ<sub>s</sub><i>F</i><sub>N</sub>';
  const MK = 'μ<sub>k</sub><i>F</i><sub>N</sub>';
  function describe(f: Forces) {
    const need = Math.abs(f.needed);
    if (phase === 'held') {
      return `You're holding the block. Let go to see if friction can hold it: it would need ${fmt(need)} N, and static friction can give up to ${fmt(f.maxStatic)} N.`;
    }
    if (phase === 'end') {
      const where = p.angle === 0 ? (endSpeed < 0 ? 'left' : 'right') + ' end' : endSpeed < 0 ? 'bottom' : 'top';
      return `The block reached the ${where} of the ramp at ${fmt(Math.abs(endSpeed))} m/s. Change anything, or press <b>Put it back</b>, to try again.`;
    }
    if (phase === 'rest') {
      if (need < 0.05) {
        return p.angle === 0 && p.pull === 0
          ? 'Flat and nobody pulling: nothing pushes the block sideways, so friction is zero. Tilt the ramp or pull the rope.'
          : `The rope's pull exactly balances the part of gravity along the ramp, so no friction is needed at all.`;
      }
      return `Static friction holds it. It gives only what's needed: <b>${fmt(need)} N</b> ${way(f.needed)}. The most it could give is ${MS} = ${fmt(f.maxStatic)} N.`;
    }
    // Sliding.
    const slips = need > f.maxStatic + 1e-9;
    const start = slips
      ? `It slips! Holding it still would take ${fmt(need)} N, but static friction can give only ${fmt(f.maxStatic)} N.`
      : `It's already sliding, so the friction is kinetic, not static.`;
    const middle = `Sliding ${way(v)}, kinetic friction ${MK} = ${fmt(f.kinetic)} N points ${way(-v)}`;
    if (Math.abs(f.accel) < 0.005) return `${start} ${middle}, and it balances the other forces: the block slides at a constant speed.`;
    if (Math.sign(f.net) === Math.sign(v)) return `${start} ${middle}, and the block speeds up at ${fmt(Math.abs(f.accel))} m/s².`;
    return `${start} ${middle}, and the block slows down at ${fmt(Math.abs(f.accel))} m/s²${slips ? '' : '. Once it stops, static friction can hold it'}.`;
  }

  // ---- The graph: friction as the ramp tilts --------------------------------

  let graphWidth = 0;
  let graphKey = '';
  let graphParts: { plot: Plot; dot: SVGCircleElement; cursor: SVGPathElement; top: number; bottom: number } | null = null;
  const MAX_ANGLE = Number(sliders.angle.input.max);

  function drawGraph(f: Forces) {
    if (!graphWidth) return;
    const key = `${graphWidth}|${p.mass}|${p.mus}|${p.muk}|${p.pull}`;
    if (key !== graphKey) {
      graphKey = key;
      buildGraph();
    }
    if (!graphParts) return;
    const { plot, dot, cursor, top, bottom } = graphParts;
    const x = plot.px(p.angle);
    set(cursor, { d: `M${x} ${top} L${x} ${bottom}` });
    set(dot, { cx: x, cy: plot.py(f.friction), class: `graph-dot ${f.kind}` });
  }

  function buildGraph() {
    const width = graphWidth;
    const narrow = width < 460;
    const height = narrow ? 230 : 250;
    graphSvg.replaceChildren();
    set(graphSvg, { viewBox: `0 0 ${width} ${height}`, height });
    const left = 46;
    const right = 14;
    const top = 30;
    const bottom = height - 44;

    // Sample the three curves.
    const samples: { angle: number; needed: number; limit: number; actual: number }[] = [];
    for (let i = 0; i <= 240; i++) {
      const angle = (MAX_ANGLE * i) / 240;
      const f = forcesAt({ ...p, angle }, 'rest', 0);
      samples.push({ angle, needed: f.needed, limit: f.maxStatic, actual: f.friction });
    }
    const needsUp = samples.some((x) => x.needed > 0.05);
    const needsDown = samples.some((x) => x.needed < -0.05);
    let hi = 0;
    let lo = 0;
    for (const x of samples) {
      hi = Math.max(hi, x.needed, x.actual, needsUp ? x.limit : 0);
      lo = Math.min(lo, x.needed, x.actual, needsDown ? -x.limit : 0);
    }
    const step = niceStep((hi - lo) / 4);
    hi = Math.ceil((hi + step * 0.15) / step) * step;
    lo = Math.floor((lo - (lo < 0 ? step * 0.15 : 0)) / step) * step;
    if (hi - lo < step) hi = lo + step;
    const plot = new Plot(left, top, width - left - right, bottom - top, 0, MAX_ANGLE, lo, hi);

    // Grid and axes.
    let lines = '';
    const angleStep = narrow ? 20 : 10;
    for (let a = 0; a <= MAX_ANGLE; a += 10) lines += `M${plot.px(a)} ${top} L${plot.px(a)} ${bottom} `;
    for (let y = lo; y <= hi + 1e-9; y += step) lines += `M${left} ${plot.py(y)} L${left + plot.w} ${plot.py(y)} `;
    svg('path', { d: lines }, svg('g', { class: 'grid' }, graphSvg));
    svg('rect', { x: left, y: top, width: plot.w, height: plot.h, class: 'frame' }, graphSvg);
    svg('path', { d: `M${left} ${plot.py(0)} L${left + plot.w} ${plot.py(0)}`, class: 'zero' }, graphSvg);
    for (let y = lo; y <= hi + 1e-9; y += step) {
      label(graphSvg, left - 7, plot.py(y) + 5, fmt(y, 0), { class: 'tick-label', 'text-anchor': 'end' });
    }
    for (let a = 0; a <= MAX_ANGLE; a += angleStep) {
      label(graphSvg, plot.px(a), bottom + 20, `${a}°`, { class: 'tick-label', 'text-anchor': 'middle' });
    }
    label(graphSvg, left + plot.w, bottom + 38, 'ramp angle θ', { class: 'axis-label', 'text-anchor': 'end' });
    label(graphSvg, left, top - 10, 'friction on the block (N), + is up the ramp', { class: 'panel-title' });

    const path = (pick: (x: (typeof samples)[number]) => number) =>
      linePath(samples.map((x): Point => [plot.px(x.angle), plot.py(pick(x))]));
    const clipId = `ramp-clip-${Math.random().toString(36).slice(2, 8)}`;
    const clip = svg('clipPath', { id: clipId }, svg('defs', {}, graphSvg));
    svg('rect', { x: left, y: top, width: plot.w, height: plot.h }, clip);
    const curves = svg('g', { 'clip-path': `url(#${clipId})` }, graphSvg);
    if (needsUp) svg('path', { d: path((x) => x.limit), class: 'curve limit' }, curves);
    if (needsDown) svg('path', { d: path((x) => -x.limit), class: 'curve limit' }, curves);
    svg('path', { d: path((x) => x.needed), class: 'curve needed' }, curves);
    svg('path', { d: path((x) => x.actual), class: 'curve friction' }, curves);

    // Where it starts to slip: the needed friction crosses the static limit.
    for (let i = 1; i < samples.length; i++) {
      const was = Math.abs(samples[i - 1].needed) > samples[i - 1].limit + 1e-9;
      const is = Math.abs(samples[i].needed) > samples[i].limit + 1e-9;
      if (was !== is) {
        const a = samples[i].angle;
        const x = plot.px(a);
        svg('path', { d: `M${x} ${top} L${x} ${bottom}`, class: 'slip-line' }, graphSvg);
        const text = is ? `slips past ${Math.round(a)}°` : `holds past ${Math.round(a)}°`;
        const anchor = x > left + plot.w - 90 ? 'end' : 'start';
        label(graphSvg, x + (anchor === 'end' ? -6 : 6), top + 18, text, { class: 'slip-label', 'text-anchor': anchor });
      }
    }

    const cursor = svg('path', { class: 'cursor' }, graphSvg);
    const dot = svg('circle', { r: 6, class: 'graph-dot' }, graphSvg);
    graphParts = { plot, dot, cursor, top, bottom };
  }

  // Drag along the graph to tilt the ramp.
  let graphDragging = false;
  const angleFromGraph = (event: PointerEvent) => {
    if (!graphParts) return;
    const rect = graphSvg.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * graphWidth;
    const { plot } = graphParts;
    setSlider('angle', ((x - plot.x) / plot.w) * MAX_ANGLE);
  };
  graphSvg.addEventListener('pointerdown', (event) => {
    graphDragging = true;
    graphSvg.setPointerCapture(event.pointerId);
    angleFromGraph(event);
  });
  graphSvg.addEventListener('pointermove', (event) => {
    if (graphDragging) angleFromGraph(event);
  });
  const stopGraph = () => {
    if (!graphDragging) return;
    graphDragging = false;
    scene.frame(true);
  };
  graphSvg.addEventListener('pointerup', stopGraph);
  graphSvg.addEventListener('pointercancel', stopGraph);

  onResize(graphSvg.parentElement!, (width) => {
    graphWidth = width;
    draw();
  });

  // ---- Controls ------------------------------------------------------------

  resetButton.addEventListener('click', () => {
    clock.stop();
    if (phase === 'end' || phase === 'slide') putBack();
    else {
      s = 3.6;
      v = 0;
      phase = 'rest';
      startedAt = s;
    }
    const { min, max } = travel(p.mass);
    s = Math.min(Math.max(s, min), max);
    go();
  });

  speedButton.addEventListener('click', () => {
    speed = speed === 1 ? 0.5 : speed === 0.5 ? 0.25 : 1;
    speedButton.textContent = speed === 1 ? 'Speed 1×' : speed === 0.5 ? 'Speed ½×' : 'Speed ¼×';
  });

  for (const [name, slider] of Object.entries(sliders)) {
    slider.input.addEventListener('input', () => {
      slider.show();
      // Raising μk past μs drags μs up with it, and the other way round.
      if (name === 'muk' && sliders.muk.value > sliders.mus.value) sliders.mus.value = sliders.muk.value;
      changed();
    });
    slider.input.addEventListener('change', () => scene.frame(true));
  }
  partsBox.addEventListener('change', draw);

  root.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((button) => {
    button.addEventListener('click', () => {
      const [angle, pull, mass, mus, muk] = button.dataset.preset!.split(',').map(Number);
      clock.stop();
      sliders.angle.value = angle;
      sliders.pull.value = pull;
      sliders.mass.value = mass;
      sliders.mus.value = mus;
      sliders.muk.value = muk;
      p = params();
      s = 3.6;
      v = 0;
      phase = 'rest';
      startedAt = s;
      go();
      scene.frame(true);
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((button) => {
    button.addEventListener('click', () => {
      scene.view(button.dataset.view === 'side' ? 'side' : '3d');
      root.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
    });
  });

  draw();
  scene.frame(false);
  scene.stage.onResize(() => scene.frame(false));
  go();
}

