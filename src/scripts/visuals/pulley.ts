// "Two blocks and a pulley": systems, tension, Newton's second and third laws.
// The markup is in src/components/visuals/Pulley.astro and the 3D scene is
// pulley3d.ts.
//
// Block 1 (mass M) is on a table with friction coefficient μ; block 2 (mass m)
// hangs from a string over a pulley. Taking both blocks as one system, the
// tension is internal and cancels:
//   (M + m) a = m g − μ M g        (if m g > μ M g; otherwise nothing moves)
//   T = m (g − a)                   (from block 2 alone)

import { FreeBodyDiagram } from './fbd';
import { PulleyScene, maxTravel, type PulleyState, type Who } from './pulley3d';
import { Plot, fmt, label, linePath, makeClock, onResize, readSlider, set, svg, type Point } from './svg';

const G = 9.8;

interface Motion {
  total1: number;
  total2: number;
  a: number;
  tension: number;
  friction: number;
  kind: 'static' | 'kinetic' | 'none';
}

function solve(total1: number, total2: number, mu: number): Motion {
  const pull = total2 * G;
  const grip = mu * total1 * G;
  if (pull <= grip + 1e-9) {
    // Static friction holds everything still: it balances the hanging weight.
    return { total1, total2, a: 0, tension: pull, friction: pull, kind: 'static' };
  }
  const a = (pull - grip) / (total1 + total2);
  return { total1, total2, a, tension: total2 * (G - a), friction: grip, kind: grip > 0 ? 'kinetic' : 'none' };
}

