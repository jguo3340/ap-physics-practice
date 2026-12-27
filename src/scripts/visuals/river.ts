// "Boat crossing a river": relative motion and reference frames.
// The markup is in src/components/visuals/RiverCrossing.astro.
//
// The boat's velocity relative to the shore is its velocity relative to the
// water plus the water's velocity relative to the shore:
//   v(boat, shore) = v(boat, water) + v(water, shore)
// The river flows to the right, and the boat starts on the near (bottom) bank.

import { arrowPath, fmt, label, linePath, makeClock, onResize, readSlider, set, svg, type Point } from './svg';

/** River width in meters. */
const WIDTH = 30;
/** A crossing never takes longer than this many seconds on screen; slow ones play sped up. */
const LONGEST_PLAY = 8;

interface Crossing {
  boat: number; // boat speed relative to the water, m/s
  heading: number; // degrees from straight across; positive is aimed upstream (left)
  current: number; // water speed relative to the shore, m/s
}

function solve(c: Crossing) {
  const rad = (c.heading * Math.PI) / 180;
  // Boat relative to water, and boat relative to shore.
  const bwx = -c.boat * Math.sin(rad);
  const bwy = c.boat * Math.cos(rad);
  const bgx = bwx + c.current;
  const time = WIDTH / bwy;
  return { rad, bwx, bwy, bgx, bgy: bwy, time, drift: bgx * time, groundSpeed: Math.hypot(bgx, bwy) };
}

