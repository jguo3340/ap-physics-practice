// The 3D scene for "Spring scale": springs hanging from a stand, a hanger you
// can stack weights on or pull down, and a ruler that measures the stretch.
// src/scripts/visuals/spring.ts runs the physics.

import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Stage3D, THREE, makeGrip } from './scene3d';
import { ForceArrow, Spring3D, WeightSet } from './shapes3d';

const ARM_Y = 2.25;
/** One spring's natural (unstretched) length. */
const L0 = 0.4;
const ROD = 0.26;
const HOOK = 0.07;
const SPREAD = 0.2;
const RULER_X = 0.42;
/** Meters of arrow per newton. */
const K = 0.1;

export type Layout = 'one' | 'series' | 'parallel';

/** The unstretched length from the arm to the hanger's hook. */
export const natural = (layout: Layout) => (layout === 'series' ? 2 * L0 : L0);

/** How far the hanger can be stretched before its base reaches the floor. */
export const maxStretch = (layout: Layout) => ARM_Y - natural(layout) - HOOK - ROD - 0.12;

export interface SpringState {
  layout: Layout;
  /** How far the hook is below its unstretched place, in meters. */
  stretch: number;
  mass: number;
  springForce: number;
  weight: number;
  /** Your hand's pull, positive downward, in newtons. */
  hand: number;
  held: boolean;
}

export interface SpringDrag {
  grab: () => void;
  /** The pointer asked for this stretch. */
  stretch: (meters: number) => void;
  release: () => void;
  weights: () => void;
}

export class SpringScene {
  stage: Stage3D;
  weights: WeightSet;
  private springs: Spring3D[] = [];
  private ring: THREE.Mesh;
  private bar: THREE.Mesh;
  private hanger = new THREE.Group();
  private grip: THREE.Group;
  private zero;
  private pointer;
  private bracket;
  private stretchLabel;
  private ticks: THREE.LineSegments;
  private tickLabels: ReturnType<Stage3D['label']>[] = [];
  private gravity: ForceArrow;
  private spring: ForceArrow;
  private hand: ForceArrow;
  private layout: Layout | null = null;
  private state!: SpringState;

