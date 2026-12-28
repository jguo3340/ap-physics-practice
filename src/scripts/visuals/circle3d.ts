// The 3D scene for "Puck on a string": a puck on a frictionless air table,
// tied by a string to a peg in the middle. Drag the puck to change the radius,
// drag the tip of its velocity arrow to change the speed, or cut the string.
// src/scripts/visuals/circle.ts runs the motion.

import { Arrow3D, Stage3D, THREE, makeGrip } from './scene3d';
import { ForceArrow } from './shapes3d';

const TABLE_R = 2.95;
const TOP = 0.9;
const PUCK = { r: 0.2, h: 0.09 };
/** Meters of arrow per m/s, and per newton. */
export const V_SCALE = 0.36;
const F_SCALE = 0.22;

export const TABLE_EDGE = TABLE_R - PUCK.r;

export interface CircleState {
  /** Where the puck is on the table (x, z), in meters from the peg. */
  x: number;
  z: number;
  /** Its velocity (x, z), in m/s. */
  vx: number;
  vz: number;
  tension: number;
  cut: boolean;
  trail: { x: number; z: number }[];
  show: { velocity: boolean; accel: boolean; trail: boolean };
  /** Centripetal acceleration, m/s². */
  accel: number;
}

export interface CircleDrag {
  grab: () => void;
  /** Dragged the puck to a point on the table. */
  puck: (x: number, z: number) => void;
  /** Dragged the velocity arrow's tip: the speed it asks for. */
  speed: (v: number) => void;
  release: () => void;
}

export class CircleScene {
  stage: Stage3D;
  private puck = new THREE.Group();
  private string;
  private stub;
  private trail;
  private velocity: Arrow3D;
  private velocityLabel;
  private accel: Arrow3D;
  private accelLabel;
  private tension: ForceArrow;
  private tip: THREE.Group;
  private ring: THREE.Mesh;
  private state!: CircleState;

