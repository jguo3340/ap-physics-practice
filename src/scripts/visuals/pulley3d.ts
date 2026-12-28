// The 3D scene for "Two blocks and a pulley": a block on a table, tied by a
// string over a pulley to a block hanging off the edge. Slotted weights sit in
// a tray on the table; drag them onto either block.
// src/scripts/visuals/pulley.ts runs the physics.

import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Stage3D, THREE } from './scene3d';
import { ForceArrow, SystemBox, WeightSet } from './shapes3d';

const TABLE = { top: 2.0, left: -2.7, right: 1.0, depth: 1.6, thick: 0.12 };
const PULLEY = { x: 1.3, r: 0.17 };
/** Block 1's height is fixed so the string stays level; its length grows with its mass. */
const B1 = { tall: 0.4, deep: 0.5 };
const STRING_Y = TABLE.top + B1.tall / 2;
const PULLEY_Y = STRING_Y - PULLEY.r;
const DROP_X = PULLEY.x + PULLEY.r;
/** Where block 1's front face and block 2's top start. */
const START = { face: -0.45, top: 1.55 };
/** Meters of arrow per newton. */
const K = 0.04;

export const blockLength = (mass: number) => 0.26 + 0.12 * mass;
export const hangerHeight = (mass: number) => 0.16 + 0.06 * mass;

/** How far the blocks can move before block 1 reaches the pulley or block 2 the floor. */
export function maxTravel(m2: number) {
  return Math.min(DROP_X - 0.45 - START.face, START.top - hangerHeight(m2) - 0.02);
}

export type Who = 'one' | 'two' | 'both';

export interface PulleyState {
  /** How far the blocks have moved, in meters. */
  d: number;
  m1: number;
  m2: number;
  /** Total masses, with weights. */
  total1: number;
  total2: number;
  tension: number;
  friction: number;
  frictionKind: 'static' | 'kinetic' | 'none';
  who: Who;
  partners: boolean;
}

export interface PulleyEvents {
  grab: () => void;
  weights: () => void;
  release: () => void;
}

export class PulleyScene {
  stage: Stage3D;
  weights: WeightSet;
  private block1: THREE.Mesh;
  private block2: THREE.Mesh;
  private hook: THREE.Mesh;
  private wheel = new THREE.Group();
  private stringFlat;
  private stringDown;
  private system: SystemBox;
  private system2: SystemBox;
  private arrows: Record<string, ForceArrow> = {};
  private notes: Record<string, ReturnType<Stage3D['label']>> = {};

  constructor(container: HTMLElement, events: PulleyEvents) {
    const stage = new Stage3D(container, {
      height: (w) => (w < 520 ? 340 : 440),
      target: new THREE.Vector3(-0.6, 1.6, 0),
      azimuth: -20,
      polar: 67,
      maxAzimuth: 70,
      minPolar: 35,
      maxPolar: 90,
    });
    this.stage = stage;
    const { scene } = stage;
    stage.sun.position.set(2, 12, 8);
    stage.sun.target.position.set(-1, 0, 0);
    const cam = stage.sun.shadow.camera;
    cam.left = -8;
    cam.right = 8;
    cam.top = 8;
    cam.bottom = -8;
    cam.updateProjectionMatrix();

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), stage.material('ground', { roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    // The table.
    const wood = stage.material('wood', { roughness: 0.75 });
    const top = new THREE.Mesh(
      new RoundedBoxGeometry(TABLE.right - TABLE.left, TABLE.thick, TABLE.depth, 2, 0.03),
      wood,
    );
    top.position.set((TABLE.left + TABLE.right) / 2, TABLE.top - TABLE.thick / 2, 0);
    top.castShadow = true;
    top.receiveShadow = true;
    scene.add(top);
    const legMaterial = stage.material('track', { roughness: 0.6 });
    for (const x of [TABLE.left + 0.2, TABLE.right - 0.2]) {
      for (const z of [-TABLE.depth / 2 + 0.2, TABLE.depth / 2 - 0.2]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, TABLE.top - TABLE.thick, 0.1), legMaterial);
        leg.position.set(x, (TABLE.top - TABLE.thick) / 2, z);
        leg.castShadow = true;
        scene.add(leg);
      }
    }

