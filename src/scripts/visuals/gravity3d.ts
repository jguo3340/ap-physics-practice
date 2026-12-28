// The 3D scene for "Gravity between two bodies": a planet and a moon in space.
// Drag either one to change the distance between them. Their pulls on each
// other are drawn from their centers, and can show the planet's gravitational
// field as a ring of small arrows.
// src/scripts/visuals/gravity.ts runs the numbers.

import { Arrow3D, Stage3D, THREE, makeGrip } from './scene3d';
import { ForceArrow } from './shapes3d';

// One scene unit is 10⁸ m. Sizes are not to scale: at this distance real planets would be dots.

export interface GravityState {
  /** Positions along the line between them, in units of 10⁸ m. */
  xA: number;
  xB: number;
  /** Masses: A in 10²⁴ kg, B in 10²² kg. */
  massA: number;
  massB: number;
  /** The pull, as a multiple of the pull in the starting setup. */
  share: number;
  showField: boolean;
}

export interface GravityDrag {
  grab: () => void;
  move: (which: 'A' | 'B', x: number) => void;
  release: () => void;
}

export class GravityScene {
  stage: Stage3D;
  private a: THREE.Mesh;
  private b: THREE.Mesh;
  private gripA: THREE.Group;
  private gripB: THREE.Group;
  private onA: ForceArrow;
  private onB: ForceArrow;
  private ruler;
  private rulerLabel;
  private field = new THREE.Group();
  private fieldArrows: { arrow: Arrow3D; at: THREE.Vector3 }[] = [];
  private nameA;
  private nameB;
  private state!: GravityState;

