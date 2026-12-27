// "Projectile launcher": a ball launched at any speed, angle, and height, with
// its velocity split into sideways and up-and-down parts.
// The markup is in src/components/visuals/Projectile.astro.
//
// With no air resistance the two directions don't affect each other:
//   x = v0x t                (constant velocity sideways)
//   y = h + v0y t − ½ g t²   (constant acceleration g downward)

import {
  arrowPath,
  fmt,
  label,
  linePath,
  makeClock,
  onResize,
  readSlider,
  set,
  subLabel,
  svg,
  type Point,
} from './svg';

const G = 9.8;
/** Strobe dots every this many seconds. */
const DOT_EVERY = 0.5;
/** Arrow length in pixels for each m/s of velocity, and for each m/s² of acceleration. */
const V_SCALE = 4.5;
const A_SCALE = 4;
/** How far the drawing can zoom out: the width of the view in meters. */
const ZOOMS = [12, 16, 20, 25, 32, 40, 50, 65, 80, 100];

interface Launch {
  speed: number;
  angle: number;
  height: number;
}

function flight(l: Launch) {
  const rad = (l.angle * Math.PI) / 180;
  const vx = l.speed * Math.cos(rad);
  const vy0 = l.speed * Math.sin(rad);
  const time = (vy0 + Math.sqrt(vy0 * vy0 + 2 * G * l.height)) / G;
  const top = Math.max(vy0 / G, 0);
  return {
    vx,
    vy0,
    time,
    range: vx * time,
    top,
    maxHeight: l.height + vy0 * top - 0.5 * G * top * top,
    x: (t: number) => vx * t,
    y: (t: number) => l.height + vy0 * t - 0.5 * G * t * t,
    vy: (t: number) => vy0 - G * t,
  };
}

type Flight = ReturnType<typeof flight>;

