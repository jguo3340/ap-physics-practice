// The 3D scene for "One cart, three graphs": a cart on a track, with arrows for
// its velocity and acceleration. The cart and both arrow tips can be dragged.
// src/scripts/visuals/motion.ts runs the physics and the graphs.

import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Arrow3D, Stage3D, THREE, fmt, makeGrip } from './scene3d';

const TRACK = 10;
const RAIL_TOP = 0.12;
const WHEEL = 0.2;
/** Arrow length in meters for each m/s of velocity and each m/s² of acceleration. */
const V_LENGTH = 1.4;
const A_LENGTH = 2.6;
const V_HEIGHT = 1.55;
const A_HEIGHT = 2.35;

export interface CartState {
  t: number;
  x: number;
  v: number;
  a: number;
  x0: number;
  /** Where the cart was at each whole second, or null to hide the dots. */
  dots: number[] | null;
}

export interface CartDrag {
  /** A drag is starting; restart the motion from where the cart is now. */
  grab: () => void;
  x0: (x: number) => void;
  v0: (v: number) => void;
  a: (a: number) => void;
  release: () => void;
}

export class CartScene {
  stage: Stage3D;
  private cart = new THREE.Group();
  private wheels: THREE.Mesh[] = [];
  private vArrow: Arrow3D;
  private aArrow: Arrow3D;
  private vGrip: THREE.Group;
  private aGrip: THREE.Group;
  private vLabel;
  private aLabel;
  private dx: Arrow3D;
  private dxLabel;
  private start: THREE.Mesh;
  private dots = new THREE.Group();
  private dotMesh: THREE.InstancedMesh;
  private state: CartState = { t: 0, x: 0, v: 0, a: 0, x0: 0, dots: null };