export function setUpRiverCrossing(root: HTMLElement) {
  const stage = root.querySelector<SVGSVGElement>('[data-scene]')!;
  const playButton = root.querySelector<HTMLButtonElement>('[data-play]')!;
  const resetButton = root.querySelector<HTMLButtonElement>('[data-reset]')!;
  const scrubber = root.querySelector<HTMLInputElement>('[data-scrub]')!;
  const status = root.querySelector<HTMLElement>('[data-status]')!;
  const timeLabel = root.querySelector<HTMLElement>('[data-time-label]')!;
  const out = (name: string) => root.querySelector<HTMLElement>(`[data-out="${name}"]`)!;
  const frameInputs = root.querySelectorAll<HTMLInputElement>('input[name="frame"]');
  const showVectors = root.querySelector<HTMLInputElement>('input[name="show-vectors"]')!;

  const sliders = {
    boat: readSlider(root, 'boat'),
    heading: readSlider(root, 'heading'),
    current: readSlider(root, 'current'),
  };

  const read = (): Crossing => ({ boat: sliders.boat.value, heading: sliders.heading.value, current: sliders.current.value });
  let crossing = read();
  let s = solve(crossing);
  let t = 0;
  let width = 0;
  let frame: 'shore' | 'water' = 'shore';
  /** Arrow length in pixels for each m/s; shorter on phones, where the river is narrower. */
  let vScale = 20;

  let view: { sx: (x: number) => number; sy: (y: number) => number; scale: number; x0: number; x1: number };
  let parts: {
    waves: SVGGElement;
    land: SVGGElement;
    trail: SVGPathElement;
    ahead: SVGPathElement;
    boat: SVGGElement;
    vectors: SVGGElement;
  };

  function layout() {
    stage.replaceChildren();
    const narrow = width < 520;
    const height = narrow ? 300 : 360;
    set(stage, { viewBox: `0 0 ${width} ${height}`, height });
    vScale = narrow ? 14 : 20;

    // Fit everything either view will need: the start, the landing spot, and
    // where the boat and the dock end up as seen from the water.
    const xs = [0, s.drift, s.bwx * s.time, -crossing.current * s.time];
    const lo = Math.min(...xs);
    const hi = Math.max(...xs);
    const span = Math.max(hi - lo + 20, 50);
    const bank = 7; // meters of land shown on each side
    const scale = Math.min((width - 20) / span, (height - 20) / (WIDTH + 2 * bank));
    const mid = (lo + hi) / 2;
    const x0 = mid - (width / 2) / scale;
    const x1 = mid + (width / 2) / scale;
    const top = (height - (WIDTH + 2 * bank) * scale) / 2;
    const sx = (x: number) => (x - x0) * scale;
    const sy = (y: number) => top + (WIDTH + bank - y) * scale;
    view = { sx, sy, scale, x0, x1 };

    // Water between the banks.
    svg('rect', { x: 0, y: sy(WIDTH), width, height: WIDTH * scale, class: 'water' }, stage);
    const waves = svg('g', { class: 'waves' }, stage);
    const land = svg('g', { class: 'land' }, stage);
    const ahead = svg('path', { class: 'boat-ahead' }, stage);
    const trail = svg('path', { class: 'boat-trail' }, stage);
    const vectors = svg('g', { class: 'vectors' }, stage);
    const boat = svg('g', { class: 'boat' }, stage);
    // A boat pointing up (along +y on screen is up), centered on (0, 0).
    svg('path', { d: 'M0 -15 C7 -8 7 4 6 12 L-6 12 C-7 4 -7 -8 0 -15 Z', 'stroke-width': 2.5 }, boat);
    svg('path', { d: 'M-3.5 4 L3.5 4', 'stroke-width': 2 }, boat);
    stage.appendChild(vectors);
    parts = { waves, land, trail, ahead, boat, vectors };
  }

  /** How far the frame we're watching from has moved, in meters, at time `time`. */
  const offset = (time: number) => (frame === 'water' ? crossing.current * time : 0);

  function draw() {
    const { sx, sy, x0, x1 } = view;
    const shift = offset(t);

    // Ripples ride along with the water. From the shore they drift right; from
    // the water they stay put.
    parts.waves.replaceChildren();
    const spacing = 9;
    const waterShift = frame === 'shore' ? crossing.current * t : 0;
    const first = Math.floor((x0 - waterShift) / spacing) - 1;
    const last = Math.ceil((x1 - waterShift) / spacing) + 1;
    let ripples = '';
    for (let row = 0; row < 4; row++) {
      const y = sy(((row + 0.5) * WIDTH) / 4);
      const stagger = row % 2 ? spacing / 2 : 0;
      for (let i = first; i <= last; i++) {
        const x = sx(i * spacing + stagger + waterShift);
        ripples += `M${(x - 9).toFixed(1)} ${y.toFixed(1)} q4.5 -4 9 0 t9 0 `;
      }
    }
    svg('path', { d: ripples }, parts.waves);

    // The banks, with a post every 10 m, the dock, and the spot straight across.
    // They belong to the shore, so from the water they slide left.
    parts.land.replaceChildren();
    const near = sy(0);
    const far = sy(WIDTH);
    svg('path', { d: `M0 ${near} L${width} ${near} M0 ${far} L${width} ${far}`, class: 'bank' }, parts.land);
    let posts = '';
    const postStart = Math.floor((x0 + shift) / 10) * 10;
    for (let x = postStart; x <= x1 + shift; x += 10) {
      const px = sx(x - shift);
      posts += `M${px} ${near} l0 9 M${px} ${far} l0 -9 `;
    }
    svg('path', { d: posts, class: 'posts' }, parts.land);
    const dockX = sx(0 - shift);
    svg('rect', { x: dockX - 10, y: near, width: 20, height: 8, class: 'dock' }, parts.land);
    label(parts.land, dockX, near + 26, 'start', { class: 'land-label', 'text-anchor': 'middle' });
    const goalX = sx(0 - shift);
    svg('path', { d: `M${goalX} ${far} l0 -16 l12 4 l-12 4`, class: 'flag' }, parts.land);
    label(parts.land, goalX, far - 22, 'straight across', { class: 'land-label', 'text-anchor': 'middle' });
    if (Math.abs(s.drift) > 1.5) {
      const landX = sx(s.drift - shift);
      svg('circle', { cx: landX, cy: far, r: 5, class: 'landing' }, parts.land);
      const where = `lands ${fmt(Math.abs(s.drift))} m ${s.drift > 0 ? 'downstream' : 'upstream'}`;
      label(parts.land, landX, far + 22, where, { class: 'land-label landing-label halo', 'text-anchor': 'middle' });
    }
    // From the water, show which way the shore is going.
    if (frame === 'water' && crossing.current > 0) {
      const ay = near + 30;
      const ax = width - 30;
      svg('path', { d: arrowPath(ax, ay, ax - crossing.current * vScale, ay), class: 'g-arrow', 'stroke-width': 3 }, parts.land);
      label(parts.land, ax - crossing.current * vScale - 8, ay + 5, 'shore moves', { class: 'g-label', 'text-anchor': 'end' });
    }

    // The boat's path so far, and where it's headed, as seen from this frame.
    const at = (time: number): Point => [sx(s.bgx * time - offset(time)), sy(s.bgy * time)];
    const pathPoints = (from: number, to: number) => {
      const points: Point[] = [];
      for (let i = 0; i <= 40; i++) points.push(at(from + ((to - from) * i) / 40));
      return linePath(points);
    };
    set(parts.trail, { d: t > 0 ? pathPoints(0, t) : '' });
    // Where the boat will go if nothing changes.
    const [bx, by] = at(t);
    set(parts.ahead, { d: t < s.time - 1e-6 ? linePath([[bx, by], at(s.time)]) : '' });

    // The boat always points along its heading, whichever frame we watch from.
    set(parts.boat, { transform: `translate(${bx.toFixed(1)} ${by.toFixed(1)}) rotate(${-crossing.heading})` });

    // Velocity arrows, tip to tail: boat-in-water + water-on-shore = boat-on-shore.
    parts.vectors.replaceChildren();
    if (showVectors.checked) {
      const bwEnd: Point = [bx + s.bwx * vScale, by - s.bwy * vScale];
      svg('path', { d: arrowPath(bx, by, bwEnd[0], bwEnd[1]), class: 'v-arrow', 'stroke-width': 3 }, parts.vectors);
      // From the shore, add the current to the tip of the boat's arrow; the sum
      // runs from the boat to the end of the current's arrow.
      if (frame === 'shore' && crossing.current > 0) {
        const wEnd: Point = [bwEnd[0] + crossing.current * vScale, bwEnd[1]];
        svg('path', { d: arrowPath(bwEnd[0], bwEnd[1], wEnd[0], wEnd[1]), class: 'g-arrow', 'stroke-width': 3 }, parts.vectors);
        svg('path', { d: arrowPath(bx, by, wEnd[0], wEnd[1]), class: 'x-arrow', 'stroke-width': 3.5 }, parts.vectors);
      }
    }

    // Numbers and words.
    const rate = playRate();
    timeLabel.textContent = rate > 1.05 ? `time (sped up ${fmt(rate)}×)` : 'time';
    out('t').textContent = `${fmt(t)} s`;
    out('time').textContent = `${fmt(s.time)} s`;
    out('drift').textContent = `${fmt(Math.abs(s.drift))} m`;
    out('speed').textContent = `${fmt(frame === 'shore' ? s.groundSpeed : crossing.boat)} m/s`;
    root.querySelector<HTMLElement>('[data-speed-label]')!.textContent =
      frame === 'shore' ? 'speed seen from shore' : 'speed seen from water';
    root.querySelectorAll<HTMLElement>('[data-shore-only]').forEach((item) => (item.hidden = frame !== 'shore'));
    root.querySelector<HTMLElement>('[data-legend]')!.hidden = !showVectors.checked;
    status.innerHTML = describe();
    scrubber.max = s.time.toFixed(2);
    scrubber.value = t.toFixed(2);
  }

  function describe() {
    const across = `${WIDTH} m ÷ ${fmt(s.bwy)} m/s = ${fmt(s.time)} s`;
    if (frame === 'water') {
      return `From the water, the boat simply goes the way it points at ${fmt(crossing.boat)} m/s, and the shore slides past. Same crossing time: ${across}.`;
    }
    if (crossing.current > crossing.boat && Math.abs(s.drift) > 0.5) {
      return `The current is faster than the boat, so no heading can land it straight across. Crossing time: ${across}.`;
    }
    if (Math.abs(s.drift) <= 0.5) {
      return `Lands straight across: the upstream part of the boat's velocity cancels the current. Crossing time: ${across}.`;
    }
    return `Crossing time = width ÷ the across part of the boat's velocity = ${across}. The current only pushes it ${s.drift > 0 ? 'downstream' : 'upstream'}.`;
  }

  /** Long crossings play faster so they never take more than a few seconds. */
  const playRate = () => Math.max(1, s.time / LONGEST_PLAY);

  const clock = makeClock(
    (dt) => {
      t = Math.min(t + dt * playRate(), s.time);
      draw();
      return t < s.time;
    },
    () => {
      playButton.textContent = t >= s.time ? '▶ Go again' : '▶ Go';
      playButton.setAttribute('aria-pressed', 'false');
    },
  );

  playButton.addEventListener('click', () => {
    if (clock.running) {
      clock.stop();
      return;
    }
    if (t >= s.time - 1e-6) t = 0;
    playButton.textContent = '❚❚ Pause';
    playButton.setAttribute('aria-pressed', 'true');
    clock.start();
  });

  resetButton.addEventListener('click', () => {
    clock.stop();
    t = 0;
    playButton.textContent = '▶ Go';
    draw();
  });

  scrubber.addEventListener('input', () => {
    clock.stop();
    t = Math.min(Number(scrubber.value), s.time);
    draw();
  });

  const changed = () => {
    crossing = read();
    s = solve(crossing);
    t = Math.min(t, s.time);
    layout();
    draw();
  };

  for (const slider of Object.values(sliders)) {
    slider.input.addEventListener('input', () => {
      slider.show();
      changed();
    });
  }
  frameInputs.forEach((input) =>
    input.addEventListener('change', () => {
      frame = input.value === 'water' ? 'water' : 'shore';
      draw();
    }),
  );
  showVectors.addEventListener('change', draw);

  root.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((button) => {
    button.addEventListener('click', () => {
      const [boat, heading, current] = button.dataset.preset!.split(',').map(Number);
      sliders.boat.value = boat;
      sliders.heading.value = heading;
      sliders.current.value = current;
      clock.stop();
      t = 0;
      changed();
      playButton.click();
    });
  });

  onResize(stage.parentElement!, (w) => {
    width = w;
    layout();
    draw();
  });
}