export function setUpProjectile(root: HTMLElement) {
  const stage = root.querySelector<SVGSVGElement>('[data-scene]')!;
  const playButton = root.querySelector<HTMLButtonElement>('[data-play]')!;
  const resetButton = root.querySelector<HTMLButtonElement>('[data-reset]')!;
  const speedButton = root.querySelector<HTMLButtonElement>('[data-speed]')!;
  const clearButton = root.querySelector<HTMLButtonElement>('[data-clear]')!;
  const scrubber = root.querySelector<HTMLInputElement>('[data-scrub]')!;
  const status = root.querySelector<HTMLElement>('[data-status]')!;
  const summary = root.querySelector<HTMLElement>('[data-summary]')!;
  const out = (name: string) => root.querySelector<HTMLElement>(`[data-out="${name}"]`)!;
  const toggle = (name: string) => root.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;

  const sliders = {
    speed: readSlider(root, 'speed'),
    angle: readSlider(root, 'angle'),
    height: readSlider(root, 'height'),
  };
  const toggles = {
    parts: toggle('show-parts'),
    shadows: toggle('show-shadows'),
    drop: toggle('show-drop'),
    dots: toggle('show-dots'),
    keep: toggle('keep-paths'),
  };

  const read = (): Launch => ({ speed: sliders.speed.value, angle: sliders.angle.value, height: sliders.height.value });
  let launch = read();
  let path: Flight = flight(launch);
  let t = 0;
  let speed = 1;
  let width = 0;
  /** Earlier launches, kept faintly for comparison. */
  let history: Launch[] = [];
  let view: {
    sx: (x: number) => number;
    sy: (y: number) => number;
    scale: number;
    zoom: number;
  };
  let parts: {
    history: SVGGElement;
    ahead: SVGPathElement;
    trace: SVGPathElement;
    dots: SVGGElement;
    barrel: SVGPathElement;
    marks: SVGGElement;
    shadows: SVGGElement;
    drop: SVGCircleElement;
    ball: SVGCircleElement;
    v: SVGPathElement;
    vx: SVGPathElement;
    vy: SVGPathElement;
    a: SVGPathElement;
    vText: SVGTextElement;
    vxText: SVGTextElement;
    vyText: SVGTextElement;
    aText: SVGTextElement;
  };

  /** Picks a zoom that fits every path on screen, with the same scale across and up. */
  function chooseZoom(drawW: number, drawH: number) {
    const shown = [launch, ...(toggles.keep.checked ? history : [])].map(flight);
    const needX = Math.max(...shown.map((f) => f.range)) * 1.03;
    const needY = Math.max(...shown.map((f) => f.maxHeight)) * 1.12;
    for (const zoom of ZOOMS) {
      const scale = drawW / zoom;
      if (needX <= zoom && needY * scale <= drawH) return { zoom, scale };
    }
    const zoom = ZOOMS[ZOOMS.length - 1];
    return { zoom, scale: Math.min(drawW / zoom, drawH / needY) };
  }

  function layout() {
    stage.replaceChildren();
    const narrow = width < 520;
    const height = narrow ? 300 : 380;
    set(stage, { viewBox: `0 0 ${width} ${height}`, height });

    const left = narrow ? 40 : 48; // room for the height labels
    const platform = narrow ? 22 : 30; // the launcher's stand, left of x = 0
    const right = 14;
    const top = 12;
    const bottom = 46;
    const drawW = width - left - platform - right;
    const drawH = height - top - bottom;
    const { zoom, scale } = chooseZoom(drawW, drawH);
    const originX = left + platform;
    const groundY = height - bottom;
    const sx = (x: number) => originX + x * scale;
    const sy = (y: number) => groundY - y * scale;
    view = { sx, sy, scale, zoom };

    // Grid every few meters, with labels along the ground and up the side.
    const step = zoom <= 12 ? 2 : zoom <= 30 ? 5 : zoom <= 60 ? 10 : 20;
    const grid = svg('g', { class: 'grid' }, stage);
    let lines = '';
    const maxY = drawH / scale;
    for (let x = 0; x <= zoom + 1e-9; x += step) lines += `M${sx(x)} ${sy(0)} L${sx(x)} ${top} `;
    for (let y = step; y <= maxY; y += step) lines += `M${left} ${sy(y)} L${width - right} ${sy(y)} `;
    svg('path', { d: lines }, grid);
    for (let x = 0; x <= zoom + 1e-9; x += step) {
      label(stage, sx(x), groundY + 20, String(x), { class: 'tick-label', 'text-anchor': 'middle' });
    }
    for (let y = 0; y <= maxY; y += step) {
      label(stage, left - 6, sy(y) + 5, String(y), { class: 'tick-label', 'text-anchor': 'end' });
    }
    label(stage, width - right, groundY + 40, 'x (m)', { class: 'axis-label', 'text-anchor': 'end' });
    label(stage, left - 6, top + 4, 'y (m)', { class: 'axis-label', 'text-anchor': 'end', 'dominant-baseline': 'hanging' });

    // Ground and the launcher's stand.
    const drawn = svg('g', { class: 'drawn' }, stage);
    svg('path', { d: `M${left} ${groundY} L${width - right} ${groundY}`, 'stroke-width': 3 }, drawn);
    svg('path', { d: `M${left} ${sy(0)} L${left} ${top}`, 'stroke-width': 1.5 }, drawn);
    if (launch.height > 0) {
      svg(
        'path',
        { d: `M${originX - platform + 4} ${groundY} L${originX - platform + 4} ${sy(launch.height)} L${originX} ${sy(launch.height)} L${originX} ${groundY}`, 'stroke-width': 2.5 },
        drawn,
      );
    }

    const historyGroup = svg('g', { class: 'history' }, stage);
    const ahead = svg('path', { class: 'curve ahead v' }, stage);
    const trace = svg('path', { class: 'curve x' }, stage);
    const dots = svg('g', { class: 'strobe' }, stage);
    const barrel = svg('path', { class: 'barrel' }, stage);
    const marks = svg('g', { class: 'marks' }, stage);
    const shadows = svg('g', { class: 'shadows' }, stage);
    const drop = svg('circle', { r: 7, class: 'drop-ball' }, stage);
    const ball = svg('circle', { r: 7, class: 'ball' }, stage);
    const vx = svg('path', { class: 'v-arrow part', 'stroke-width': 2.2 }, stage);
    const vy = svg('path', { class: 'v-arrow part', 'stroke-width': 2.2 }, stage);
    const v = svg('path', { class: 'v-arrow', 'stroke-width': 3.2 }, stage);
    const a = svg('path', { class: 'a-arrow', 'stroke-width': 3 }, stage);
    const vText = label(stage, 0, 0, 'v', { class: 'v-label' });
    const vxText = subLabel(stage, 0, 0, ['v', 'x'], { class: 'v-label small' });
    const vyText = subLabel(stage, 0, 0, ['v', 'y'], { class: 'v-label small' });
    const aText = label(stage, 0, 0, 'g', { class: 'a-label' });
    parts = { history: historyGroup, ahead, trace, dots, barrel, marks, shadows, drop, ball, v, vx, vy, a, vText, vxText, vyText, aText };
  }

  function pathOf(f: Flight, from: number, to: number) {
    if (to <= from) return '';
    const points: Point[] = [];
    const steps = 90;
    for (let i = 0; i <= steps; i++) {
      const s = from + ((to - from) * i) / steps;
      points.push([view.sx(f.x(s)), view.sy(Math.max(f.y(s), 0))]);
    }
    return linePath(points);
  }

  function draw() {
    const { sx, sy } = view;
    const f = path;
    const x = f.x(t);
    const y = Math.max(f.y(t), 0);
    const vy = f.vy(t);
    const bx = sx(x);
    const by = sy(y);

    // Earlier launches, faint, each labeled with its angle.
    parts.history.replaceChildren();
    if (toggles.keep.checked) {
      for (const old of history) {
        const of = flight(old);
        svg('path', { d: pathOf(of, 0, of.time) }, parts.history);
        const peak = Math.min(Math.max(of.top, 0), of.time);
        label(parts.history, sx(of.x(peak)), sy(of.y(peak)) - 8, `${old.angle}°, ${old.speed} m/s`, {
          'text-anchor': 'middle',
          class: 'halo',
        });
      }
    }

    set(parts.ahead, { d: pathOf(f, t, f.time) });
    set(parts.trace, { d: pathOf(f, 0, t) });

    // Launcher barrel, pointing along the launch angle.
    const rad = (launch.angle * Math.PI) / 180;
    const ox = sx(0);
    const oy = sy(launch.height);
    set(parts.barrel, { d: `M${ox} ${oy} L${ox + 24 * Math.cos(rad)} ${oy - 24 * Math.sin(rad)}` });

    // Strobe: where the ball was every half second.
    parts.dots.replaceChildren();
    if (toggles.dots.checked) {
      for (let s = DOT_EVERY; s < t - 1e-9; s += DOT_EVERY) {
        svg('circle', { cx: sx(f.x(s)), cy: sy(f.y(s)), r: 4.5 }, parts.dots);
      }
    }

    // The top of the flight and the landing point, once the ball gets there.
    parts.marks.replaceChildren();
    if (f.top > 0 && t >= f.top - 1e-6 && f.top < f.time) {
      const tx = sx(f.x(f.top));
      const ty = sy(f.maxHeight);
      svg('path', { d: `M${tx} ${ty} L${tx} ${sy(0)}`, class: 'mark-line' }, parts.marks);
      subLabel(parts.marks, tx, ty - 14, ['top: v', 'y', ` = 0, height ${fmt(f.maxHeight)} m`], {
        'text-anchor': 'middle',
        class: 'halo',
      });
    }
    if (t >= f.time - 1e-6 && f.time > 0) {
      const lx = sx(f.range);
      const anchor = lx > width - 120 ? 'end' : 'middle';
      label(parts.marks, lx, sy(0) - 14, `lands at x = ${fmt(f.range)} m`, { 'text-anchor': anchor, class: 'halo' });
    }

    // Shadows: the ball's x on the ground and its y up the side. One moves
    // steadily; the other rises and falls like a ball thrown straight up.
    parts.shadows.replaceChildren();
    if (toggles.shadows.checked) {
      const left = sx(0) - (width < 520 ? 22 : 30);
      svg('circle', { cx: bx, cy: sy(0), r: 5, class: 'shadow-x' }, parts.shadows);
      svg('circle', { cx: left, cy: by, r: 5, class: 'shadow-y' }, parts.shadows);
      svg('path', { d: `M${bx} ${by} L${bx} ${sy(0)} M${bx} ${by} L${left} ${by}`, class: 'shadow-line' }, parts.shadows);
    }

    // A second ball dropped from the launcher at the same moment.
    if (toggles.drop.checked && launch.height > 0) {
      const dropY = Math.max(launch.height - 0.5 * G * t * t, 0);
      set(parts.drop, { cx: sx(0), cy: sy(dropY), visibility: 'visible' });
    } else {
      set(parts.drop, { visibility: 'hidden' });
    }

    set(parts.ball, { cx: bx, cy: by });

    // Velocity and its parts, drawn from the ball; acceleration is always g, straight down.
    const flying = t < f.time - 1e-6 || f.time === 0;
    const showArrows = flying && f.time > 0;
    const ex = bx + f.vx * V_SCALE;
    const ey = by - vy * V_SCALE;
    set(parts.v, { d: showArrows ? arrowPath(bx, by, ex, ey) : '' });
    set(parts.vText, { x: ex + 6, y: ey + (vy > 0 ? -2 : 14), visibility: showArrows ? 'visible' : 'hidden' });
    const showParts = showArrows && toggles.parts.checked;
    set(parts.vx, { d: showParts ? arrowPath(bx, by, ex, by, 8) : '' });
    set(parts.vy, { d: showParts ? arrowPath(bx, by, bx, ey, 8) : '' });
    set(parts.vxText, { x: ex + 4, y: by + 16, visibility: showParts && Math.abs(f.vx) > 1 ? 'visible' : 'hidden' });
    set(parts.vyText, { x: bx + 6, y: ey + (vy > 0 ? 14 : 4), visibility: showParts && Math.abs(vy) * V_SCALE > 22 ? 'visible' : 'hidden' });
    // g is drawn just left of the ball, so it doesn't hide v_y when the ball falls.
    const aX = bx - 15;
    const aEnd = by + G * A_SCALE;
    set(parts.a, { d: showArrows ? arrowPath(aX, by, aX, aEnd) : '' });
    set(parts.aText, { x: aX - 16, y: aEnd, visibility: showArrows ? 'visible' : 'hidden' });

    // Numbers.
    out('t').textContent = `${fmt(t, 2)} s`;
    out('x').textContent = `${fmt(x)} m`;
    out('y').textContent = `${fmt(y)} m`;
    out('vx').textContent = `${fmt(f.vx)} m/s`;
    out('vy').textContent = `${fmt(flying ? vy : 0)} m/s`;
    out('speed').textContent = `${fmt(flying ? Math.hypot(f.vx, vy) : 0)} m/s`;
    summary.textContent =
      f.time > 0
        ? `In the air ${fmt(f.time, 2)} s · lands ${fmt(f.range)} m away · highest point ${fmt(f.maxHeight)} m`
        : 'The ball never leaves the ground: raise the angle or the launcher.';
    status.innerHTML = describe(f, vy);
    scrubber.max = f.time.toFixed(2);
    scrubber.value = t.toFixed(2);
  }

  // Status lines are written as HTML so v_x and v_y get real subscripts.
  function describe(f: Flight, vy: number) {
    const VX = '<i>v</i><sub>x</sub>';
    const VY = '<i>v</i><sub>y</sub>';
    const sideways = `${VX} stays ${fmt(f.vx)} m/s the whole time`;
    if (f.time === 0) return 'Raise the angle or the launcher so the ball can fly.';
    if (t === 0) return `Ready: ${VX} = ${fmt(f.vx)} m/s and ${VY} = ${fmt(f.vy0)} m/s at launch. Press Launch.`;
    if (t >= f.time - 1e-6) return `Landed ${fmt(f.range)} m away after ${fmt(f.time, 2)} s.`;
    if (Math.abs(vy) < 0.25) return `At the top: ${VY} is 0 for an instant, but the ball still moves sideways at ${fmt(f.vx)} m/s.`;
    if (vy > 0) return `Going up: ${VY} shrinks by 9.8 m/s every second, while ${sideways}.`;
    return `Coming down: ${VY} grows downward by 9.8 m/s every second, while ${sideways}.`;
  }

  // ---- Controls ------------------------------------------------------------

  const clock = makeClock(
    (dt) => {
      t = Math.min(t + dt * speed, path.time);
      draw();
      return t < path.time;
    },
    () => {
      playButton.textContent = t >= path.time ? '▶ Launch again' : '▶ Launch';
      playButton.setAttribute('aria-pressed', 'false');
    },
  );

  const remember = () => {
    if (!toggles.keep.checked) return;
    const same = (l: Launch) => l.speed === launch.speed && l.angle === launch.angle && l.height === launch.height;
    if (!history.some(same)) history = [...history, { ...launch }].slice(-5);
  };

  playButton.addEventListener('click', () => {
    if (clock.running) {
      clock.stop();
      return;
    }
    if (t >= path.time - 1e-6) t = 0;
    if (path.time === 0) return;
    playButton.textContent = '❚❚ Pause';
    playButton.setAttribute('aria-pressed', 'true');
    clock.start();
  });

  resetButton.addEventListener('click', () => {
    clock.stop();
    t = 0;
    playButton.textContent = '▶ Launch';
    draw();
  });

  speedButton.addEventListener('click', () => {
    speed = speed === 1 ? 0.5 : speed === 0.5 ? 0.25 : 1;
    speedButton.textContent = speed === 1 ? 'Speed 1×' : speed === 0.5 ? 'Speed ½×' : 'Speed ¼×';
  });

  clearButton.addEventListener('click', () => {
    history = [];
    layout();
    draw();
  });

  scrubber.addEventListener('input', () => {
    clock.stop();
    t = Math.min(Number(scrubber.value), path.time);
    draw();
  });

  const changed = () => {
    // The launch that was on screen stays as a faint path to compare with.
    if (t > 0) remember();
    clock.stop();
    launch = read();
    path = flight(launch);
    t = 0;
    playButton.textContent = '▶ Launch';
    layout();
    draw();
  };

  for (const slider of Object.values(sliders)) {
    slider.input.addEventListener('input', () => {
      slider.show();
      changed();
    });
  }
  for (const [name, box] of Object.entries(toggles)) {
    box.addEventListener('change', () => {
      if (name === 'keep') {
        if (!box.checked) history = [];
        layout();
      }
      draw();
    });
  }

  root.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((button) => {
    button.addEventListener('click', () => {
      const [speedValue, angleValue, heightValue] = button.dataset.preset!.split(',').map(Number);
      if (t > 0) remember();
      sliders.speed.value = speedValue;
      sliders.angle.value = angleValue;
      sliders.height.value = heightValue;
      t = 0;
      launch = read();
      path = flight(launch);
      clock.stop();
      layout();
      playButton.click();
    });
  });

  onResize(stage.parentElement!, (w) => {
    width = w;
    layout();
    draw();
  });
}
