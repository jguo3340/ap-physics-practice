// "Projectile launcher": a ball launched at any speed, angle, and height, with
// its velocity split into sideways and up-and-down parts.
// The markup is in src/components/visuals/Projectile.astro, and the 3D scene is
// src/scripts/visuals/projectile3d.ts.
//
// With no air resistance the two directions don't affect each other:
//   x = v0x t                (constant velocity sideways)
//   y = h + v0y t − ½ g t²   (constant acceleration g downward)

import { ProjectileScene, type Flight, type Launch } from './projectile3d';
import { fmt, makeClock, readSlider, snap } from './svg';

const G = 9.8;

function flight(l: Launch): Flight {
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

export function setUpProjectile(root: HTMLElement) {
  const stageBox = root.querySelector<HTMLElement>('[data-stage]')!;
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
  let path = flight(launch);
  let t = 0;
  let speed = 1;
  /** Earlier launches, kept faintly for comparison. */
  let history: Launch[] = [];

  const scene = new ProjectileScene(stageBox, {
    grab: () => {
      if (t > 0) remember();
      clock.stop();
      t = 0;
      root.classList.add('is-dragging');
    },
    aim: (speedValue, angle) => {
      sliders.speed.value = snap(speedValue, sliders.speed.input);
      sliders.angle.value = snap(angle, sliders.angle.input);
      changed(false);
    },
    height: (h) => {
      sliders.height.value = snap(h, sliders.height.input);
      changed(false);
    },
    release: () => {
      root.classList.remove('is-dragging');
      scene.layout(state(), true);
    },
  });

  const state = () => ({
    t,
    launch,
    flight: path,
    history: toggles.keep.checked ? history.map((l) => ({ launch: l, flight: flight(l) })) : [],
    show: {
      parts: toggles.parts.checked,
      dots: toggles.dots.checked,
      shadows: toggles.shadows.checked,
      drop: toggles.drop.checked,
    },
  });

  function draw() {
    const f = path;
    const moving = f.time > 0 && t < f.time - 1e-6;
    const vy = f.vy(t);
    scene.update(state());

    out('t').textContent = `${fmt(t, 2)} s`;
    out('x').textContent = `${fmt(f.x(t))} m`;
    out('y').textContent = `${fmt(Math.max(f.y(t), 0))} m`;
    out('vx').textContent = `${fmt(moving ? f.vx : 0)} m/s`;
    out('vy').textContent = `${fmt(moving ? vy : 0)} m/s`;
    out('speed').textContent = `${fmt(moving ? Math.hypot(f.vx, vy) : 0)} m/s`;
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
    if (t === 0) {
      return `Ready: ${VX} = ${fmt(f.vx)} m/s and ${VY} = ${fmt(f.vy0)} m/s at launch. Drag the arrow tip to aim, then press Launch.`;
    }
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

  /** Keeps the launch that was just flown, to compare with the next one. */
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
    scene.layout(state(), true);
    draw();
  });

  scrubber.addEventListener('input', () => {
    clock.stop();
    t = Math.min(Number(scrubber.value), path.time);
    draw();
  });

  /** A new launch was chosen. `refit` moves the camera to show all of it (not while dragging). */
  const changed = (refit: boolean) => {
    // The launch that was on screen stays as a faint path to compare with.
    if (t > 0) remember();
    clock.stop();
    launch = read();
    path = flight(launch);
    t = 0;
    playButton.textContent = '▶ Launch';
    if (refit) scene.layout(state(), true);
    draw();
  };

  for (const slider of Object.values(sliders)) {
    slider.input.addEventListener('input', () => {
      slider.show();
      changed(false);
    });
    // Move the camera once the slider is let go.
    slider.input.addEventListener('change', () => scene.layout(state(), true));
  }
  for (const [name, box] of Object.entries(toggles)) {
    box.addEventListener('change', () => {
      if (name === 'keep') {
        if (!box.checked) history = [];
        scene.layout(state(), true);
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
      scene.layout(state(), true);
      playButton.click();
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((button) => {
    button.addEventListener('click', () => {
      scene.view(button.dataset.view === 'side' ? 'side' : '3d');
      root.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
    });
  });

  scene.stage.onResize(() => scene.layout(state(), false));
  scene.layout(state(), false);
  draw();
}
