// "Boat crossing a river": relative motion and reference frames.
// The markup is in src/components/visuals/RiverCrossing.astro, and the 3D scene
// is src/scripts/visuals/river3d.ts.
//
// The boat's velocity relative to the shore is its velocity relative to the
// water plus the water's velocity relative to the shore:
//   v(boat, shore) = v(boat, water) + v(water, shore)

import { RiverScene, WIDTH, type Crossing, type Solution } from './river3d';
import { fmt, makeClock, readSlider, snap } from './svg';

/** A crossing never takes longer than this many seconds on screen; slow ones play sped up. */
const LONGEST_PLAY = 8;

function solve(c: Crossing): Solution & { groundSpeed: number } {
  const rad = (c.heading * Math.PI) / 180;
  // Heading is measured from straight across; positive is aimed upstream (−x).
  const bwx = -c.boat * Math.sin(rad);
  const bwy = c.boat * Math.cos(rad);
  const bgx = bwx + c.current;
  const time = WIDTH / bwy;
  return { bwx, bwy, bgx, time, drift: bgx * time, groundSpeed: Math.hypot(bgx, bwy) };
}

export function setUpRiverCrossing(root: HTMLElement) {
  const stageBox = root.querySelector<HTMLElement>('[data-stage]')!;
  const playButton = root.querySelector<HTMLButtonElement>('[data-play]')!;
  const resetButton = root.querySelector<HTMLButtonElement>('[data-reset]')!;
  const scrubber = root.querySelector<HTMLInputElement>('[data-scrub]')!;
  const status = root.querySelector<HTMLElement>('[data-status]')!;
  const timeLabel = root.querySelector<HTMLElement>('[data-time-label]')!;
  const speedLabel = root.querySelector<HTMLElement>('[data-speed-label]')!;
  const legend = root.querySelector<HTMLElement>('[data-legend]')!;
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
  let frame: 'shore' | 'water' = 'shore';

  const scene = new RiverScene(stageBox, {
    grab: () => {
      clock.stop();
      t = 0;
    },
    steer: (speed, heading) => {
      sliders.boat.value = snap(speed, sliders.boat.input);
      sliders.heading.value = snap(heading, sliders.heading.input);
      changed(false);
    },
    current: (speed) => {
      sliders.current.value = snap(speed, sliders.current.input);
      changed(false);
    },
    release: () => scene.layout(state(), true),
  });

  const state = () => ({ t, crossing, s, frame, vectors: showVectors.checked });

  function draw() {
    scene.update(state());
    const rate = playRate();
    timeLabel.textContent = rate > 1.05 ? `time (sped up ${fmt(rate)}×)` : 'time';
    out('t').textContent = `${fmt(t)} s`;
    out('time').textContent = `${fmt(s.time)} s`;
    out('drift').textContent = `${fmt(Math.abs(s.drift))} m`;
    out('speed').textContent = `${fmt(frame === 'shore' ? s.groundSpeed : crossing.boat)} m/s`;
    speedLabel.textContent = frame === 'shore' ? 'speed seen from shore' : 'speed seen from water';
    root.querySelectorAll<HTMLElement>('[data-shore-only]').forEach((item) => (item.hidden = frame !== 'shore'));
    legend.hidden = !showVectors.checked;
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

  /** New boat or river settings. `refit` moves the camera to show the whole crossing. */
  const changed = (refit: boolean) => {
    crossing = read();
    s = solve(crossing);
    t = Math.min(t, s.time);
    if (refit) scene.layout(state(), true);
    draw();
  };

  for (const slider of Object.values(sliders)) {
    slider.input.addEventListener('input', () => {
      slider.show();
      changed(false);
    });
    slider.input.addEventListener('change', () => scene.layout(state(), true));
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
      changed(true);
      playButton.click();
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((button) => {
    button.addEventListener('click', () => {
      scene.view(button.dataset.view === 'above' ? 'above' : '3d');
      root.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
    });
  });

  scene.stage.onResize(() => scene.layout(state(), false));
  scene.layout(state(), false);
  draw();
}