  constructor(container: HTMLElement, drag: CartDrag) {
    const stage = new Stage3D(container, {
      height: (w) => (w < 520 ? 200 : 290),
      target: new THREE.Vector3(0, 0.7, 0),
      azimuth: -14,
      polar: 70,
      maxAzimuth: 60,
      minPolar: 30,
      maxPolar: 86,
    });
    this.stage = stage;
    const { scene } = stage;

    stage.sun.position.set(5, 16, 9);
    const shadow = stage.sun.shadow.camera;
    shadow.left = -14;
    shadow.right = 14;
    shadow.top = 8;
    shadow.bottom = -8;
    shadow.updateProjectionMatrix();

    // Floor.
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), stage.material('ground', { roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    // Track with a tick every meter along its front edge, and a bumper at each end.
    const track = new THREE.Mesh(new THREE.BoxGeometry(2 * TRACK + 0.8, RAIL_TOP, 1.3), stage.material('track', { roughness: 0.5, metalness: 0.2 }));
    track.position.y = RAIL_TOP / 2;
    track.receiveShadow = true;
    track.castShadow = true;
    scene.add(track);
    const tickMaterial = stage.material('text');
    for (let x = -TRACK; x <= TRACK; x++) {
      const big = x % 5 === 0;
      const tick = new THREE.Mesh(new THREE.BoxGeometry(big ? 0.07 : 0.04, 0.01, big ? 0.42 : 0.24), tickMaterial);
      tick.position.set(x, RAIL_TOP + 0.005, 0.65 - (big ? 0.21 : 0.12));
      scene.add(tick);
      if (big) {
        const label = stage.label(fmt(x, 0), 'tick');
        label.position.set(x, 0, 1.25);
        scene.add(label);
      }
    }
    const axis = stage.label('<i>x</i> (m)', 'tick');
    axis.position.set(TRACK - 1.2, 0, 1.25);
    scene.add(axis);
    const bumperMaterial = stage.material('body');
    for (const side of [-1, 1]) {
      const bumper = new THREE.Mesh(new RoundedBoxGeometry(0.3, 0.7, 1.3, 2, 0.06), bumperMaterial);
      bumper.position.set(side * (TRACK + 0.55), 0.35, 0);
      bumper.castShadow = true;
      scene.add(bumper);
    }

    // The cart: a rounded body on four wheels.
    const body = new THREE.Mesh(new RoundedBoxGeometry(1.6, 0.6, 1.0, 3, 0.14), stage.material('body', { roughness: 0.4 }));
    body.position.y = WHEEL * 2 + 0.22;
    body.castShadow = true;
    this.cart.add(body);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.09, 1.02), stage.material('accent', { roughness: 0.4 }));
    stripe.position.y = body.position.y + 0.04;
    this.cart.add(stripe);
    const wheelGeometry = new THREE.CylinderGeometry(WHEEL, WHEEL, 0.12, 24);
    wheelGeometry.rotateX(Math.PI / 2);
    const wheelMaterial = stage.material('text', { roughness: 0.8 });
    const hubMaterial = stage.material('muted');
    for (const wx of [-0.5, 0.5]) {
      for (const wz of [-0.52, 0.52]) {
        const wheel = new THREE.Mesh(wheelGeometry, wheelMaterial);
        wheel.position.set(wx, WHEEL, wz);
        wheel.castShadow = true;
        const hub = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.04, 0.13), hubMaterial);
        wheel.add(hub);
        this.cart.add(wheel);
        this.wheels.push(wheel);
      }
    }
    this.cart.position.y = RAIL_TOP;
    scene.add(this.cart);

    // Velocity (blue) and acceleration (red) arrows above the cart, each with a grip on its tip.
    this.vArrow = new Arrow3D(stage.material('accent', { roughness: 0.35 }), 0.09, 0.42);
    this.aArrow = new Arrow3D(stage.material('highlight', { roughness: 0.35 }), 0.09, 0.42);
    scene.add(this.vArrow.group, this.aArrow.group);
    this.vGrip = makeGrip(stage, 0.2);
    this.aGrip = makeGrip(stage, 0.2);
    scene.add(this.vGrip, this.aGrip);
    this.vLabel = stage.label('<i>v</i>', 'v big');
    this.aLabel = stage.label('<i>a</i>', 'a big');
    scene.add(this.vLabel, this.aLabel);

    // Where the cart started, and its displacement since then, along the front of the track.
    this.start = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.6, 12), stage.material('green'));
    scene.add(this.start);
    this.dx = new Arrow3D(stage.material('green', { roughness: 0.4 }), 0.05, 0.3);
    scene.add(this.dx.group);
    this.dxLabel = stage.label('', 'g');
    scene.add(this.dxLabel);

    // A dot on the track for each whole second (a motion map).
    this.dotMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.09, 16, 10), stage.material('muted'), 12);
    this.dotMesh.count = 0;
    this.dots.add(this.dotMesh);
    scene.add(this.dots);

    // Dragging. Each handle slides along an upright plane through the track that
    // faces the camera as much as it can.
    const plane = (height: number) => () => {
      const normal = stage.camera.getWorldDirection(new THREE.Vector3());
      normal.x = 0;
      if (normal.lengthSq() < 1e-6) normal.set(0, 0, 1);
      normal.normalize();
      return new THREE.Plane().setFromNormalAndCoplanarPoint(normal, new THREE.Vector3(0, height, 0));
    };
    let grabOffset = 0;
    stage.addHandle({
      object: this.cart,
      plane: plane(0.6),
      hint: 'Drag the cart to change where it starts',
      start: (p) => {
        drag.grab();
        grabOffset = p.x - this.state.x;
      },
      drag: (p) => drag.x0(p.x - grabOffset),
      end: drag.release,
    });
    stage.addHandle({
      object: this.vGrip,
      plane: plane(V_HEIGHT),
      hint: 'Drag the tip to change the velocity',
      start: drag.grab,
      drag: (p) => drag.v0((p.x - this.state.x) / V_LENGTH),
      end: drag.release,
    });
    stage.addHandle({
      object: this.aGrip,
      plane: plane(A_HEIGHT),
      hint: 'Drag the tip to change the acceleration',
      start: drag.grab,
      drag: (p) => drag.a((p.x - this.state.x) / A_LENGTH),
      end: drag.release,
    });

    stage.setFog(30, 90);
    stage.fit(new THREE.Vector3(0, 0.7, 0), 2 * TRACK + 2, 3.4, false);
  }

  view(name: '3d' | 'side') {
    if (name === 'side') this.stage.view(0, 84);
    else this.stage.view(-14, 70);
  }

  update(state: CartState) {
    this.state = state;
    const { x, v, a, x0 } = state;
    this.cart.position.x = x;
    // Wheels roll: turned by distance ÷ radius.
    for (const wheel of this.wheels) wheel.rotation.z = -x / WHEEL;

    const vFrom = new THREE.Vector3(x, V_HEIGHT, 0);
    const vVec = new THREE.Vector3(v * V_LENGTH, 0, 0);
    this.vArrow.set(vFrom, vVec);
    this.vGrip.position.copy(vFrom).add(vVec);
    this.vLabel.position.copy(this.vGrip.position).add(new THREE.Vector3(v >= 0 ? 0.45 : -0.45, 0.25, 0));

    const aFrom = new THREE.Vector3(x, A_HEIGHT, 0);
    const aVec = new THREE.Vector3(a * A_LENGTH, 0, 0);
    this.aArrow.set(aFrom, aVec);
    this.aGrip.position.copy(aFrom).add(aVec);
    this.aLabel.position.copy(this.aGrip.position).add(new THREE.Vector3(a >= 0 ? 0.45 : -0.45, 0.25, 0));

    this.start.position.set(x0, 0.3, 0.95);
    this.dx.set(new THREE.Vector3(x0, 0.2, 0.95), new THREE.Vector3(x - x0, 0, 0));
    this.dxLabel.position.set((x0 + x) / 2, 0.2, 1.75);
    this.dxLabel.element.innerHTML = `Δ<i>x</i> = ${fmt(x - x0)} m`;
    this.dxLabel.visible = Math.abs(x - x0) > 0.05;

    const matrix = new THREE.Matrix4();
    const dots = state.dots ?? [];
    dots.forEach((dx, i) => {
      matrix.makeTranslation(dx, RAIL_TOP + 0.09, -0.15);
      this.dotMesh.setMatrixAt(i, matrix);
    });
    this.dotMesh.count = Math.min(dots.length, 12);
    this.dotMesh.instanceMatrix.needsUpdate = true;

    this.stage.requestRender();
  }
}
