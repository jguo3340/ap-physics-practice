// The 3D scene for "Block on a ramp": a wedge you can tilt, a block you can
// slide along it, and a rope you can pull up or down the ramp.
//
// Force arrows are drawn where each force acts: gravity from the block's
// center, the normal force and friction from the middle of the surface it rests
// on, and the rope's pull along the rope. They are drawn on top of everything,
// like arrows drawn over a picture in a textbook.
// src/scripts/visuals/ramp.ts runs the physics.

import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Stage3D, THREE, makeGrip } from './scene3d';
import { ForceArrow } from './shapes3d';

/** Length of the ramp's surface, in meters. */
export const RAMP = 6;
/** The block's length along the ramp, height, and depth, for a 4 kg block. */
const BLOCK = { long: 0.7, tall: 0.48, deep: 0.7 };
/** The ramp's depth (front to back). */
const DEPTH = 1.4;
/** The little stop at the bottom of the ramp. */
const STOP = 0.12;
/** How far past the block's face the rope's grip sits when nobody is pulling. */
const ROPE_REST = 0.4;
/** Meters of arrow per newton: a 4 kg block's weight (39.2 N) is about 1.75 m. */
export const ARROW_SCALE = 0.045;

/** How big the block is drawn for a given mass: the same density, so its side grows as the cube root. */
export const blockSize = (mass: number) => Math.cbrt(mass / 4);

/** Where the block's center can go along the ramp (from the bottom corner) without leaving it. */
export function travel(mass: number) {
  const half = (BLOCK.long * blockSize(mass)) / 2;
  // At the top it stops short of the tilt handle.
  return { min: STOP + half + 0.02, max: RAMP - half - 0.3 };
}

export interface RampState {
  /** Ramp angle in degrees. */
  angle: number;
  mass: number;
  /** Where the block's center is, along the ramp from the bottom corner, in meters. */
  s: number;
  /** In newtons. Along-the-ramp values are positive up the ramp. */
  weight: number;
  normal: number;
  friction: number;
  pull: number;
  frictionKind: 'static' | 'kinetic';
  showParts: boolean;
}

export interface RampDrag {
  grab: (what: 'angle' | 'block' | 'pull') => void;
  angle: (degrees: number) => void;
  block: (s: number) => void;
  pull: (newtons: number) => void;
  release: (what: 'angle' | 'block' | 'pull') => void;
}

export class RampScene {
  stage: Stage3D;
  private wedge: THREE.Mesh;
  private stopper: THREE.Mesh;
  private block = new THREE.Group();
  private angleGrip: THREE.Group;
  private pullGrip: THREE.Group;
  private rope: THREE.Mesh;
  private knot: THREE.Mesh;
  private angleArc: THREE.Mesh;
  private angleLabel;
  private gravity: ForceArrow;
  private normal: ForceArrow;
  private friction: ForceArrow;
  private pull: ForceArrow;
  private gAlong: ForceArrow;
  private gInto: ForceArrow;
  private state!: RampState;
  private drawnAngle = NaN;

