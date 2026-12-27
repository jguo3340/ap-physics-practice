// "One cart, three graphs": a cart on a straight track, linked to its
// position–time, velocity–time, and acceleration–time graphs.
// The markup is in src/components/visuals/MotionGraphs.astro.
//
// The cart moves with constant acceleration, so everything comes from
//   x = x0 + v0 t + ½ a t²   and   v = v0 + a t.

import {
  Plot,
  arrowPath,
  fmt,
  label,
  linePath,
  makeClock,
  onResize,
  readSlider,
  set,
  svg,
  uniqueId,
} from './svg';

/** The track runs from −TRACK to +TRACK meters. */
const TRACK = 10;
/** Each run lasts this many seconds, unless the cart reaches the end of the track first. */
const DURATION = 10;
const RANGES = { x: 10, v: 12, a: 3 };

interface Motion {
  x0: number;
  v0: number;
  a: number;
}

const position = (m: Motion, t: number) => m.x0 + m.v0 * t + 0.5 * m.a * t * t;
const velocity = (m: Motion, t: number) => m.v0 + m.a * t;

/** When the run ends: after DURATION seconds, or when the cart hits an end of the track. */
function endTime(m: Motion) {
  let end = DURATION;
  for (const wall of [-TRACK, TRACK]) {
    // Solve ½ a t² + v0 t + (x0 − wall) = 0 for the first positive t.
    const A = 0.5 * m.a;
    const B = m.v0;
    const C = m.x0 - wall;
    const roots: number[] = [];
    if (Math.abs(A) < 1e-9) {
      if (Math.abs(B) > 1e-9) roots.push(-C / B);
    } else {
      const disc = B * B - 4 * A * C;
      if (disc >= 0) roots.push((-B + Math.sqrt(disc)) / (2 * A), (-B - Math.sqrt(disc)) / (2 * A));
    }
    for (const t of roots) if (t > 1e-6 && t < end) end = t;
  }
  return end;
}

/** When the cart stops for an instant and turns around, if it does during the run. */
function turnTime(m: Motion, end: number) {
  if (Math.abs(m.a) < 1e-9) return null;
  const t = -m.v0 / m.a;
  return t > 1e-6 && t < end - 1e-6 ? t : null;
}

const PRESETS: Record<string, Motion> = {
  constant: { x0: -8, v0: 1.5, a: 0 },
  speeding: { x0: -8, v0: 0, a: 0.5 },
  slowing: { x0: -8, v0: 2.5, a: -0.25 },
  turning: { x0: -4, v0: 4, a: -1 },
  backward: { x0: 8, v0: -0.5, a: -0.25 },
};