export function setUpPulley(root: HTMLElement) {
  const stageBox = root.querySelector<HTMLElement>('[data-stage]')!;
  const playButton = root.querySelector<HTMLButtonElement>('[data-play]')!;
  const resetButton = root.querySelector<HTMLButtonElement>('[data-reset]')!;
  const speedButton = root.querySelector<HTMLButtonElement>('[data-speed]')!;
  const status = root.querySelector<HTMLElement>('[data-status]')!;
  const law = root.querySelector<HTMLElement>('[data-law]')!;
  const out = (name: string) => root.querySelector<HTMLElement>(`[data-out="${name}"]`)!;
  const panels = {
    one: root.querySelector<HTMLElement>('[data-fbd="one"]')!,
    two: root.querySelector<HTMLElement>('[data-fbd="two"]')!,
  };
  const fbd1 = new FreeBodyDiagram(panels.one);
  const fbd2 = new FreeBodyDiagram(panels.two);
  const graphSvg = root.querySelector<SVGSVGElement>('[data-graph]')!;
  const fbdNote = root.querySelector<HTMLElement>('[data-fbd-of]')!;
  const partnersBox = root.querySelector<HTMLInputElement>('input[name="show-partners"]')!;

  const sliders = {
    m1: readSlider(root, 'm1'),
    m2: readSlider(root, 'm2'),
    mu: readSlider(root, 'mu'),
  };
  const who = (): Who => (root.querySelector<HTMLInputElement>('input[name="system"]:checked')?.value as Who) ?? 'both';

  let t = 0;
  let speed = 1;
  let motion: Motion;

  function current() {
    const total1 = sliders.m1.value + scene.weights.massOn('one');
    const total2 = sliders.m2.value + scene.weights.massOn('two');
    return solve(total1, total2, sliders.mu.value);
  }

  const travel = () => maxTravel(sliders.m2.value);
  const distance = () => Math.min(0.5 * motion.a * t * t, travel());
  const endTime = () => (motion.a > 0 ? Math.sqrt((2 * travel()) / motion.a) : 0);
  const finished = () => motion.a > 0 && t >= endTime() - 1e-9;

  const scene: PulleyScene = new PulleyScene(stageBox, {
    grab: () => {
      clock.stop();
      t = 0;
    },
    weights: () => changed(),
    release: () => {},
  });

  function changed() {
    clock.stop();
    t = 0;
    motion = current();
    playButton.textContent = '▶ Release';
    draw();
  }

  function draw() {
    motion = current();
    const d = distance();
    const moving = t > 0 && !finished();
    const v = finished() ? motion.a * endTime() : motion.a * t;
    const state: PulleyState = {
      d,
      m1: sliders.m1.value,
      m2: sliders.m2.value,
      total1: motion.total1,
      total2: motion.total2,
      tension: motion.tension,
      friction: motion.friction,
      frictionKind: motion.kind,
      who: who(),
      partners: partnersBox.checked,
    };
    scene.update(state);
    drawFbds(state);
    drawGraph();

    out('accel').textContent = `${fmt(motion.a, 2)} m/s²`;
    out('tension').textContent = `${fmt(state.tension)} N`;
    out('friction').innerHTML = `${fmt(state.friction)} N <small>${state.frictionKind === 'none' ? '' : state.frictionKind}</small>`;
    out('speed').textContent = `${fmt(v, 2)} m/s`;
    out('m1').textContent = `${fmt(motion.total1)} kg`;
    out('m2').textContent = `${fmt(motion.total2)} kg`;
    status.innerHTML = describe(moving, v);
  }

  const T = '<i>F</i><sub>T</sub>';
  function describe(moving: boolean, v: number) {
    const m = motion;
    const hanging = fmt(m.total2 * G);
    if (m.a === 0) {
      return `Nothing moves: the hanging block pulls with ${hanging} N, and static friction on block 1 can give up to ${fmt(sliders.mu.value * m.total1 * G)} N. Static friction gives exactly ${hanging} N, and ${T} = ${hanging} N.`;
    }
    if (finished()) {
      return `The hanging block reached the floor after ${fmt(endTime(), 2)} s, moving at ${fmt(m.a * endTime(), 2)} m/s. Press Reset, or change something, to go again.`;
    }
    if (!moving) {
      return `Held still. When you let go, both blocks will speed up at ${fmt(m.a, 2)} m/s². Notice ${T} = ${fmt(m.tension)} N, less than the hanging block's weight, ${hanging} N.`;
    }
    return `Both blocks speed up together at ${fmt(m.a, 2)} m/s², now ${fmt(v, 2)} m/s. ${T} is ${fmt(m.tension)} N: less than the hanging weight (${hanging} N), or the hanging block couldn't speed up downward.`;
  }

  function drawFbds(st: PulleyState) {
    const W1 = st.total1 * G;
    const W2 = st.total2 * G;
    const both = st.who === 'both';
    const max = Math.max(W1, W2, 1);
    const a = motion.a;
    fbdNote.textContent = finished() ? 'just before the hanging block lands' : t > 0 ? 'right now' : 'the moment you let go';
    fbd1.draw(
      [
        { kind: 'gravity', symbol: ['F', 'g1'], name: 'gravity', x: 0, y: -W1 },
        { kind: 'normal', symbol: ['F', 'N'], name: 'from the table', x: 0, y: W1 },
        ...(st.tension > 0.05 ? [{ kind: 'pull' as const, symbol: ['F', 'T'], name: 'string', x: st.tension, y: 0, internal: both }] : []),
        ...(st.friction > 0.05
          ? [{ kind: 'friction' as const, symbol: ['f', st.frictionKind === 'kinetic' ? 'k' : 's'], name: `${st.frictionKind} friction`, x: -st.friction, y: 0 }]
          : []),
      ],
      { maxForce: max, net: { x: st.total1 * a, y: 0, words: 'to the right' } },
    );
    fbd2.draw(
      [
        { kind: 'gravity', symbol: ['F', 'g2'], name: 'gravity', x: 0, y: -W2 },
        ...(st.tension > 0.05 ? [{ kind: 'pull' as const, symbol: ['F', 'T'], name: 'string', x: 0, y: st.tension, internal: both }] : []),
      ],
      { maxForce: max, net: { x: 0, y: -st.total2 * a, words: 'down' } },
    );
    panels.one.classList.toggle('outside', st.who === 'two');
    panels.two.classList.toggle('outside', st.who === 'one');

    const M = fmt(st.total1);
    const m = fmt(st.total2);
    const f = fmt(st.friction);
    if (both) {
      law.innerHTML =
        motion.a > 0
          ? `<b>Both blocks as one system:</b> the string pulls block 1 forward and block 2 back with the same ${T}, so it cancels (dashed). (<i>m</i><sub>1</sub> + <i>m</i><sub>2</sub>)<i>a</i> = <i>m</i><sub>2</sub><i>g</i> − <i>f</i>: (${M} + ${m}) <i>a</i> = ${fmt(st.total2 * G)} − ${f}, so <i>a</i> = ${fmt(motion.a, 2)} m/s².`
          : `<b>Both blocks as one system:</b> the outside forces along the string, <i>m</i><sub>2</sub><i>g</i> = ${fmt(st.total2 * G)} N and friction ${f} N, balance, so <i>a</i> = 0.`;
    } else if (st.who === 'one') {
      law.innerHTML = `<b>Block 1 alone:</b> ${T} − <i>f</i> = <i>m</i><sub>1</sub><i>a</i>: ${fmt(st.tension)} − ${f} = ${M} × ${fmt(a, 2)}. Up and down, <i>F</i><sub>N</sub> = <i>F</i><sub>g1</sub>.`;
    } else {
      law.innerHTML = `<b>The hanging block alone:</b> <i>F</i><sub>g2</sub> − ${T} = <i>m</i><sub>2</sub><i>a</i>: ${fmt(st.total2 * G)} − ${fmt(st.tension)} = ${m} × ${fmt(a, 2)}.`;
    }
  }

  // ---- The graph: tension against the hanging mass ----------------------------

  let graphWidth = 0;
  const MAX_M = 8;
  function drawGraph() {
    if (!graphWidth) return;
    const width = graphWidth;
    const narrow = width < 460;
    const height = narrow ? 220 : 240;
    graphSvg.replaceChildren();
    set(graphSvg, { viewBox: `0 0 ${width} ${height}`, height });
    const left = 46;
    const right = 14;
    const top = 30;
    const bottom = height - 44;
    const M = motion.total1;
    const mu = sliders.mu.value;
    const hi = Math.ceil((MAX_M * G) / 20) * 20;
    const plot = new Plot(left, top, width - left - right, bottom - top, 0, MAX_M, 0, hi);

    let lines = '';
    for (let m = 0; m <= MAX_M; m += 1) lines += `M${plot.px(m)} ${top} L${plot.px(m)} ${bottom} `;
    for (let y = 0; y <= hi; y += 20) lines += `M${left} ${plot.py(y)} L${left + plot.w} ${plot.py(y)} `;
    svg('path', { d: lines }, svg('g', { class: 'grid' }, graphSvg));
    svg('rect', { x: left, y: top, width: plot.w, height: plot.h, class: 'frame' }, graphSvg);
    for (let y = 0; y <= hi; y += narrow ? 40 : 20) label(graphSvg, left - 7, plot.py(y) + 5, String(y), { class: 'tick-label', 'text-anchor': 'end' });
    for (let m = 0; m <= MAX_M; m += narrow ? 2 : 1) label(graphSvg, plot.px(m), bottom + 20, String(m), { class: 'tick-label', 'text-anchor': 'middle' });
    label(graphSvg, left + plot.w, bottom + 38, 'hanging mass m₂ (kg)', { class: 'axis-label', 'text-anchor': 'end' });
    label(graphSvg, left, top - 10, 'force (N)', { class: 'panel-title' });

    const points = (f: (m: number) => number) => {
      const pts: Point[] = [];
      for (let i = 0; i <= 160; i++) {
        const m = (MAX_M * i) / 160;
        pts.push([plot.px(m), plot.py(f(m))]);
      }
      return linePath(pts);
    };
    svg('path', { d: points((m) => m * G), class: 'curve gravity weight-line' }, graphSvg);
    svg('path', { d: points((m) => solve(M, m, mu).tension), class: 'curve pull' }, graphSvg);
    // Where it starts to move.
    const start = mu * M;
    if (start > 0 && start < MAX_M) {
      const x = plot.px(start);
      svg('path', { d: `M${x} ${top} L${x} ${bottom}`, class: 'slip-line' }, graphSvg);
      label(graphSvg, x + 6, top + 18, `moves past ${fmt(start)} kg`, { class: 'slip-label' });
    }
    const m2 = motion.total2;
    if (m2 <= MAX_M) {
      svg('circle', { cx: plot.px(m2), cy: plot.py(motion.tension), r: 6, class: 'graph-dot pull-dot' }, graphSvg);
      svg('circle', { cx: plot.px(m2), cy: plot.py(m2 * G), r: 4, class: 'graph-dot weight-dot' }, graphSvg);
    }
  }
  onResize(graphSvg.parentElement!, (width) => {
    graphWidth = width;
    draw();
  });

  // ---- Controls ------------------------------------------------------------

  const clock = makeClock(
    (dt) => {
      t += dt * speed;
      if (finished()) t = endTime();
      draw();
      return !finished();
    },
    () => {
      playButton.textContent = finished() ? '▶ Again' : t > 0 ? '▶ Continue' : '▶ Release';
      playButton.setAttribute('aria-pressed', 'false');
    },
  );

  playButton.addEventListener('click', () => {
    if (clock.running) {
      clock.stop();
      return;
    }
    if (finished()) t = 0;
    if (motion.a === 0) {
      draw();
      return;
    }
    playButton.textContent = '❚❚ Pause';
    playButton.setAttribute('aria-pressed', 'true');
    clock.start();
  });

  resetButton.addEventListener('click', () => changed());

  speedButton.addEventListener('click', () => {
    speed = speed === 1 ? 0.5 : speed === 0.5 ? 0.25 : 1;
    speedButton.textContent = speed === 1 ? 'Speed 1×' : speed === 0.5 ? 'Speed ½×' : 'Speed ¼×';
  });

  for (const slider of Object.values(sliders)) {
    slider.input.addEventListener('input', () => {
      slider.show();
      changed();
    });
  }
  root.querySelectorAll<HTMLInputElement>('input[name="system"]').forEach((input) => input.addEventListener('change', draw));
  partnersBox.addEventListener('change', draw);

  root.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((button) => {
    button.addEventListener('click', () => {
      const [m1, m2, mu] = button.dataset.preset!.split(',').map(Number);
      scene.weights.clear();
      sliders.m1.value = m1;
      sliders.m2.value = m2;
      sliders.mu.value = mu;
      changed();
      if (motion.a > 0) playButton.click();
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((button) => {
    button.addEventListener('click', () => {
      scene.view(button.dataset.view === 'side' ? 'side' : '3d');
      root.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
    });
  });

  scene.frame(false);
  scene.stage.onResize(() => scene.frame(false));
  changed();
}
