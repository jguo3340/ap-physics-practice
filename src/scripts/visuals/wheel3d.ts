// The 3D scene for "Ferris wheel": a wheel turning at a steady speed, with one
// rider sitting on a bathroom scale in an orange-trimmed cabin. Drag that cabin
// around the wheel to look at any point of the ride.
// src/scripts/visuals/wheel.ts runs the motion.

import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Stage3D, THREE } from './scene3d';
import { ForceArrow } from './shapes3d';

/** The wheel's radius in the scene (the real radius is a slider; the picture keeps its size). */
const S = 3;
const HUB_Y = S + 1.75;
/** Cabins are drawn larger than life, so the rider and the arrows are easy to see. */
const CABIN_SCALE = 1.5;
const CABINS = 8;
const HANG = 0.55;

export interface WheelState {
  /** Where the rider's cabin is: 0 at the bottom, counterclockwise, in radians. */
  angle: number;
  /** In units of the rider's weight: the seat's push (x, y) and gravity is (0, −1). */
  seatX: number;
  seatY: number;
  /** Acceleration in units of g, toward the hub. */
  accel: number;
  showAccel: boolean;
}

export interface WheelDrag {
  grab: () => void;
  angle: (radians: number) => void;
  release: () => void;
}

export class WheelScene {
  stage: Stage3D;
  private wheel = new THREE.Group();
  private cabins: THREE.Group[] = [];
  private rider: THREE.Group;
  private gravity: ForceArrow;
  private seatUp: ForceArrow;
  private seatSide: ForceArrow;
  private accel: ForceArrow;
  private dial;

