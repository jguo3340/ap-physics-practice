// The 3D scene for "Projectile launcher": a cannon on a tower, a measuring
// board behind the flight, and the ball with its velocity arrows.
// Drag the tip of the launch arrow to aim (angle and speed), and drag the grip on
// the tower to raise or lower it. src/scripts/visuals/projectile.ts runs the physics.

import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Arrow3D, Stage3D, THREE, fmt, makeGrip } from './scene3d';
import type { Line2 } from 'three/addons/lines/Line2.js';
import type { LineMaterial } from 'three/addons/lines/LineMaterial.js';

const G = 9.8;
const WALL_Z = -3;

export interface Launch {
  speed: number;
  angle: number;
  height: number;
}

export interface Flight {
  vx: number;
  vy0: number;
  time: number;
  range: number;
  top: number;
  maxHeight: number;
  x: (t: number) => number;
  y: (t: number) => number;
  vy: (t: number) => number;
}

export interface ProjectileState {
  t: number;
  launch: Launch;
  flight: Flight;
  history: { launch: Launch; flight: Flight }[];
  show: { parts: boolean; dots: boolean; shadows: boolean; drop: boolean };
}

export interface ProjectileDrag {
  grab: () => void;
  aim: (speed: number, angle: number) => void;
  height: (h: number) => void;
  release: () => void;
}

/** Nice view widths, in meters, so the measuring board's numbers stay round. */
const ZOOMS = [12, 16, 20, 25, 32, 40, 50, 65, 80, 100];

export class ProjectileScene {
  stage: Stage3D;
  private measure = new THREE.Group();
  private tower: THREE.Mesh;
  private cannon = new THREE.Group();
  private barrel = new THREE.Group();
  private ball: THREE.Mesh;
  private drop: THREE.Mesh;
  private aimGrip: THREE.Group;
  private heightGrip: THREE.Group;
  private heightLabel;
  private v: Arrow3D;
  private vx: Arrow3D;
  private vy: Arrow3D;
  private g: Arrow3D;
  private vLabel;
  private vxLabel;
  private vyLabel;
  private gLabel;
  private trail: Line2;
  private ahead: Line2;
  private oldPaths: Line2[] = [];
  private oldLabels: ReturnType<Stage3D['label']>[] = [];
  private ghosts: THREE.InstancedMesh;
  private shadowX: THREE.Mesh;
  private shadowY: THREE.Mesh;
  private guides: Line2;
  private pole: THREE.Mesh;
  private topLabel;
  private landLabel;
  /** Size of things that should look the same size at any zoom: 1 at a 40 m view. */
  private s = 1;
  /** Meters of arrow for each m/s of velocity. */
  private kv = 0.4;
  private state!: ProjectileState;