    // The pulley on a clamp at the table's edge.
    const steel = stage.material('steel', { roughness: 0.3, metalness: 0.5 });
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(PULLEY.r, PULLEY.r, 0.08, 32), steel);
    wheel.rotation.x = Math.PI / 2;
    const groove = new THREE.Mesh(new THREE.TorusGeometry(PULLEY.r, 0.02, 8, 32), stage.material('body'));
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(PULLEY.r * 1.7, 0.03, 0.09), stage.material('body'));
    this.wheel.add(wheel, groove, spoke);
    this.wheel.position.set(PULLEY.x, PULLEY_Y, 0);
    const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.16), stage.material('body'));
    clamp.position.set(TABLE.right + 0.08, PULLEY_Y, -0.09);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, PULLEY_Y - TABLE.top + 0.25, 0.16), stage.material('body'));
    post.position.set(TABLE.right - 0.1, (PULLEY_Y + TABLE.top - 0.25) / 2, -0.09);
    scene.add(this.wheel, clamp, post);

    // The blocks. Their geometry is resized as their masses change.
    this.block1 = new THREE.Mesh(new RoundedBoxGeometry(1, 1, 1, 2, 0.04), stage.material('body', { roughness: 0.5 }));
    this.block2 = new THREE.Mesh(new RoundedBoxGeometry(1, 1, 1, 2, 0.04), stage.material('body', { roughness: 0.5 }));
    for (const b of [this.block1, this.block2]) {
      b.castShadow = true;
      b.receiveShadow = true;
      scene.add(b);
    }
    this.hook = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 6, 16), steel);
    scene.add(this.hook);
    this.notes.one = stage.label('1', 'pill');
    this.notes.two = stage.label('2', 'pill');
    scene.add(this.notes.one, this.notes.two);

    // The string.
    this.stringFlat = stage.line('purple', 2.5);
    this.stringDown = stage.line('purple', 2.5);
    scene.add(this.stringFlat, this.stringDown);

    // Which objects are "the system".
    this.system = new SystemBox(stage);
    this.system2 = new SystemBox(stage);

    // Forces on each block, and their third-law partners.
    const solid = { radius: 0.032, head: 0.15 };
    const partner = { radius: 0.026, head: 0.13, dashed: true };
    const a = this.arrows;
    a.g1 = new ForceArrow(stage, 'gravity', ['F', 'g1'], solid);
    a.n1 = new ForceArrow(stage, 'normal', ['F', 'N'], solid);
    a.t1 = new ForceArrow(stage, 'pull', ['F', 'T'], solid);
    a.f1 = new ForceArrow(stage, 'friction', ['f', 's'], solid);
    a.g2 = new ForceArrow(stage, 'gravity', ['F', 'g2'], solid);
    a.t2 = new ForceArrow(stage, 'pull', ['F', 'T'], solid);
    a.nPair = new ForceArrow(stage, 'normal', 'on the table', partner);
    a.fPair = new ForceArrow(stage, 'friction', 'on the table', partner);
    a.tPair = new ForceArrow(stage, 'pull', 'on the string', partner);
    a.t2Pair = new ForceArrow(stage, 'pull', 'on the string', partner);
    for (const key of ['nPair', 'fPair', 'tPair', 't2Pair']) a[key].label.element.classList.replace('big', 'note');

    // Weights in a tray at the back of the table.
    this.weights = new WeightSet(
      stage,
      [1, 1, 0.5, 0.5, 0.5],
      (i) => new THREE.Vector3(TABLE.left + 0.4 + i * 0.36, TABLE.top, -0.5),
      [
        { name: 'two', base: () => new THREE.Vector3(DROP_X, this.block2.position.y + this.block2.scale.y / 2, 0) },
        { name: 'one', base: () => new THREE.Vector3(this.block1.position.x, TABLE.top + B1.tall, 0) },
      ],
      () => new THREE.Plane(new THREE.Vector3(0, 0, 1), 0),
      { grab: events.grab, change: events.weights, release: events.release },
      0.13,
    );
    const trayNote = stage.label('Weights: drag onto a block', 'note');
    trayNote.position.set(TABLE.left + 1.1, TABLE.top + 0.45, -0.5);
    scene.add(trayNote);
  }

  view(name: '3d' | 'side') {
    if (name === 'side') this.stage.view(0, 90);
    else this.stage.view(-20, 67);
  }

  frame(animate: boolean) {
    this.stage.fit(new THREE.Vector3(-0.5, 1.72, 0), 4.9, 3.4, animate);
  }

  update(st: PulleyState) {
    const len1 = blockLength(st.m1);
    const h2 = hangerHeight(st.m2);
    const face = START.face + st.d;
    const top2 = START.top - st.d;

    this.block1.scale.set(len1, B1.tall, B1.deep);
    this.block1.position.set(face - len1 / 2, TABLE.top + B1.tall / 2, 0);
    this.block2.scale.set(0.38, h2, 0.38);
    this.block2.position.set(DROP_X, top2 - h2 / 2, 0);
    this.hook.position.set(DROP_X, top2 + 0.04, 0);
    this.notes.one.position.set(face - len1 / 2, TABLE.top + B1.tall / 2, B1.deep / 2 + 0.02);
    this.notes.two.position.set(DROP_X, top2 - h2 / 2, 0.21);
    // The wheel turns as the string runs over it.
    this.wheel.rotation.z = -st.d / PULLEY.r;
    this.weights.layout();

    this.stage.setLine(this.stringFlat, [new THREE.Vector3(face, STRING_Y, 0), new THREE.Vector3(PULLEY.x, STRING_Y, 0)]);
    const arc: THREE.Vector3[] = [];
    for (let i = 0; i <= 8; i++) {
      const t = Math.PI / 2 - (i / 8) * (Math.PI / 2);
      arc.push(new THREE.Vector3(PULLEY.x + Math.cos(t) * PULLEY.r, PULLEY_Y + Math.sin(t) * PULLEY.r, 0));
    }
    this.stage.setLine(this.stringDown, [...arc, new THREE.Vector3(DROP_X, top2 + 0.08, 0)]);

    // The system's boundary.
    const box1 = new THREE.Box3().setFromObject(this.block1);
    box1.max.y += this.weights.massOn('one') > 0 ? 0.5 : 0;
    const box2 = new THREE.Box3().setFromObject(this.block2);
    box2.max.y += this.weights.massOn('two') > 0 ? 0.55 : 0.1;
    this.system.set(st.who === 'two' ? box2 : box1);
    this.system2.set(st.who === 'both' ? box2 : null);

    // Forces.
    const W1 = st.total1 * 9.8;
    const W2 = st.total2 * 9.8;
    const c1 = this.block1.position.clone();
    const c2 = this.block2.position.clone();
    const a = this.arrows;
    const up = new THREE.Vector3(0, 1, 0);
    const right = new THREE.Vector3(1, 0, 0);
    const show1 = st.who !== 'two';
    const show2 = st.who !== 'one';
    a.g1.set(c1, up.clone().multiplyScalar(-W1 * K), show1);
    a.n1.set(new THREE.Vector3(c1.x - len1 * 0.25, TABLE.top + 0.02, 0), up.clone().multiplyScalar(W1 * K), show1, 0.3);
    a.t1.set(new THREE.Vector3(face, STRING_Y, 0), right.clone().multiplyScalar(st.tension * K), show1);
    a.f1.setSymbol(['f', st.frictionKind === 'kinetic' ? 'k' : 's']);
    a.f1.set(new THREE.Vector3(face - len1, TABLE.top + 0.03, 0), right.clone().multiplyScalar(-st.friction * K), show1);
    a.g2.set(c2, up.clone().multiplyScalar(-W2 * K), show2);
    a.t2.set(new THREE.Vector3(DROP_X, top2 + 0.08, 0), up.clone().multiplyScalar(st.tension * K), show2);
    // The tension inside a two-block system is drawn faded: it doesn't count.
    const internal = st.who === 'both';
    for (const t of [a.t1, a.t2]) {
      t.arrow.group.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (m) {
          m.transparent = internal;
          m.opacity = internal ? 0.35 : 1;
        }
      });
      t.label.element.classList.toggle('faded', internal);
    }

    // Third-law partners: forces the blocks exert back on the table and the string.
    const pairs = st.partners;
    a.nPair.set(new THREE.Vector3(c1.x + len1 * 0.25, TABLE.top - 0.02, 0.35), up.clone().multiplyScalar(-W1 * K), pairs && show1, 0.3);
    a.fPair.set(new THREE.Vector3(c1.x, TABLE.top + 0.02, 0.32), right.clone().multiplyScalar(st.friction * K), pairs && show1, 0.3);
    // The blocks pull back on the string just as hard: drawn on the string, ending at each knot.
    const tk = st.tension * K;
    a.tPair.set(new THREE.Vector3(face + tk, STRING_Y + 0.12, 0), right.clone().multiplyScalar(-tk), pairs && show1, -0.35);
    a.t2Pair.set(new THREE.Vector3(DROP_X + 0.12, top2 + 0.08 + tk, 0), up.clone().multiplyScalar(-tk), pairs && show2, -0.15);

    this.stage.requestRender();
  }
}