  constructor(container: HTMLElement, drag: SpringDrag) {
    const stage = new Stage3D(container, {
      height: (w) => (w < 520 ? 400 : 480),
      target: new THREE.Vector3(0, 1.2, 0),
      azimuth: -18,
      polar: 80,
      maxAzimuth: 80,
      minPolar: 45,
      maxPolar: 92,
    });
    this.stage = stage;
    const { scene } = stage;
    stage.sun.position.set(3, 10, 7);
    stage.sun.target.position.set(0, 0, 0);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), stage.material('ground', { roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    // The stand: a heavy base, a post, and an arm the springs hang from.
    const metal = stage.material('body', { roughness: 0.45 });
    const base = new THREE.Mesh(new RoundedBoxGeometry(1.6, 0.1, 0.9, 2, 0.03), metal);
    base.position.set(-0.4, 0.05, -0.1);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, ARM_Y + 0.15, 16), metal);
    post.position.set(-1.0, (ARM_Y + 0.15) / 2, -0.35);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.5, 16), metal);
    arm.rotation.z = Math.PI / 2;
    arm.position.set(-0.3, ARM_Y + 0.05, -0.35);
    const crossbar = new THREE.Mesh(new RoundedBoxGeometry(0.7, 0.06, 0.06, 1, 0.02), metal);
    crossbar.position.set(0, ARM_Y + 0.02, 0);
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.38), metal);
    strut.position.set(0, ARM_Y + 0.02, -0.17);
    for (const m of [base, post, arm, crossbar, strut]) {
      m.castShadow = true;
      m.receiveShadow = true;
      scene.add(m);
    }

    // Springs: up to two, plus the ring between them in a row and the bar under them side by side.
    for (let i = 0; i < 2; i++) {
      const spring = new Spring3D(stage, 0.085, 10, 0.014);
      this.springs.push(spring);
      scene.add(spring.group);
    }
    const steel = stage.material('steel', { roughness: 0.3, metalness: 0.5 });
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.012, 8, 20), steel);
    this.bar = new THREE.Mesh(new RoundedBoxGeometry(SPREAD * 2 + 0.12, 0.04, 0.06, 1, 0.015), steel);
    scene.add(this.ring, this.bar);

    // The hanger: a hook, a rod, and a base plate that weights stack on.
    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.009, 6, 16, Math.PI * 1.5), steel);
    hook.position.y = -0.035;
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, ROD, 8), steel);
    rod.position.y = -HOOK - ROD / 2;
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.02, 32), steel);
    plate.position.y = -HOOK - ROD;
    plate.castShadow = true;
    this.hanger.add(hook, rod, plate);
    scene.add(this.hanger);
    this.grip = makeGrip(stage, 0.07);
    scene.add(this.grip);

    // The ruler, and marks showing the stretch.
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.24, ARM_Y - 0.25, 0.03), stage.basic('board'));
    board.position.set(RULER_X + 0.1, (ARM_Y + 0.25) / 2, -0.03);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.255, ARM_Y - 0.235, 0.02), stage.material('border'));
    edge.position.copy(board.position).add(new THREE.Vector3(0, 0, -0.012));
    scene.add(board, edge);
    this.ticks = new THREE.LineSegments(new THREE.BufferGeometry(), stage.thin('text'));
    scene.add(this.ticks);
    this.zero = stage.line('text', 2.5);
    this.pointer = stage.line('highlight', 2, { dashed: true, dash: 0.03, gap: 0.025 });
    this.bracket = stage.line('text', 2);
    this.stretchLabel = stage.label('', 'pill');
    scene.add(this.zero, this.pointer, this.bracket, this.stretchLabel);

    // Forces on the hanger and its weights.
    this.gravity = new ForceArrow(stage, 'gravity', ['F', 'g'], { radius: 0.025, head: 0.12 });
    this.spring = new ForceArrow(stage, 'pull', ['F', 's'], { radius: 0.025, head: 0.12 });
    this.hand = new ForceArrow(stage, 'applied', ['F', 'hand'], { radius: 0.025, head: 0.12 });

    // Weights in a row on the stand's base.
    this.weights = new WeightSet(
      stage,
      [0.1, 0.1, 0.2, 0.2, 0.4],
      (i) => new THREE.Vector3(-0.98 + i * 0.25, 0.1, 0.22),
      [{ name: 'hanger', base: () => this.hanger.position.clone().add(new THREE.Vector3(0, -HOOK - ROD + 0.01, 0)) }],
      () => new THREE.Plane(new THREE.Vector3(0, 0, 1), 0),
      { grab: () => {}, change: drag.weights, release: () => {} },
      0.1,
    );
    const trayNote = stage.label('Weights', 'note');
    trayNote.position.set(-0.5, 0.42, 0.22);
    scene.add(trayNote);

    // Pull the hanger down (or push it up) by its grip, or by the hanger itself.
    let offset = 0;
    const plane = () => new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    const hookAt = (p: THREE.Vector3) => ARM_Y - natural(this.state.layout) - (p.y + offset);
    for (const object of [this.grip, this.hanger]) {
      stage.addHandle({
        object,
        plane,
        hint: 'Drag the hanger down or up, then let go',
        start: (p) => {
          offset = this.hanger.position.y - p.y;
          drag.grab();
        },
        drag: (p) => drag.stretch(hookAt(p)),
        end: drag.release,
      });
    }
  }

  view(name: '3d' | 'side') {
    if (name === 'side') this.stage.view(0, 90);
    else this.stage.view(-18, 80);
  }

  frame(animate: boolean) {
    this.stage.fit(new THREE.Vector3(0.0, ARM_Y / 2 + 0.08, 0), 2.7, ARM_Y + 0.35, animate);
  }

  /** Redraws the ruler for a new layout: 0 is where the hanger's plate sits when nothing stretches the spring. */
  private drawRuler(layout: Layout) {
    const zeroY = ARM_Y - natural(layout) - HOOK - ROD;
    const points: number[] = [];
    for (const label of this.tickLabels) label.removeFromParent();
    this.tickLabels = [];
    for (let cm = 0; zeroY - cm / 100 > 0.2; cm += 5) {
      const y = zeroY - cm / 100;
      const long = cm % 10 === 0;
      points.push(RULER_X, y, 0.0, RULER_X + (long ? 0.1 : 0.05), y, 0.0);
      if (long && cm % 20 === 0) {
        const label = this.stage.label(`${cm}`, 'tick');
        label.position.set(RULER_X + 0.17, y, 0);
        this.stage.scene.add(label);
        this.tickLabels.push(label);
      }
    }
    this.ticks.geometry.dispose();
    this.ticks.geometry = new THREE.BufferGeometry();
    this.ticks.geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    this.stage.setLine(this.zero, [new THREE.Vector3(RULER_X - 0.04, zeroY, 0), new THREE.Vector3(RULER_X + 0.13, zeroY, 0)]);
  }

  update(st: SpringState) {
    this.state = st;
    if (st.layout !== this.layout) {
      this.layout = st.layout;
      this.drawRuler(st.layout);
    }
    const hookY = ARM_Y - natural(st.layout) - st.stretch;
    const [a, b] = this.springs;

    if (st.layout === 'one') {
      a.group.position.set(0, ARM_Y, 0);
      a.setLength(L0 + st.stretch);
      b.group.visible = false;
      this.ring.visible = false;
      this.bar.visible = false;
    } else if (st.layout === 'series') {
      // Each spring feels the full force, so each stretches half the total.
      a.group.position.set(0, ARM_Y, 0);
      a.setLength(L0 + st.stretch / 2);
      b.group.visible = true;
      b.group.position.set(0, ARM_Y - L0 - st.stretch / 2, 0);
      b.setLength(L0 + st.stretch / 2);
      this.ring.visible = true;
      this.ring.position.set(0, ARM_Y - L0 - st.stretch / 2, 0);
      this.bar.visible = false;
    } else {
      // Side by side, both stretch the full amount and share the load.
      a.group.position.set(-SPREAD, ARM_Y, 0);
      a.setLength(L0 + st.stretch);
      b.group.visible = true;
      b.group.position.set(SPREAD, ARM_Y, 0);
      b.setLength(L0 + st.stretch);
      this.ring.visible = false;
      this.bar.visible = true;
      this.bar.position.set(0, hookY + 0.02, 0);
    }
    this.hanger.position.set(0, hookY, 0);
    this.grip.position.set(0, hookY - HOOK - ROD - 0.1, 0);
    this.weights.layout();

    // The stretch, measured on the ruler.
    const zeroY = ARM_Y - natural(st.layout) - HOOK - ROD;
    const plateY = hookY - HOOK - ROD;
    this.stage.setLine(this.pointer, [new THREE.Vector3(0.13, plateY, 0), new THREE.Vector3(RULER_X + 0.12, plateY, 0)]);
    // A bracket on the ruler from 0 down to the plate: the stretch.
    if (st.stretch > 0.01) {
      this.stage.setLine(this.bracket, [
        new THREE.Vector3(RULER_X - 0.02, zeroY, 0.02),
        new THREE.Vector3(RULER_X - 0.02, plateY, 0.02),
      ]);
    } else this.bracket.visible = false;
    this.stretchLabel.element.innerHTML = `Δ<i>x</i> = ${(st.stretch * 100).toFixed(1)} cm`;
    this.stretchLabel.position.set(RULER_X + 0.62, plateY, 0);

    // Forces on the hanger and its weights, drawn from their middle, just to the left so the
    // springs don't hide them. Your hand pulls on the grip below.
    const middle = new THREE.Vector3(-0.24, plateY + 0.12, 0);
    this.gravity.set(middle, new THREE.Vector3(0, -st.weight * K, 0), true, 0.2);
    this.spring.set(middle, new THREE.Vector3(0, st.springForce * K, 0), true, 0.2);
    const handFrom = new THREE.Vector3(0, hookY - HOOK - ROD - 0.17, 0.1);
    this.hand.set(handFrom, new THREE.Vector3(0, -st.hand * K, 0), st.held && Math.abs(st.hand) > 0.05, 0.2);

    this.stage.requestRender();
  }
}