  constructor(container: HTMLElement, drag: WheelDrag) {
    const stage = new Stage3D(container, {
      height: (w) => (w < 520 ? 380 : 480),
      target: new THREE.Vector3(0, HUB_Y - 0.4, 0),
      azimuth: -16,
      polar: 82,
      maxAzimuth: 70,
      minPolar: 50,
      maxPolar: 92,
    });
    this.stage = stage;
    const { scene } = stage;
    stage.sun.position.set(4, 14, 9);
    stage.sun.target.position.set(0, 0, 0);
    const cam = stage.sun.shadow.camera;
    cam.left = -8;
    cam.right = 8;
    cam.top = 10;
    cam.bottom = -2;
    cam.updateProjectionMatrix();

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), stage.material('grass', { roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    // Two A-frame supports and an axle.
    const metal = stage.material('body', { roughness: 0.45 });
    for (const z of [-0.55, 0.55]) {
      for (const side of [-1, 1]) {
        const length = Math.hypot(1.7, HUB_Y);
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, length, 10), metal);
        leg.position.set(side * 0.85, HUB_Y / 2, z);
        leg.rotation.z = side * Math.atan2(1.7, HUB_Y);
        leg.castShadow = true;
        scene.add(leg);
      }
    }
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.3, 16), metal);
    axle.rotation.x = Math.PI / 2;
    axle.position.set(0, HUB_Y, 0);
    scene.add(axle);

    // The wheel: two rims, spokes, and cross bars, all turning together.
    const steel = stage.material('steel', { roughness: 0.35, metalness: 0.4 });
    for (const z of [-0.35, 0.35]) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(S, 0.04, 8, 96), steel);
      rim.position.z = z;
      rim.castShadow = true;
      this.wheel.add(rim);
      for (let i = 0; i < CABINS; i++) {
        const a = ((i + 0.5) / CABINS) * Math.PI * 2;
        const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, S, 6), steel);
        spoke.position.set((Math.cos(a) * S) / 2, (Math.sin(a) * S) / 2, z);
        spoke.rotation.z = a - Math.PI / 2;
        this.wheel.add(spoke);
      }
    }
    for (let i = 0; i < CABINS; i++) {
      const a = (i / CABINS) * Math.PI * 2;
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.8, 8), steel);
      bar.rotation.x = Math.PI / 2;
      bar.position.set(Math.cos(a) * S, Math.sin(a) * S, 0);
      this.wheel.add(bar);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.8, 24), metal);
    hub.rotation.x = Math.PI / 2;
    this.wheel.add(hub);
    this.wheel.position.set(0, HUB_Y, 0);
    scene.add(this.wheel);

    // Cabins hang from the rim and stay upright. Cabin 0 carries our rider.
    for (let i = 0; i < CABINS; i++) {
      const cabin = this.makeCabin(stage, i === 0);
      cabin.scale.setScalar(CABIN_SCALE);
      this.cabins.push(cabin);
      scene.add(cabin);
    }
    this.rider = this.cabins[0];

    // The scale's reading, written on the cabin.
    this.dial = stage.label('', 'pill');
    scene.add(this.dial);

    // Forces on the rider, in units of the rider's weight.
    this.gravity = new ForceArrow(stage, 'gravity', ['F', 'g'], { radius: 0.035, head: 0.16 });
    this.seatUp = new ForceArrow(stage, 'normal', ['F', 'N'], { radius: 0.035, head: 0.16 });
    this.seatSide = new ForceArrow(stage, 'friction', ['f', 's'], { radius: 0.035, head: 0.16 });
    this.accel = new ForceArrow(stage, 'pull', '<i>a</i>', { radius: 0.025, head: 0.13, dashed: true });
    this.accel.label.element.classList.replace('p', 'note');

    // Drag the rider's cabin around the wheel.
    stage.addHandle({
      object: this.rider,
      plane: () => new THREE.Plane(new THREE.Vector3(0, 0, 1), 0),
      hint: 'Drag the cabin around the wheel',
      start: drag.grab,
      drag: (p) => drag.angle(Math.atan2(p.x, -(p.y - HUB_Y))),
      end: drag.release,
    });
  }

  private makeCabin(stage: Stage3D, ours: boolean) {
    const cabin = new THREE.Group();
    const shell = stage.material(ours ? 'handle' : 'track', { roughness: 0.5 });
    const dark = stage.material('body', { roughness: 0.5 });
    const floor = new THREE.Mesh(new RoundedBoxGeometry(0.62, 0.05, 0.5, 2, 0.02), shell);
    floor.position.y = -HANG - 0.36;
    const roof = new THREE.Mesh(new RoundedBoxGeometry(0.66, 0.05, 0.54, 2, 0.02), shell);
    roof.position.y = -HANG + 0.12;
    const hanger = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, HANG - 0.12, 6), dark);
    hanger.position.y = -(HANG - 0.12) / 2;
    cabin.add(floor, roof, hanger);
    for (const x of [-0.29, 0.29]) {
      for (const z of [-0.22, 0.22]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.48, 6), dark);
        post.position.set(x, -HANG - 0.12, z);
        cabin.add(post);
      }
    }
    if (ours) {
      // A bench with a bathroom scale on it, and a rider sitting on the scale.
      const bench = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.3), dark);
      bench.position.set(0, -HANG - 0.28, -0.05);
      const scale = new THREE.Mesh(new RoundedBoxGeometry(0.3, 0.035, 0.24, 2, 0.01), stage.material('board'));
      scale.position.set(0, -HANG - 0.205, -0.05);
      const person = stage.material('muted', { roughness: 0.6 });
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.16, 6, 12), person);
      body.position.set(0, -HANG - 0.07, -0.08);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.065, 16, 12), stage.material('wood', { roughness: 0.6 }));
      head.position.set(0, -HANG + 0.07, -0.08);
      const legs = new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.16, 4, 8), person);
      legs.rotation.x = Math.PI / 2;
      legs.position.set(0, -HANG - 0.17, 0.02);
      for (const m of [bench, scale, body, head, legs]) m.castShadow = true;
      // An invisible box filling the cabin, so the open cage is easy to grab anywhere.
      const reach = new THREE.Mesh(
        new THREE.BoxGeometry(0.8, 0.75, 0.6),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
      );
      reach.position.y = -HANG - 0.12;
      cabin.add(bench, scale, body, head, legs, reach);
    }
    return cabin;
  }

  view(name: '3d' | 'front') {
    if (name === 'front') this.stage.view(0, 90);
    else this.stage.view(-16, 82);
  }

  /** Frames the wheel plus the rider's gravity arrow and its label below the lowest cabin. */
  frame(animate: boolean) {
    const top = HUB_Y + S + 0.6;
    const bottom = -0.9;
    this.stage.fit(new THREE.Vector3(0, (top + bottom) / 2, 0), 7.8, top - bottom, animate);
  }

  /** Puts the wheel at `angle` (the rider's cabin's angle from the bottom). */
  update(st: WheelState) {
    this.wheel.rotation.z = st.angle;
    this.cabins.forEach((cabin, i) => {
      const a = st.angle + (i / CABINS) * Math.PI * 2;
      // 0 is straight down from the hub.
      cabin.position.set(Math.sin(a) * S, HUB_Y - Math.cos(a) * S, 0);
    });

    // Forces on the rider, from the middle of their body.
    const at = this.rider.position.clone().add(new THREE.Vector3(0, (-HANG - 0.1) * CABIN_SCALE, 0.45));
    const k = 1.25;
    this.gravity.set(at, new THREE.Vector3(0, -k, 0), true, 0.2);
    this.seatUp.setSymbol(st.seatY >= 0 ? ['F', 'N'] : ['F', 'bar']);
    this.seatUp.set(at, new THREE.Vector3(0, st.seatY * k, 0), Math.abs(st.seatY) > 0.03, 0.2);
    this.seatSide.set(at, new THREE.Vector3(st.seatX * k, 0, 0), Math.abs(st.seatX) > 0.03, 0.2);
    const toHub = new THREE.Vector3(0, HUB_Y, 0).sub(this.rider.position).setZ(0).normalize();
    this.accel.set(at.clone().add(new THREE.Vector3(0, 0, 0.05)), toHub.multiplyScalar(st.accel * k), st.showAccel && st.accel > 0.02, 0.2);

    // The reading sits on the cabin's outer side, away from the sideways arrow.
    const side = Math.sin(st.angle) < -0.05 ? -1 : 1;
    this.dial.position.copy(this.rider.position).add(new THREE.Vector3(side * 1.5, (-HANG - 0.2) * CABIN_SCALE, 0));
    this.stage.requestRender();
  }

  setDial(html: string) {
    this.dial.element.innerHTML = html;
  }
}