  constructor(container: HTMLElement, drag: CircleDrag) {
    const stage = new Stage3D(container, {
      height: (w) => (w < 520 ? 340 : 440),
      target: new THREE.Vector3(0, TOP, 0),
      azimuth: 0,
      polar: 48,
      minPolar: 8,
      maxPolar: 82,
    });
    this.stage = stage;
    const { scene } = stage;
    stage.sun.position.set(3, 12, 5);
    stage.sun.target.position.set(0, 0, 0);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), stage.material('ground', { roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    // A round air table: a smooth top with a rim, on a short pedestal.
    const top = new THREE.Mesh(new THREE.CylinderGeometry(TABLE_R, TABLE_R, 0.12, 96), stage.material('board', { roughness: 0.25 }));
    top.position.y = TOP - 0.06;
    top.receiveShadow = true;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(TABLE_R, 0.05, 10, 96), stage.material('track'));
    rim.rotation.x = Math.PI / 2;
    rim.position.y = TOP;
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.9, TOP - 0.12, 32), stage.material('body'));
    pedestal.position.y = (TOP - 0.12) / 2;
    pedestal.castShadow = true;
    scene.add(top, rim, pedestal);
    // Faint rings every half meter, to judge the radius.
    const rings = new THREE.Group();
    for (let r = 0.5; r < TABLE_R; r += 0.5) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.006, r + 0.006, 96), stage.basic('border'));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = TOP + 0.002;
      rings.add(ring);
    }
    scene.add(rings);

    // The peg in the middle.
    const peg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.22, 16), stage.material('steel', { metalness: 0.5, roughness: 0.3 }));
    peg.position.y = TOP + 0.11;
    peg.castShadow = true;
    scene.add(peg);

    // The puck.
    const body = new THREE.Mesh(new THREE.CylinderGeometry(PUCK.r, PUCK.r, PUCK.h, 40), stage.material('body', { roughness: 0.4 }));
    body.position.y = PUCK.h / 2;
    body.castShadow = true;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(PUCK.r * 0.55, PUCK.r * 0.55, 0.012, 32), stage.material('handle', { roughness: 0.4 }));
    cap.position.y = PUCK.h + 0.006;
    this.puck.add(body, cap);
    scene.add(this.puck);

    // The circle it would follow, the string, and where it has been.
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.995, 1.005, 128), stage.basic('muted', { transparent: true, opacity: 0.6 }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = TOP + 0.004;
    scene.add(this.ring);
    this.string = stage.line('purple', 2.5);
    this.stub = stage.line('purple', 2.5);
    this.trail = stage.line('muted', 2, { dashed: true, dash: 0.08, gap: 0.07 });
    scene.add(this.string, this.stub, this.trail);

    // Velocity and acceleration are not forces: drawn in the writing color, with outlined labels.
    const vMaterial = stage.material('text', { roughness: 0.5 });
    this.velocity = new Arrow3D(vMaterial, 0.035, 0.16);
    this.velocityLabel = stage.label('<i>v</i>', 'big');
    const aMaterial = stage.material('muted', { roughness: 0.5, transparent: true, opacity: 0.85 });
    this.accel = new Arrow3D(aMaterial, 0.025, 0.13);
    this.accelLabel = stage.label('<i>a</i>', 'note');
    scene.add(this.velocity.group, this.velocityLabel, this.accel.group, this.accelLabel);
    this.tension = new ForceArrow(stage, 'pull', ['F', 'T'], { radius: 0.035, head: 0.16 });

    this.tip = makeGrip(stage, 0.09);
    scene.add(this.tip);

    const tablePlane = () => new THREE.Plane(new THREE.Vector3(0, 1, 0), -(TOP + PUCK.h / 2));
    stage.addHandle({
      object: this.puck,
      plane: tablePlane,
      hint: 'Drag the puck in or out to change the radius',
      start: drag.grab,
      drag: (p) => drag.puck(p.x, p.z),
      end: drag.release,
    });
    stage.addHandle({
      object: this.tip,
      plane: tablePlane,
      hint: 'Drag the tip to change the speed',
      start: drag.grab,
      drag: (p) => {
        const st = this.state;
        const speed = Math.hypot(st.vx, st.vz) || 1;
        const along = ((p.x - st.x) * st.vx + (p.z - st.z) * st.vz) / speed;
        drag.speed(along / V_SCALE);
      },
      end: drag.release,
    });
  }

  view(name: 'above' | 'side') {
    if (name === 'above') this.stage.view(0, 8);
    else this.stage.view(0, 48);
  }

  frame(animate: boolean) {
    this.stage.fit(new THREE.Vector3(0, TOP, 0.35), 6.2, 4.7, animate);
  }

  update(st: CircleState) {
    this.state = st;
    const y = TOP;
    const at = new THREE.Vector3(st.x, y, st.z);
    this.puck.position.copy(at);
    const r = Math.hypot(st.x, st.z);
    const lift = new THREE.Vector3(0, PUCK.h + 0.04, 0);

    // The circle the puck is on (until the string is cut).
    this.ring.visible = !st.cut;
    this.ring.scale.setScalar(r);

    // The string: from the peg to the puck, or a loose stub once cut.
    if (!st.cut) {
      this.stage.setLine(this.string, [new THREE.Vector3(0, y + 0.06, 0), at.clone().add(new THREE.Vector3(0, 0.05, 0))]);
      this.stub.visible = false;
    } else {
      this.string.visible = false;
      this.stage.setLine(this.stub, [new THREE.Vector3(0, y + 0.06, 0), new THREE.Vector3(0.25, y + 0.01, 0.12)]);
    }
    if (st.show.trail && st.trail.length > 1) {
      this.stage.setLine(this.trail, st.trail.map((p) => new THREE.Vector3(p.x, y + 0.006, p.z)));
    } else this.trail.visible = false;

    // Velocity, tangent to the circle; acceleration and tension, toward the peg.
    const v = new THREE.Vector3(st.vx, 0, st.vz).multiplyScalar(V_SCALE);
    const from = at.clone().add(lift);
    this.velocity.set(from, v);
    this.velocity.group.visible = st.show.velocity;
    this.velocityLabel.visible = st.show.velocity;
    this.velocityLabel.position.copy(from).add(v).addScaledVector(v.clone().normalize(), 0.25);
    this.tip.visible = !st.cut;
    this.tip.position.copy(from).add(v);

    const inward = r > 0 ? new THREE.Vector3(-st.x / r, 0, -st.z / r) : new THREE.Vector3();
    const tensionLength = Math.min(st.tension * F_SCALE, Math.max(r - 0.3, 0.2));
    this.tension.set(from.clone().add(new THREE.Vector3(0, 0.02, 0)), inward.clone().multiplyScalar(tensionLength), !st.cut, 0.3);
    const aLength = Math.min(st.accel * 0.05, Math.max(r - 0.35, 0.2));
    const aFrom = at.clone().add(new THREE.Vector3(0, PUCK.h + 0.16, 0));
    this.accel.set(aFrom, inward.clone().multiplyScalar(aLength));
    this.accel.group.visible = st.show.accel && !st.cut;
    this.accelLabel.visible = st.show.accel && !st.cut;
    this.accelLabel.position.copy(aFrom).addScaledVector(inward, aLength + 0.22);

    this.stage.requestRender();
  }
}