  constructor(container: HTMLElement, drag: ProjectileDrag) {
    const stage = new Stage3D(container, {
      height: (w) => (w < 520 ? 290 : 380),
      target: new THREE.Vector3(15, 5, 0),
      azimuth: -24,
      polar: 74,
      maxAzimuth: 60,
      minPolar: 35,
      maxPolar: 89,
    });
    this.stage = stage;
    const { scene } = stage;
    stage.setFog(120, 400);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(1000, 1000), stage.material('ground', { roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    scene.add(this.measure);

    // The tower and the cannon on it. The barrel points along +x before it's turned.
    this.tower = new THREE.Mesh(new RoundedBoxGeometry(1, 1, 1, 2, 0.04), stage.material('track', { roughness: 0.7 }));
    this.tower.castShadow = true;
    this.tower.receiveShadow = true;
    scene.add(this.tower);
    const dark = stage.material('body', { roughness: 0.45, metalness: 0.3 });
    const base = new THREE.Mesh(new THREE.SphereGeometry(0.55, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2), dark);
    base.castShadow = true;
    this.cannon.add(base);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.32, 2.1, 24), dark);
    tube.rotation.z = -Math.PI / 2;
    tube.position.x = 0.85;
    tube.castShadow = true;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.06, 10, 24), stage.material('accent', { roughness: 0.4 }));
    rim.rotation.y = Math.PI / 2;
    rim.position.x = 1.88;
    this.barrel.add(tube, rim);
    this.cannon.add(this.barrel);
    scene.add(this.cannon);

    this.ball = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), stage.material('highlight', { roughness: 0.3 }));
    this.ball.castShadow = true;
    scene.add(this.ball);
    this.drop = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), stage.material('muted', { roughness: 0.4 }));
    this.drop.castShadow = true;
    scene.add(this.drop);

    // Arrows: velocity and its parts in blue, g in red.
    const blue = stage.material('accent', { roughness: 0.35 });
    const paleBlue = stage.material('accent', { roughness: 0.35, transparent: true, opacity: 0.55 });
    this.v = new Arrow3D(blue, 0.09, 0.45);
    this.vx = new Arrow3D(paleBlue, 0.06, 0.35);
    this.vy = new Arrow3D(paleBlue, 0.06, 0.35);
    this.g = new Arrow3D(stage.material('highlight', { roughness: 0.35 }), 0.08, 0.4);
    scene.add(this.v.group, this.vx.group, this.vy.group, this.g.group);
    this.vLabel = stage.label('<i>v</i>', 'v big');
    this.vxLabel = stage.label('<i>v</i><sub>x</sub>', 'v');
    this.vyLabel = stage.label('<i>v</i><sub>y</sub>', 'v');
    this.gLabel = stage.label('<i>g</i>', 'a big');
    scene.add(this.vLabel, this.vxLabel, this.vyLabel, this.gLabel);

    // Paths: where it has been (solid), where it's going (dashed), and earlier launches.
    this.trail = stage.line('text', 3);
    this.ahead = stage.line('accent', 2, { dashed: true, dash: 0.6, gap: 0.5 });
    scene.add(this.trail, this.ahead);
    for (let i = 0; i < 5; i++) {
      const old = stage.line('muted', 2, { dashed: true, dash: 0.25, gap: 0.6 });
      const label = stage.label('', 'tick');
      this.oldPaths.push(old);
      this.oldLabels.push(label);
      scene.add(old, label);
    }
    this.ghosts = new THREE.InstancedMesh(
      new THREE.SphereGeometry(1, 16, 10),
      stage.material('highlight', { transparent: true, opacity: 0.3, roughness: 0.5 }),
      80,
    );
    this.ghosts.count = 0;
    scene.add(this.ghosts);

    // "Shadows": the ball's x on the ground and its y on a pole, in green.
    const green = stage.material('green', { roughness: 0.5 });
    this.shadowX = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.04, 28), green);
    this.shadowY = new THREE.Mesh(new THREE.TorusGeometry(1, 0.25, 10, 28), green);
    this.shadowY.rotation.x = Math.PI / 2;
    this.pole = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 12), stage.material('muted'));
    this.guides = stage.line('green', 1.5, { dashed: true, dash: 0.25, gap: 0.3 });
    scene.add(this.shadowX, this.shadowY, this.pole, this.guides);

    this.topLabel = stage.label('', 'note');
    this.landLabel = stage.label('', 'note');
    scene.add(this.topLabel, this.landLabel);

    // Grips: the tip of the launch arrow, and the top corner of the tower.
    this.aimGrip = makeGrip(stage, 0.3);
    this.heightGrip = makeGrip(stage, 0.3);
    this.heightLabel = stage.label('drag to raise', 'tick');
    scene.add(this.aimGrip, this.heightGrip, this.heightLabel);

    const flightPlane = () => new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    stage.addHandle({
      object: this.aimGrip,
      plane: flightPlane,
      hint: 'Drag to aim: the direction sets the angle, the length sets the speed',
      start: drag.grab,
      drag: (p) => {
        const dx = p.x;
        const dy = p.y - this.state.launch.height;
        const angle = THREE.MathUtils.radToDeg(Math.atan2(Math.max(dy, 0), Math.max(dx, 0.0001)));
        drag.aim(Math.hypot(dx, dy) / this.kv, angle);
      },
      end: drag.release,
    });
    stage.addHandle({
      object: this.heightGrip,
      plane: flightPlane,
      hint: 'Drag up or down to change the launch height',
      start: drag.grab,
      drag: (p) => drag.height(p.y),
      end: drag.release,
    });
  }

  view(name: '3d' | 'side') {
    if (name === 'side') this.stage.view(0, 89);
    else this.stage.view(-24, 74);
  }

  /** Picks the zoom, rebuilds the measuring board, and aims the camera at the whole flight. */
  layout(state: ProjectileState, animate: boolean) {
    const flights = [state.flight, ...state.history.map((h) => h.flight)];
    const needX = Math.max(...flights.map((f) => f.range), 6) * 1.04;
    const needY = Math.max(...flights.map((f) => f.maxHeight), 3);
    const aspect = this.stage.width / Math.max(this.stage.height, 1) || 2;
    // The view must fit the flight across, and its height at this screen's shape.
    const zoom = ZOOMS.find((z) => needX <= z && needY * 1.2 <= z / aspect) ?? Math.max(needX, needY * 1.2 * aspect);
    this.s = zoom / 40;
    this.kv = zoom * 0.011;
    this.buildMeasure(zoom, Math.max(needY * 1.25, (zoom / aspect) * 0.9));
    // Dashes are measured in meters, so they grow with the view.
    const dashes = (line: Line2, dash: number, gap: number) => {
      const material = line.material as LineMaterial;
      material.dashSize = dash * this.s;
      material.gapSize = gap * this.s;
    };
    dashes(this.ahead, 0.6, 0.5);
    for (const old of this.oldPaths) dashes(old, 0.25, 0.6);
    dashes(this.guides, 0.25, 0.3);

    const sun = this.stage.sun;
    sun.position.set(zoom * 0.45, zoom * 1.4, zoom * 0.5);
    sun.target.position.set(zoom * 0.45, 0, 0);
    const cam = sun.shadow.camera;
    cam.left = -zoom * 0.7;
    cam.right = zoom * 0.7;
    cam.top = zoom * 0.7;
    cam.bottom = -zoom * 0.7;
    cam.far = zoom * 4;
    cam.updateProjectionMatrix();

    const left = -5 * this.s;
    const width = Math.max(...flights.map((f) => f.range), 6) * 1.05 - left;
    const height = Math.max(needY * 1.15, 2);
    this.stage.fit(new THREE.Vector3(left + width / 2, height * 0.45, 0), width * 1.18, height + 3 * this.s, animate);
    this.update(state);
  }

  private buildMeasure(zoom: number, height: number) {
    const { stage } = this;
    for (const child of [...this.measure.children]) {
      this.measure.remove(child);
      if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments) child.geometry.dispose();
    }
    const step = zoom <= 16 ? 2 : zoom <= 32 ? 5 : zoom <= 65 ? 10 : 20;
    const left = -3 * this.s;
    const top = Math.ceil(height / step) * step;

    // An upright board behind the flight, with a grid every `step` meters.
    // Unlit, so it reads as a clean white (or chalkboard) surface from any angle.
    const board = new THREE.Mesh(new THREE.PlaneGeometry(zoom - left, top), stage.basic('board'));
    board.position.set((zoom + left) / 2, top / 2, WALL_Z);
    this.measure.add(board);
    const points: number[] = [];
    for (let x = 0; x <= zoom + 1e-6; x += step) points.push(x, 0, WALL_Z + 0.01, x, top, WALL_Z + 0.01);
    for (let y = step; y <= top + 1e-6; y += step) points.push(left, y, WALL_Z + 0.01, zoom, y, WALL_Z + 0.01);
    const grid = new THREE.BufferGeometry();
    grid.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    this.measure.add(new THREE.LineSegments(grid, stage.thin('border')));

    // A tape along the ground, in front of the flight.
    const tape = new THREE.Mesh(new THREE.BoxGeometry(zoom - left, 0.03, 0.9 * this.s), stage.material('board', { roughness: 0.9 }));
    tape.position.set((zoom + left) / 2, 0.015, 2.2 * this.s);
    tape.receiveShadow = true;
    this.measure.add(tape);
    const ticks: number[] = [];
    for (let x = 0; x <= zoom + 1e-6; x += step / 5) {
      const long = Math.abs(x / step - Math.round(x / step)) < 1e-6;
      ticks.push(x, 0.035, 2.2 * this.s - 0.45 * this.s, x, 0.035, 2.2 * this.s - (long ? 0.05 : 0.25) * this.s);
    }
    const tickGeometry = new THREE.BufferGeometry();
    tickGeometry.setAttribute('position', new THREE.Float32BufferAttribute(ticks, 3));
    this.measure.add(new THREE.LineSegments(tickGeometry, stage.thin('text')));

    for (let x = 0; x <= zoom + 1e-6; x += step) {
      const label = stage.label(String(x), 'tick');
      label.position.set(x, 0, 3.1 * this.s);
      this.measure.add(label);
    }
    for (let y = step; y <= top + 1e-6; y += step) {
      const label = stage.label(String(y), 'tick');
      label.position.set(left - 0.8 * this.s, y, WALL_Z);
      this.measure.add(label);
    }
    const xAxis = stage.label('<i>x</i> (m)', 'tick');
    xAxis.position.set(zoom - 1.5 * this.s, 0, 4 * this.s);
    const yAxis = stage.label('<i>y</i> (m)', 'tick');
    yAxis.position.set(left - 0.8 * this.s, top + 0.5 * this.s + 1, WALL_Z);
    this.measure.add(xAxis, yAxis);
  }

  update(state: ProjectileState) {
    this.state = state;
    const { t, launch, flight: f, history, show } = state;
    const s = this.s;
    const h = launch.height;
    const kv = this.kv;
    const flying = f.time > 0 && t > 0 && t < f.time - 1e-6;
    const x = f.x(t);
    const y = Math.max(f.y(t), 0);
    const vy = f.vy(t);

    // Tower and cannon.
    this.tower.visible = h > 0.01;
    this.tower.scale.set(2 * s, Math.max(h, 0.01), 2 * s);
    this.tower.position.set(-0.5 * s, h / 2, 0);
    this.cannon.position.set(0, h, 0);
    this.cannon.scale.setScalar(s * 1.3);
    this.barrel.rotation.z = THREE.MathUtils.degToRad(launch.angle);

    // The ball. Before launch it sits at the muzzle.
    const r = 0.32 * s;
    this.ball.scale.setScalar(r);
    // Before launch the ball is inside the barrel.
    const rest = t === 0;
    this.ball.visible = !rest;
    this.ball.position.set(x, y + (y <= 0 ? r : 0), 0);
    const bp = new THREE.Vector3(x, y, 0);

    // A second ball dropped from the tower top at the same moment, just in front of it.
    this.drop.visible = show.drop && h > 0;
    this.drop.scale.setScalar(r);
    this.drop.position.set(-0.6 * s, Math.max(h - 0.5 * G * t * t, 0) + r, 1.6 * s);

    // Arrows at the ball while it flies; at rest, the launch arrow is the aiming tool.
    const vVec = new THREE.Vector3(f.vx, vy, 0).multiplyScalar(kv);
    const from = rest ? new THREE.Vector3(0, h, 0) : bp;
    const launchVec = new THREE.Vector3(f.vx, f.vy0, 0).multiplyScalar(kv);
    const showV = rest || flying;
    this.v.group.visible = showV;
    if (showV) this.v.set(from, rest ? launchVec : vVec, s);
    const tip = from.clone().add(rest ? launchVec : vVec);
    this.vLabel.visible = showV;
    this.vLabel.position.copy(tip).add(new THREE.Vector3(0.7 * s, 0.5 * s, 0));

    const parts = show.parts && showV;
    const vxVec = new THREE.Vector3((rest ? launchVec : vVec).x, 0, 0);
    const vyVec = new THREE.Vector3(0, (rest ? launchVec : vVec).y, 0);
    this.vx.group.visible = parts;
    this.vy.group.visible = parts;
    if (parts) {
      this.vx.set(from, vxVec, s);
      this.vy.set(from, vyVec, s);
    }
    this.vxLabel.visible = parts && Math.abs(vxVec.x) > 1.2 * s;
    this.vxLabel.position.copy(from).add(vxVec).add(new THREE.Vector3(0.4 * s, -0.7 * s, 0));
    this.vyLabel.visible = parts && Math.abs(vyVec.y) > 1.4 * s;
    this.vyLabel.position.copy(from).add(vyVec).add(new THREE.Vector3(-0.9 * s, 0, 0));

    this.g.group.visible = flying;
    const gFrom = bp.clone().add(new THREE.Vector3(-0.8 * s, 0, 0));
    if (flying) this.g.set(gFrom, new THREE.Vector3(0, -G * kv * 0.5, 0), s);
    this.gLabel.visible = flying;
    this.gLabel.position.copy(gFrom).add(new THREE.Vector3(-0.6 * s, -G * kv * 0.5, 0));

    // Grips: only while the ball hasn't been launched.
    this.aimGrip.visible = rest;
    this.aimGrip.scale.setScalar(s);
    this.aimGrip.position.copy(tip);
    this.heightGrip.visible = rest;
    this.heightGrip.scale.setScalar(s);
    this.heightGrip.position.set(-1.7 * s - 0.6 * s, h, 0);
    this.heightLabel.visible = rest;
    this.heightLabel.position.set(-2.3 * s, h + 0.9 * s, 0);

    // Paths.
    const pathPoints = (fl: Flight, from: number, to: number) => {
      const points: THREE.Vector3[] = [];
      if (to <= from) return points;
      for (let i = 0; i <= 80; i++) {
        const time = from + ((to - from) * i) / 80;
        points.push(new THREE.Vector3(fl.x(time), Math.max(fl.y(time), 0), 0));
      }
      return points;
    };
    this.stage.setLine(this.trail, pathPoints(f, 0, t));
    this.stage.setLine(this.ahead, pathPoints(f, t, f.time));
    this.oldPaths.forEach((line, i) => {
      const old = history[i];
      if (!old) {
        line.visible = false;
        this.oldLabels[i].visible = false;
        return;
      }
      this.stage.setLine(line, pathPoints(old.flight, 0, old.flight.time));
      const peak = Math.min(Math.max(old.flight.top, 0), old.flight.time);
      this.oldLabels[i].visible = true;
      this.oldLabels[i].element.textContent = `${old.launch.angle}°, ${old.launch.speed} m/s`;
      this.oldLabels[i].position.set(old.flight.x(peak), old.flight.y(peak) + 1.1 * s, 0);
    });

    // Ghost balls every half second.
    const matrix = new THREE.Matrix4();
    let count = 0;
    if (show.dots) {
      for (let time = 0.5; time < t - 1e-9 && count < 80; time += 0.5) {
        matrix.compose(
          new THREE.Vector3(f.x(time), Math.max(f.y(time), 0), 0),
          new THREE.Quaternion(),
          new THREE.Vector3(r, r, r),
        );
        this.ghosts.setMatrixAt(count++, matrix);
      }
    }
    this.ghosts.count = count;
    this.ghosts.instanceMatrix.needsUpdate = true;

    // Shadows on the ground and the pole.
    const shadows = show.shadows && t > 0;
    const poleX = -4.4 * s;
    this.shadowX.visible = shadows;
    this.shadowY.visible = shadows;
    this.pole.visible = show.shadows;
    this.pole.scale.set(0.06 * s, Math.max(f.maxHeight, h) + 2 * s, 0.06 * s);
    this.pole.position.set(poleX, this.pole.scale.y / 2, 0);
    if (shadows) {
      this.shadowX.scale.set(r * 1.2, 1, r * 1.2);
      this.shadowX.position.set(x, 0.03, 0);
      this.shadowY.scale.setScalar(r * 0.9);
      this.shadowY.position.set(poleX, y, 0);
      this.stage.setLine(this.guides, [new THREE.Vector3(x, 0, 0), new THREE.Vector3(x, y, 0), new THREE.Vector3(poleX, y, 0)]);
    } else {
      this.guides.visible = false;
    }

    // Notes at the top of the flight and where it lands.
    const reachedTop = f.top > 0 && f.top < f.time && t >= f.top - 1e-6;
    this.topLabel.visible = reachedTop;
    if (reachedTop) {
      this.topLabel.element.innerHTML = `top: <i>v</i><sub>y</sub> = 0, height ${fmt(f.maxHeight)} m`;
      this.topLabel.position.set(f.x(f.top), f.maxHeight + 2.2 * s, 0);
    }
    const landed = f.time > 0 && t >= f.time - 1e-6;
    this.landLabel.visible = landed;
    if (landed) {
      this.landLabel.element.textContent = `lands at x = ${fmt(f.range)} m`;
      this.landLabel.position.set(f.range, 1.4 * s, 0);
    }

    this.stage.requestRender();
  }
}