  constructor(container: HTMLElement, drag: RampDrag) {
    const stage = new Stage3D(container, {
      height: (w) => (w < 520 ? 320 : 420),
      target: new THREE.Vector3(2.8, 1.4, 0),
      azimuth: -24,
      polar: 73,
      maxAzimuth: 65,
      minPolar: 40,
      maxPolar: 90,
    });
    this.stage = stage;
    const { scene } = stage;
    stage.setFog(40, 120);
    stage.sun.position.set(5, 12, 8);
    stage.sun.target.position.set(3, 0, 0);
    const cam = stage.sun.shadow.camera;
    cam.left = -9;
    cam.right = 9;
    cam.top = 9;
    cam.bottom = -9;
    cam.updateProjectionMatrix();

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), stage.material('ground', { roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    // The wedge is rebuilt whenever the angle changes.
    this.wedge = new THREE.Mesh(new THREE.BufferGeometry(), stage.material('wood', { roughness: 0.8 }));
    this.wedge.castShadow = true;
    this.wedge.receiveShadow = true;
    scene.add(this.wedge);
    this.stopper = new THREE.Mesh(new RoundedBoxGeometry(STOP, 0.26, DEPTH, 2, 0.03), stage.material('track'));
    this.stopper.castShadow = true;
    scene.add(this.stopper);

    // The angle, marked with an arc at the bottom corner.
    this.angleArc = new THREE.Mesh(new THREE.BufferGeometry(), stage.basic('text'));
    this.angleLabel = stage.label('', 'note');
    scene.add(this.angleArc, this.angleLabel);

    // The block, with a stripe so you can see it slide rather than roll.
    const body = new THREE.Mesh(
      new RoundedBoxGeometry(BLOCK.long, BLOCK.tall, BLOCK.deep, 3, 0.05),
      stage.material('body', { roughness: 0.5 }),
    );
    body.castShadow = true;
    body.receiveShadow = true;
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(BLOCK.long * 0.98, 0.06, BLOCK.deep + 0.01),
      stage.material('track', { roughness: 0.5 }),
    );
    stripe.position.y = 0.1;
    this.block.add(body, stripe);
    scene.add(this.block);

    // A rope from the block's face to the grip you pull.
    const ropeMaterial = stage.material('purple', { roughness: 0.7 });
    this.rope = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1, 8), ropeMaterial);
    this.knot = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), ropeMaterial);
    scene.add(this.rope, this.knot);

    // Forces.
    const solid = { radius: 0.05, head: 0.22 };
    const part = { radius: 0.032, head: 0.17, dashed: true };
    this.gravity = new ForceArrow(stage, 'gravity', ['F', 'g'], solid);
    this.normal = new ForceArrow(stage, 'normal', ['F', 'N'], solid);
    this.friction = new ForceArrow(stage, 'friction', ['f', 's'], solid);
    this.pull = new ForceArrow(stage, 'pull', ['F', 'T'], solid);
    this.gAlong = new ForceArrow(stage, 'gravity', '<i>F</i><sub>g</sub> sin θ', part);
    this.gInto = new ForceArrow(stage, 'gravity', '<i>F</i><sub>g</sub> cos θ', part);
    for (const parts of [this.gAlong, this.gInto]) parts.label.element.classList.remove('big');

    this.angleGrip = makeGrip(stage, 0.16);
    this.pullGrip = makeGrip(stage, 0.15);
    scene.add(this.angleGrip, this.pullGrip);

    // Each handle slides in a flat sheet facing the camera's starting view.
    const sheet = (z: number) => () => new THREE.Plane(new THREE.Vector3(0, 0, 1), -z);
    stage.addHandle({
      object: this.angleGrip,
      plane: sheet(DEPTH / 2),
      hint: 'Drag up or down to tilt the ramp',
      start: () => drag.grab('angle'),
      drag: (p) => drag.angle(THREE.MathUtils.radToDeg(Math.atan2(Math.max(p.y, 0), Math.max(p.x, 0.5)))),
      end: () => drag.release('angle'),
    });
    let grabOffset = 0;
    stage.addHandle({
      object: this.block,
      plane: sheet(0),
      hint: 'Drag the block along the ramp, then let go',
      start: (p) => {
        grabOffset = this.along(p) - this.state.s;
        drag.grab('block');
      },
      drag: (p) => drag.block(this.along(p) - grabOffset),
      end: () => drag.release('block'),
    });
    stage.addHandle({
      object: this.pullGrip,
      plane: sheet(0),
      hint: 'Drag along the ramp to pull the rope: up the ramp, or past the block to pull down',
      start: () => drag.grab('pull'),
      drag: (p) => {
        const d = this.along(p) - this.state.s;
        const half = (BLOCK.long * blockSize(this.state.mass)) / 2 + ROPE_REST;
        const newtons = d > half ? (d - half) / ARROW_SCALE : d < -half ? (d + half) / ARROW_SCALE : 0;
        drag.pull(newtons);
      },
      end: () => drag.release('pull'),
    });
  }

  /** How far along the ramp (from the bottom corner) a point lies. */
  private along(p: THREE.Vector3) {
    const a = THREE.MathUtils.degToRad(this.state.angle);
    return p.x * Math.cos(a) + p.y * Math.sin(a);
  }

  view(name: '3d' | 'side') {
    if (name === 'side') this.stage.view(0, 90);
    else this.stage.view(-24, 73);
  }

  /** Moves the camera so the ramp, the block, and every arrow are in view. */
  frame(animate: boolean) {
    const st = this.state;
    const a = THREE.MathUtils.degToRad(st.angle);
    const size = blockSize(st.mass);
    const along = new THREE.Vector3(Math.cos(a), Math.sin(a), 0);
    const out = new THREE.Vector3(-Math.sin(a), Math.cos(a), 0);
    const center = along.clone().multiplyScalar(st.s).addScaledVector(out, (BLOCK.tall * size) / 2);
    const points = [
      new THREE.Vector3(-0.9, -0.2, 0),
      new THREE.Vector3(RAMP * Math.cos(a) + 0.7, RAMP * Math.sin(a) + 0.5, 0),
      new THREE.Vector3(RAMP * Math.cos(a) + 0.7, 0, 0),
      center.clone().add(new THREE.Vector3(0, -st.weight * ARROW_SCALE - 0.35, 0)),
      center.clone().addScaledVector(out, st.normal * ARROW_SCALE + 0.6),
      center.clone().addScaledVector(along, st.pull * ARROW_SCALE + Math.sign(st.pull || 1) * (ROPE_REST + 0.5)),
    ];
    const box = new THREE.Box3().setFromPoints(points);
    const middle = box.getCenter(new THREE.Vector3());
    const size3 = box.getSize(new THREE.Vector3());
    this.stage.fit(middle, Math.max(size3.x, 7.5) * 1.1, Math.max(size3.y, 3.6) * 1.1, animate);
  }

  update(state: RampState) {
    this.state = state;
    const a = THREE.MathUtils.degToRad(state.angle);
    const along = new THREE.Vector3(Math.cos(a), Math.sin(a), 0);
    const out = new THREE.Vector3(-Math.sin(a), Math.cos(a), 0);
    const top = along.clone().multiplyScalar(RAMP);

    if (state.angle !== this.drawnAngle) {
      this.drawnAngle = state.angle;
      // A right-triangle wedge with its sharp corner at the origin.
      const shape = new THREE.Shape();
      shape.moveTo(0, 0);
      shape.lineTo(top.x, 0);
      shape.lineTo(top.x, Math.max(top.y, 0.002));
      shape.lineTo(0, 0);
      const geometry = new THREE.ExtrudeGeometry(shape, { depth: DEPTH, bevelEnabled: false });
      geometry.translate(0, 0, -DEPTH / 2);
      this.wedge.geometry.dispose();
      this.wedge.geometry = geometry;

      // The angle's arc, drawn on the front of the wedge.
      const r = 1.1;
      this.angleArc.geometry.dispose();
      this.angleArc.geometry = new THREE.RingGeometry(r - 0.015, r + 0.015, 48, 1, 0, Math.max(a, 0.0001));
      this.angleArc.position.set(0, 0.004, DEPTH / 2 + 0.005);
      this.angleArc.visible = state.angle >= 3;
      const mid = Math.max(a / 2, THREE.MathUtils.degToRad(7));
      this.angleLabel.position.set(Math.cos(mid) * (r + 0.55), Math.sin(mid) * (r + 0.25) + 0.04, DEPTH / 2);
      this.angleLabel.element.textContent = `θ = ${Math.round(state.angle)}°`;

      this.stopper.position.copy(along.clone().multiplyScalar(STOP / 2).addScaledVector(out, 0.13));
      this.stopper.rotation.z = a;
      this.angleGrip.position.copy(top).add(new THREE.Vector3(0, 0, DEPTH / 2));
    }

    // The block sits on the surface.
    const size = blockSize(state.mass);
    const halfLong = (BLOCK.long * size) / 2;
    const center = along.clone().multiplyScalar(state.s).addScaledVector(out, (BLOCK.tall * size) / 2);
    this.block.position.copy(center);
    this.block.rotation.z = a;
    this.block.scale.setScalar(size);

    // Arrows. The surface ones start a hair above the surface.
    const k = ARROW_SCALE;
    const contact = along.clone().multiplyScalar(state.s).addScaledVector(out, 0.03);
    this.gravity.set(center, new THREE.Vector3(0, -state.weight * k, 0));
    this.normal.set(contact, out.clone().multiplyScalar(state.normal * k), true, 0.32);
    this.friction.setSymbol(['f', state.frictionKind === 'static' ? 's' : 'k']);
    // Friction starts at the edge of the bottom face it points past, so it isn't hidden under the block.
    const edge = contact.clone().addScaledVector(along, Math.sign(state.friction) * halfLong);
    this.friction.set(edge, along.clone().multiplyScalar(state.friction * k), true, 0.32);
    this.gAlong.set(center, along.clone().multiplyScalar(-state.weight * Math.sin(a) * k), state.showParts, 0.45);
    this.gInto.set(center, out.clone().multiplyScalar(-state.weight * Math.cos(a) * k), state.showParts, 0.45);

    // The rope is tied to whichever face it pulls from; the grip sits at its free end.
    const pulling = Math.abs(state.pull) > 0.05;
    const dir = state.pull < 0 ? -1 : 1;
    const face = center.clone().addScaledVector(along, dir * halfLong);
    const pullVector = along.clone().multiplyScalar(state.pull * k);
    this.pull.set(face, pullVector, pulling, 0.34);
    const end = face.clone().add(pullVector).addScaledVector(along, dir * ROPE_REST);
    this.pullGrip.position.copy(end);
    const length = face.distanceTo(end);
    this.rope.position.copy(face).lerp(end, 0.5);
    this.rope.scale.set(1, length, 1);
    this.rope.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.clone().multiplyScalar(dir));
    this.knot.position.copy(face);

    this.stage.requestRender();
  }
}