export function setUpMotionGraphs(root: HTMLElement) {
  const trackSvg = root.querySelector<SVGSVGElement>('[data-track]')!;
  const graphSvg = root.querySelector<SVGSVGElement>('[data-graphs]')!;
  const playButton = root.querySelector<HTMLButtonElement>('[data-play]')!;
  const resetButton = root.querySelector<HTMLButtonElement>('[data-reset]')!;
  const speedButton = root.querySelector<HTMLButtonElement>('[data-speed]')!;
  const scrubber = root.querySelector<HTMLInputElement>('[data-scrub]')!;
  const status = root.querySelector<HTMLElement>('[data-status]')!;
  const out = (name: string) => root.querySelector<HTMLElement>(`[data-out="${name}"]`)!;
  const toggle = (name: string) => root.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;

  const sliders = {
    x0: readSlider(root, 'x0'),
    v0: readSlider(root, 'v0'),
    a: readSlider(root, 'a'),
  };
  const toggles = {
    slope: toggle('show-slope'),
    area: toggle('show-area'),
    dots: toggle('show-dots'),
    ahead: toggle('show-ahead'),
  };

  let motion: Motion = { x0: sliders.x0.value, v0: sliders.v0.value, a: sliders.a.value };
  let end = endTime(motion);
  let t = 0;
  let speed = 1;

  // ---- Track ---------------------------------------------------------------
  let track: {
    sx: (x: number) => number;
    scale: number;
    y: number;
    cart: SVGGElement;
    vArrow: SVGPathElement;
    aArrow: SVGPathElement;
    vText: SVGTextElement;
    aText: SVGTextElement;
    dots: SVGGElement;
    start: SVGPathElement;
    dx: SVGPathElement;
    dxText: SVGTextElement;
  };

  function layoutTrack(width: number) {
    trackSvg.replaceChildren();
    const height = width < 520 ? 150 : 160;
    set(trackSvg, { viewBox: `0 0 ${width} ${height}`, height });

    const pad = 26;
    const scale = (width - 2 * pad) / (2 * TRACK);
    const sx = (x: number) => pad + (x + TRACK) * scale;
    const y = 92;

    const ground = svg('g', { class: 'drawn' }, trackSvg);
    svg('path', { d: `M${sx(-TRACK)} ${y} L${sx(TRACK)} ${y}`, 'stroke-width': 3 }, ground);
    // Bumpers at each end of the track.
    svg('path', { d: `M${sx(-TRACK)} ${y} l0 -22 M${sx(TRACK)} ${y} l0 -22`, 'stroke-width': 3 }, ground);
    const tickStep = width < 520 ? 2 : 1;
    let ticks = '';
    for (let x = -TRACK; x <= TRACK; x += tickStep) ticks += `M${sx(x)} ${y} l0 ${x % 5 === 0 ? 9 : 5} `;
    svg('path', { d: ticks, 'stroke-width': 1.5 }, ground);
    for (let x = -TRACK; x <= TRACK; x += 5) {
      label(trackSvg, sx(x), y + 26, fmt(x, 0), { class: 'tick-label', 'text-anchor': 'middle' });
    }
    label(trackSvg, sx(TRACK), y + 46, 'x (m)', { class: 'axis-label', 'text-anchor': 'end' });

    const dots = svg('g', { class: 'motion-dots' }, trackSvg);
    const start = svg('path', { class: 'start-mark', 'stroke-width': 2 }, trackSvg);
    const dx = svg('path', { class: 'dx-arrow', 'stroke-width': 2.5 }, trackSvg);
    const dxText = label(trackSvg, 0, y + 46, '', { class: 'dx-label', 'text-anchor': 'middle' });

    // The cart: a body and two wheels, drawn around its center at (0, 0).
    const cart = svg('g', { class: 'cart' }, trackSvg);
    svg('rect', { x: -19, y: -21, width: 38, height: 17, rx: 4, 'stroke-width': 2.5 }, cart);
    svg('circle', { cx: -10, cy: -4, r: 4, 'stroke-width': 2 }, cart);
    svg('circle', { cx: 10, cy: -4, r: 4, 'stroke-width': 2 }, cart);

    const vArrow = svg('path', { class: 'v-arrow', 'stroke-width': 3 }, trackSvg);
    const aArrow = svg('path', { class: 'a-arrow', 'stroke-width': 3 }, trackSvg);
    const vText = label(trackSvg, 0, 0, 'v', { class: 'v-label' });
    const aText = label(trackSvg, 0, 0, 'a', { class: 'a-label' });

    track = { sx, scale, y, cart, vArrow, aArrow, vText, aText, dots, start, dx, dxText };
  }

  function drawTrack() {
    const { sx, scale, y } = track;
    const x = position(motion, t);
    const v = velocity(motion, t);
    const cx = sx(x);
    set(track.cart, { transform: `translate(${cx.toFixed(1)} ${y})` });

    // Velocity arrow: as long as the distance the cart would cover in 1 s.
    const vy = y - 34;
    set(track.vArrow, { d: arrowPath(cx, vy, cx + v * scale, vy) });
    const vShown = Math.abs(v * scale) >= 3;
    set(track.vText, { x: cx + v * scale + (v >= 0 ? 6 : -16), y: vy + 6, visibility: vShown ? 'visible' : 'hidden' });

    // Acceleration arrow, drawn a little longer than velocity so small values still show.
    const ay = y - 60;
    const aLength = motion.a * scale * 1.6;
    set(track.aArrow, { d: arrowPath(cx, ay, cx + aLength, ay) });
    const aShown = Math.abs(aLength) >= 3;
    set(track.aText, { x: cx + aLength + (motion.a >= 0 ? 6 : -16), y: ay + 6, visibility: aShown ? 'visible' : 'hidden' });

    // Where the cart started, and an arrow for its displacement since then.
    const sx0 = sx(motion.x0);
    set(track.start, { d: `M${sx0} ${y + 33} l0 -8` });
    const dxY = y + 30;
    const displacement = x - motion.x0;
    set(track.dx, { d: arrowPath(sx0, dxY, cx, dxY, 8) });
    const middle = (sx0 + cx) / 2;
    track.dxText.textContent = `Δx = ${fmt(displacement)} m`;
    set(track.dxText, { x: Math.min(Math.max(middle, 50), sx(TRACK) - 80) });

    // A dot where the cart was at each whole second (a motion map).
    track.dots.replaceChildren();
    if (toggles.dots.checked) {
      for (let s = 0; s <= t + 1e-9; s += 1) {
        svg('circle', { cx: sx(position(motion, s)), cy: y - 4, r: 3.5 }, track.dots);
      }
    }
  }

  // ---- Graphs --------------------------------------------------------------

  type Panel = {
    plot: Plot;
    ahead: SVGPathElement;
    trace: SVGPathElement;
    dot: SVGCircleElement;
  };
  let graphs: {
    x: Panel;
    v: Panel;
    a: Panel;
    cursor: SVGPathElement;
    tangent: SVGPathElement;
    tangentText: SVGTextElement;
    area: SVGPathElement;
    areaText: SVGTextElement;
    turn: SVGGElement;
    wall: SVGGElement;
  };

  function layoutGraphs(width: number) {
    graphSvg.replaceChildren();
    const left = 44;
    const right = 14;
    const panelH = Math.round(Math.min(150, Math.max(104, width * 0.22)));
    const gap = 22;
    const top = 26;
    const bottom = 44;
    const height = top + 3 * panelH + 2 * gap + bottom;
    set(graphSvg, { viewBox: `0 0 ${width} ${height}`, height });
    const defs = svg('defs', {}, graphSvg);
    const clipId = uniqueId('graph-clip');

    const w = width - left - right;
    const narrow = width < 520;

    const makePanel = (
      index: number,
      range: number,
      step: number,
      name: string,
      unit: string,
      kind: string,
    ): Panel => {
      const y = top + index * (panelH + gap);
      const plot = new Plot(left, y, w, panelH, 0, DURATION, -range, range);
      const clip = svg('clipPath', { id: `${clipId}-${kind}` }, defs);
      svg('rect', { x: left, y, width: w, height: panelH }, clip);

      // Grid: a line every second and every `step` units.
      const grid = svg('g', { class: 'grid' }, graphSvg);
      let lines = '';
      for (let s = 0; s <= DURATION; s += 1) lines += `M${plot.px(s)} ${y} L${plot.px(s)} ${y + panelH} `;
      for (let v = -range; v <= range + 1e-9; v += step) lines += `M${left} ${plot.py(v)} L${left + w} ${plot.py(v)} `;
      svg('path', { d: lines }, grid);
      svg('rect', { x: left, y, width: w, height: panelH, class: 'frame' }, graphSvg);
      // The zero line, where the value changes sign.
      svg('path', { d: `M${left} ${plot.py(0)} L${left + w} ${plot.py(0)}`, class: 'zero' }, graphSvg);

      const labelStep = narrow && range / step > 3 ? step * 2 : step;
      for (let v = -range; v <= range + 1e-9; v += labelStep) {
        if (Math.abs(v) > range - 1e-9 && range / labelStep > 2) continue;
        label(graphSvg, left - 7, plot.py(v) + 5, fmt(v, 0), { class: 'tick-label', 'text-anchor': 'end' });
      }
      const title = label(graphSvg, left, y - 7, '', { class: `panel-title ${kind}` });
      title.textContent = `${name} (${unit})`;

      const group = svg('g', { 'clip-path': `url(#${clipId}-${kind})` }, graphSvg);
      const ahead = svg('path', { class: `curve ahead ${kind}` }, group);
      const trace = svg('path', { class: `curve ${kind}` }, group);
      const dot = svg('circle', { r: 5, class: `curve-dot ${kind}` }, graphSvg);
      return { plot, ahead, trace, dot };
    };

    const x = makePanel(0, RANGES.x, 5, 'position x', 'm', 'x');
    const v = makePanel(1, RANGES.v, 6, 'velocity v', 'm/s', 'v');
    const a = makePanel(2, RANGES.a, 1, 'acceleration a', 'm/s²', 'a');

    // Extras that explain the graphs: the slope of x–t and the area under v–t.
    const vClip = `url(#${clipId}-v)`;
    const xClip = `url(#${clipId}-x)`;
    const area = svg('path', { class: 'area', 'clip-path': vClip }, graphSvg);
    graphSvg.insertBefore(area, v.ahead.parentNode);
    const tangent = svg('path', { class: 'tangent', 'clip-path': xClip }, graphSvg);
    const tangentText = label(graphSvg, 0, 0, '', { class: 'tangent-label' });
    const areaText = label(graphSvg, 0, 0, '', { class: 'area-label' });
    const turn = svg('g', { class: 'turn' }, graphSvg);
    const wall = svg('g', { class: 'wall' }, graphSvg);

    // Time axis along the bottom, shared by all three graphs.
    const axisY = a.plot.y + panelH;
    const timeStep = narrow ? 2 : 1;
    for (let s = 0; s <= DURATION; s += timeStep) {
      label(graphSvg, a.plot.px(s), axisY + 20, String(s), { class: 'tick-label', 'text-anchor': 'middle' });
    }
    label(graphSvg, left + w, axisY + 40, 'time t (s)', { class: 'axis-label', 'text-anchor': 'end' });

    const cursor = svg('path', { class: 'cursor' }, graphSvg);
    // Keep the dots on top of the cursor line.
    for (const panel of [x, v, a]) graphSvg.appendChild(panel.dot);

    graphs = { x, v, a, cursor, tangent, tangentText, area, areaText, turn, wall };
  }

  function drawCurves() {
    const value = {
      x: (s: number) => position(motion, s),
      v: (s: number) => velocity(motion, s),
      a: () => motion.a,
    };
    for (const kind of ['x', 'v', 'a'] as const) {
      const panel = graphs[kind];
      set(panel.ahead, {
        d: toggles.ahead.checked ? panel.plot.curve(value[kind], t, end) : '',
      });
      set(panel.trace, { d: panel.plot.curve(value[kind], 0, t) });
      set(panel.dot, { cx: panel.plot.px(t), cy: panel.plot.py(value[kind](t)) });
    }

    const { x, v, a } = graphs;
    const cx = x.plot.px(t);
    set(graphs.cursor, { d: `M${cx} ${x.plot.y} L${cx} ${a.plot.y + a.plot.h}` });

    // Tangent line on x–t: its slope is the velocity right now.
    const vNow = velocity(motion, t);
    const xNow = position(motion, t);
    if (toggles.slope.checked) {
      const half = 1.6;
      set(graphs.tangent, {
        d: linePath([
          [x.plot.px(t - half), x.plot.py(xNow - vNow * half)],
          [x.plot.px(t + half), x.plot.py(xNow + vNow * half)],
        ]),
      });
      graphs.tangentText.textContent = `slope = v = ${fmt(vNow)} m/s`;
      placeNote(graphs.tangentText, x.plot, t, x.plot.py(xNow));
    } else {
      set(graphs.tangent, { d: '' });
      graphs.tangentText.textContent = '';
    }

    // Area under v–t from 0 to t: it equals the displacement.
    if (toggles.area.checked && t > 0) {
      const zero = v.plot.py(0);
      const curve = v.plot.curve(value.v, 0, t, 40);
      set(graphs.area, { d: `M${v.plot.px(0)} ${zero} ${curve.replace(/^M/, 'L')} L${v.plot.px(t)} ${zero} Z` });
      graphs.areaText.textContent = `area = Δx = ${fmt(xNow - motion.x0)} m`;
      placeNote(graphs.areaText, v.plot, t, v.plot.py(vNow));
    } else {
      set(graphs.area, { d: '' });
      graphs.areaText.textContent = '';
    }

    // Mark the moment the cart turns around: v = 0 and the top (or bottom) of the x–t curve.
    graphs.turn.replaceChildren();
    const turn = turnTime(motion, end);
    if (turn !== null && (toggles.ahead.checked || turn <= t)) {
      const tx = x.plot.px(turn);
      svg('circle', { cx: tx, cy: x.plot.py(position(motion, turn)), r: 6 }, graphs.turn);
      svg('circle', { cx: tx, cy: v.plot.py(0), r: 6 }, graphs.turn);
      // Words only while the cursor is elsewhere, so they don't cover the slope and area notes.
      if (Math.abs(t - turn) > 0.8) {
        const peak = motion.a < 0;
        label(graphs.turn, tx, x.plot.py(position(motion, turn)) + (peak ? -12 : 24), 'turns around', {
          'text-anchor': 'middle',
        });
        label(graphs.turn, tx + 9, v.plot.py(0) + (motion.a < 0 ? 20 : -9), 'v = 0');
      }
    }

    // If the cart reaches the end of the track, show where the run stops.
    graphs.wall.replaceChildren();
    if (end < DURATION - 1e-6) {
      const ex = x.plot.px(end);
      svg('path', { d: `M${ex} ${x.plot.y} L${ex} ${a.plot.y + a.plot.h}` }, graphs.wall);
      if (toggles.ahead.checked || t >= end - 1e-6) {
        const nearEnd = ex > x.plot.x + x.plot.w - 120;
        label(graphs.wall, ex + (nearEnd ? -6 : 6), a.plot.y + a.plot.h - 8, 'end of track', {
          'text-anchor': nearEnd ? 'end' : 'start',
        });
      }
    }
  }

  /** Puts a note beside the current point without running off the graph. */
  function placeNote(text: SVGTextElement, plot: Plot, time: number, y: number) {
    const x = plot.px(time);
    const onRight = x < plot.x + plot.w * 0.55;
    const ty = y < plot.y + 26 ? y + 24 : y - 12;
    set(text, {
      x: onRight ? x + 12 : x - 12,
      y: Math.min(Math.max(ty, plot.y + 18), plot.y + plot.h - 6),
      'text-anchor': onRight ? 'start' : 'end',
    });
  }

  // ---- Numbers and words ---------------------------------------------------

  function describe() {
    const v = velocity(motion, t);
    const a = motion.a;
    const still = Math.abs(v) < 0.05;
    const direction = v > 0 ? 'moving right (+)' : 'moving left (−)';
    if (t >= end - 1e-6 && end < DURATION - 1e-6) return 'The cart reached the end of the track, so this run is over.';
    if (still && Math.abs(a) < 1e-9) return 'At rest: v = 0 and a = 0, so nothing changes.';
    if (still && t < 1e-6) return 'Starting from rest. a is not zero, so the cart starts to move.';
    if (still) return 'Stopped for an instant while it turns around. a is not zero, so v keeps changing.';
    if (Math.abs(a) < 1e-9) return `Constant velocity, ${direction}: a = 0, so v never changes.`;
    if (Math.sign(v) === Math.sign(a)) return `Speeding up, ${direction}: v and a point the same way.`;
    return `Slowing down, ${direction}: v and a point opposite ways.`;
  }

  function render() {
    drawTrack();
    drawCurves();
    out('t').textContent = `${fmt(t)} s`;
    out('x').textContent = `${fmt(position(motion, t))} m`;
    out('v').textContent = `${fmt(velocity(motion, t))} m/s`;
    out('a').textContent = `${fmt(motion.a, 2)} m/s²`;
    status.textContent = describe();
    scrubber.max = end.toFixed(2);
    scrubber.value = t.toFixed(2);
  }

  // ---- Controls ------------------------------------------------------------

  const clock = makeClock(
    (dt) => {
      t = Math.min(t + dt * speed, end);
      render();
      return t < end;
    },
    () => {
      playButton.textContent = t >= end ? '▶ Play again' : '▶ Play';
      playButton.setAttribute('aria-pressed', 'false');
    },
  );

  playButton.addEventListener('click', () => {
    if (clock.running) {
      clock.stop();
      return;
    }
    if (t >= end - 1e-6) t = 0;
    playButton.textContent = '❚❚ Pause';
    playButton.setAttribute('aria-pressed', 'true');
    clock.start();
  });

  resetButton.addEventListener('click', () => {
    clock.stop();
    t = 0;
    playButton.textContent = '▶ Play';
    render();
  });

  speedButton.addEventListener('click', () => {
    speed = speed === 1 ? 0.5 : speed === 0.5 ? 0.25 : 1;
    speedButton.textContent = speed === 1 ? 'Speed 1×' : speed === 0.5 ? 'Speed ½×' : 'Speed ¼×';
  });

  scrubber.addEventListener('input', () => {
    clock.stop();
    t = Math.min(Number(scrubber.value), end);
    render();
  });

  const changed = () => {
    motion = { x0: sliders.x0.value, v0: sliders.v0.value, a: sliders.a.value };
    end = endTime(motion);
    t = Math.min(t, end);
    if (!clock.running) playButton.textContent = '▶ Play';
    render();
  };

  for (const slider of Object.values(sliders)) {
    slider.input.addEventListener('input', () => {
      slider.show();
      changed();
    });
  }
  for (const box of Object.values(toggles)) box.addEventListener('change', render);

  root.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((button) => {
    button.addEventListener('click', () => {
      const preset = PRESETS[button.dataset.preset!];
      sliders.x0.value = preset.x0;
      sliders.v0.value = preset.v0;
      sliders.a.value = preset.a;
      clock.stop();
      t = 0;
      changed();
      playButton.click();
    });
  });

  onResize(trackSvg.parentElement!, (width) => {
    layoutTrack(width);
    layoutGraphs(width);
    render();
  });
}