  constructor(container: HTMLElement, drag: GravityDrag) {
    const stage = new Stage3D(container, {
      height: (w) => (w < 520 ? 320 : 400),
      target: new THREE.Vector3(0, 0, 0),
      azimuth: 0,
      polar: 64,
      minPolar: 10,
      maxPolar: 90,
    });
    this.stage = stage;
    const { scene } = stage;
    stage.setFog(60, 160);
    stage.sun.position.set(-6, 8, 10);
    stage.sun.target.position.set(0, 0, 0);
    stage.sun.castShadow = false;

    // A faint grid below, to judge distances: one square is 10⁸ m.
    const grid = new THREE.GridHelper(24, 24);
    const gridMaterial = stage.thin('border', 0.7);
    grid.material = gridMaterial;
    grid.position.y = -1.4;
    scene.add(grid);

    // The planet and the moon.
    this.a = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), stage.material('water', { roughness: 0.55 }));
    const band = new THREE.Mesh(new THREE.TorusGeometry(1.002, 0.035, 8, 64), stage.material('grass'));
    band.rotation.x = Math.PI / 2.3;
    this.a.add(band);
    this.b = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), stage.material('steel', { roughness: 0.8 }));
    scene.add(this.a, this.b);
    this.nameA = stage.label('planet A', 'note');
    this.nameB = stage.label('moon B', 'note');
    scene.add(this.nameA, this.nameB);

    this.gripA = makeGrip(stage, 0.11);
    this.gripB = makeGrip(stage, 0.11);
    scene.add(this.gripA, this.gripB);

    // The pull each exerts on the other.
    this.onA = new ForceArrow(stage, 'gravity', ['F', 'B on A'], { radius: 0.05, head: 0.24 });
    this.onB = new ForceArrow(stage, 'gravity', ['F', 'A on B'], { radius: 0.05, head: 0.24 });

    // The distance between their centers.
    this.ruler = stage.line('text', 2, { dashed: true, dash: 0.12, gap: 0.1 });
    this.rulerLabel = stage.label('', 'pill');
    scene.add(this.ruler, this.rulerLabel);

    // The planet's field: small arrows pointing at it, shorter farther out.
    const muted = stage.material('muted', { roughness: 0.6, transparent: true, opacity: 0.8 });
    // In the upright sheet facing the camera, so they read as a starburst around the planet.
    for (const [r, count] of [
      [1.7, 12],
      [2.6, 16],
      [3.6, 20],
    ]) {
      for (let i = 0; i < count; i++) {
        const t = ((i + 0.5 * (count % 8 ? 1 : 0)) / count) * Math.PI * 2;
        const arrow = new Arrow3D(muted, 0.022, 0.11);
        this.field.add(arrow.group);
        this.fieldArrows.push({ arrow, at: new THREE.Vector3(Math.cos(t) * r, Math.sin(t) * r, -0.05) });
      }
    }
    scene.add(this.field);

    const plane = () => new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    for (const [which, object, grip] of [
      ['A', this.a, this.gripA],
      ['B', this.b, this.gripB],
    ] as const) {
      for (const target of [object, grip]) {
        stage.addHandle({
          object: target,
          plane,
          hint: 'Drag left or right to change the distance',
          start: drag.grab,
          drag: (p) => drag.move(which, p.x),
          end: drag.release,
        });
      }
    }
  }

  view(name: '3d' | 'above') {
    if (name === 'above') this.stage.view(0, 10);
    else this.stage.view(0, 64);
  }

  /** Frames both bodies (and the space around the planet) at the current distance. */
  frame(animate: boolean) {
    const r = this.state ? this.state.xB - this.state.xA : 4;
    this.stage.fit(new THREE.Vector3(0, -0.2, 0), Math.max(r + 4.2, 7), 4.4, animate);
  }

  update(st: GravityState) {
    this.state = st;
    const rA = 0.45 * Math.cbrt(st.massA / 6) + 0.25;
    const rB = 0.3 * Math.cbrt(st.massB / 7) + 0.08;
    this.a.scale.setScalar(rA);
    this.b.scale.setScalar(rB);
    this.a.position.set(st.xA, 0, 0);
    this.b.position.set(st.xB, 0, 0);
    this.gripA.position.set(st.xA, rA + 0.25, 0);
    this.gripB.position.set(st.xB, rB + 0.25, 0);
    this.nameA.position.set(st.xA, -rA - 0.35, 0);
    this.nameB.position.set(st.xB, -rB - 0.35, 0);

    // Equal and opposite, always. Lengths are to scale, but never longer than halfway.
    const r = st.xB - st.xA;
    const length = Math.min(Math.max(st.share, 0) * 0.9, r / 2 - 0.05);
    this.onA.set(new THREE.Vector3(st.xA, 0, 0.0), new THREE.Vector3(length, 0, 0), true, 0.45);
    this.onB.set(new THREE.Vector3(st.xB, 0, 0.0), new THREE.Vector3(-length, 0, 0), true, 0.45);
    // Lift the labels so they don't sit on the arrows.
    this.onA.label.position.y += 0.4;
    this.onB.label.position.y += 0.4;

    const y = -Math.max(rA, rB) - 0.8;
    this.stage.setLine(this.ruler, [new THREE.Vector3(st.xA, y, 0), new THREE.Vector3(st.xB, y, 0)]);
    this.rulerLabel.position.set((st.xA + st.xB) / 2, y, 0);

    // The field of planet A: g ∝ M / r², drawn shorter farther out (and skipped inside the planet).
    this.field.visible = st.showField;
    if (st.showField) {
      for (const { arrow, at } of this.fieldArrows) {
        const d = Math.hypot(at.x, at.y);
        // g ∝ M/r²: 0.8 m long at 1.7 units from a 6 × 10²⁴ kg planet.
        const len = Math.min((0.8 * (st.massA / 6) * (1.7 * 1.7)) / (d * d), 1.0);
        const from = at.clone().add(new THREE.Vector3(st.xA, 0, 0));
        const toward = new THREE.Vector3(-at.x / d, -at.y / d, 0).multiplyScalar(len);
        arrow.set(from, toward);
        arrow.group.visible = d > rA + 0.15;
      }
    }
    this.stage.requestRender();
  }

  setDistance(html: string) {
    this.rulerLabel.element.innerHTML = html;
  }
}
