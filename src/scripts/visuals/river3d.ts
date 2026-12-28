// The 3D scene for "Boat crossing a river". The river flows toward +x and is
// WIDTH meters across; the boat starts at a dock on the near bank (+z side, by
// the camera) and crosses toward the far bank (−z).
// Drag the tip of the boat's blue arrow to steer it and set its speed, and drag
// the tip of the green current arrow to change how fast the river flows.
// src/scripts/visuals/river.ts runs the physics.

import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Line2 } from 'three/addons/lines/Line2.js';
import { Arrow3D, Stage3D, THREE, fmt, makeGrip } from './scene3d';

export const WIDTH = 30;
const HALF = WIDTH / 2;
/** Meters of arrow for each m/s. */
const KV = 3.6;
const ARROW_Y = 1.3;

export interface Crossing {
  boat: number;
  heading: number;
  current: number;
}

export interface Solution {
  bwx: number;
  bwy: number;
  bgx: number;
  time: number;
  drift: number;
}

export interface RiverState {
  t: number;
  crossing: Crossing;
  s: Solution;
  frame: 'shore' | 'water';
  vectors: boolean;
}

export interface RiverDrag {
  grab: () => void;
  steer: (speed: number, heading: number) => void;
  current: (speed: number) => void;
  release: () => void;
}

/** Ripple marks, drawn once, that tile across the water and drift with it. */
function rippleTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  const marks = [
    [30, 40],
    [150, 20],
    [90, 110],
    [210, 130],
    [40, 190],
    [160, 220],
  ];
  for (const [x, y] of marks) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + 12, y - 9, x + 24, y);
    ctx.quadraticCurveTo(x + 36, y + 9, x + 48, y);
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

export class RiverScene {
  stage: Stage3D;
  /** Everything that floats with the water: its ripples and the boat's wake as seen from the water. */
  private water = new THREE.Group();
  private ripples: THREE.Texture;
  private rippleTile = 12;
  private span = 400;
  private land = new THREE.Group();
  private boat = new THREE.Group();
  private bw: Arrow3D;
  private wg: Arrow3D;
  private bg: Arrow3D;
  private bwLabel;
  private wgLabel;
  private bgLabel;
  private steerGrip: THREE.Group;
  private currentArrow: Arrow3D;
  private currentGrip: THREE.Group;
  private currentLabel;
  private shoreArrow: Arrow3D;
  private shoreLabel;
  private landing: THREE.Mesh;
  private landingLabel;
  private groundTrail: Line2;
  private groundAhead: Line2;
  private waterTrail: Line2;
  private waterAhead: Line2;
  /** How far the camera has been carried along by the water. */
  private ride = 0;
  private currentAnchor = new THREE.Vector3(-20, 0.25, HALF - 4);

  constructor(container: HTMLElement, drag: RiverDrag) {
    const stage = new Stage3D(container, {
      height: (w) => (w < 520 ? 300 : 380),
      target: new THREE.Vector3(5, 0, 0),
      azimuth: -12,
      polar: 52,
      maxAzimuth: 60,
      minPolar: 1,
      maxPolar: 80,
    });
    this.stage = stage;
    const { scene } = stage;
    stage.setFog(140, 420);
    stage.sun.position.set(30, 80, 40);
    stage.sun.target.position.set(0, 0, 0);
    const cam = stage.sun.shadow.camera;
    cam.left = -90;
    cam.right = 90;
    cam.top = 60;
    cam.bottom = -60;
    cam.far = 250;
    cam.updateProjectionMatrix();

    // Water, and the ripples that ride on it.
    const water = new THREE.Mesh(new THREE.PlaneGeometry(this.span * 2, WIDTH + 2), stage.material('water', { roughness: 0.25, metalness: 0.1 }));
    water.rotation.x = -Math.PI / 2;
    water.receiveShadow = true;
    scene.add(water);
    this.ripples = rippleTexture();
    this.ripples.repeat.set((this.span * 2) / this.rippleTile, WIDTH / this.rippleTile);
    const rippleMaterial = stage.basic('board', { map: this.ripples, transparent: true, opacity: 0.55, depthWrite: false });
    const rippleMesh = new THREE.Mesh(new THREE.PlaneGeometry(this.span * 2, WIDTH), rippleMaterial);
    rippleMesh.rotation.x = -Math.PI / 2;
    rippleMesh.position.y = 0.02;
    scene.add(rippleMesh);
    scene.add(this.water);

    // The banks, with a post every 10 m, a dock where the boat starts, and a flag straight across.
    const grass = stage.material('grass', { roughness: 0.95 });
    for (const side of [1, -1]) {
      const bank = new THREE.Mesh(new THREE.BoxGeometry(this.span * 2, 1.2, 40), grass);
      bank.position.set(0, 0, side * (HALF + 20));
      bank.receiveShadow = true;
      this.land.add(bank);
    }
    const postMaterial = stage.material('wood', { roughness: 0.8 });
    const postGeometry = new THREE.CylinderGeometry(0.18, 0.18, 1.4, 10);
    for (let x = -this.span; x <= this.span; x += 10) {
      for (const side of [1, -1]) {
        const post = new THREE.Mesh(postGeometry, postMaterial);
        post.position.set(x, 1.1, side * (HALF + 0.6));
        post.castShadow = true;
        this.land.add(post);
      }
    }
    const dock = new THREE.Mesh(new RoundedBoxGeometry(5, 0.4, 4, 2, 0.08), postMaterial);
    dock.position.set(0, 0.45, HALF + 0.6);
    dock.castShadow = true;
    dock.receiveShadow = true;
    this.land.add(dock);
    const startLabel = stage.label('start', 'tick');
    startLabel.position.set(0, 0.6, HALF + 4);
    this.land.add(startLabel);
    const flagPole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 4, 8), stage.material('text'));
    flagPole.position.set(0, 2.6, -HALF - 1);
    flagPole.castShadow = true;
    const flagShape = new THREE.Shape();
    flagShape.moveTo(0, 0);
    flagShape.lineTo(2.2, -0.7);
    flagShape.lineTo(0, -1.4);
    const flag = new THREE.Mesh(new THREE.ShapeGeometry(flagShape), stage.material('highlight', { side: THREE.DoubleSide }));
    flag.position.set(0.1, 4.5, -HALF - 1);
    flag.castShadow = true;
    this.land.add(flagPole, flag);
    const across = stage.label('straight across', 'tick');
    across.position.set(0, 5.4, -HALF - 1);
    this.land.add(across);
    this.landing = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.1, 24), stage.material('green'));
    this.landingLabel = stage.label('', 'g');
    this.land.add(this.landing, this.landingLabel);
    scene.add(this.land);

    // The boat: a pointed hull with a seat, built pointing toward −z (across the river).
    const hullShape = new THREE.Shape();
    hullShape.moveTo(0, 2.4);
    hullShape.bezierCurveTo(1.1, 1.4, 1.1, -1.2, 0.9, -1.9);
    hullShape.lineTo(-0.9, -1.9);
    hullShape.bezierCurveTo(-1.1, -1.2, -1.1, 1.4, 0, 2.4);
    const hullGeometry = new THREE.ExtrudeGeometry(hullShape, { depth: 0.7, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 2 });
    hullGeometry.rotateX(Math.PI / 2); // shape's +y becomes −z, extrusion goes down
    hullGeometry.translate(0, 0.75, 0);
    const hull = new THREE.Mesh(hullGeometry, stage.material('body', { roughness: 0.45 }));
    hull.castShadow = true;
    const seat = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.15, 0.5), stage.material('accent'));
    seat.position.set(0, 0.8, 0.3);
    this.boat.add(hull, seat);
    this.boat.scale.setScalar(1.6);
    scene.add(this.boat);

    // Velocity arrows on the boat: boat-in-water (blue) + water-on-shore (green) = boat-on-shore (dark).
    this.bw = new Arrow3D(stage.material('accent', { roughness: 0.35 }), 0.22, 1.3);
    this.wg = new Arrow3D(stage.material('green', { roughness: 0.35 }), 0.22, 1.3);
    this.bg = new Arrow3D(stage.material('text', { roughness: 0.35 }), 0.26, 1.4);
    scene.add(this.bw.group, this.wg.group, this.bg.group);
    this.bwLabel = stage.label('<i>v</i><sub>boat, water</sub>', 'v');
    this.wgLabel = stage.label('<i>v</i><sub>water, shore</sub>', 'g');
    this.bgLabel = stage.label('<i>v</i><sub>boat, shore</sub>', '');
    scene.add(this.bwLabel, this.wgLabel, this.bgLabel);
    this.steerGrip = makeGrip(stage, 0.7);
    scene.add(this.steerGrip);

    // A big current arrow on the water near the bank, with a grip on its tip.
    this.currentArrow = new Arrow3D(stage.material('green', { roughness: 0.35 }), 0.22, 1.2);
    this.currentGrip = makeGrip(stage, 0.6);
    this.currentLabel = stage.label('', 'g');
    scene.add(this.currentArrow.group, this.currentGrip, this.currentLabel);

    // Seen from the water, the shore is what moves: an arrow for that.
    this.shoreArrow = new Arrow3D(stage.material('green', { roughness: 0.35 }), 0.2, 1.1);
    this.shoreLabel = stage.label('the shore moves this way', 'g');
    this.water.add(this.shoreArrow.group, this.shoreLabel);

    this.groundTrail = stage.line('text', 3);
    this.groundAhead = stage.line('muted', 2, { dashed: true, dash: 0.8, gap: 1 });
    this.waterTrail = stage.line('accent', 3);
    this.waterAhead = stage.line('accent', 2, { dashed: true, dash: 0.8, gap: 1 });
    scene.add(this.groundTrail, this.groundAhead);
    this.water.add(this.waterTrail, this.waterAhead);

    // Dragging on a flat plane at arrow height.
    const flat = (y: number) => () => new THREE.Plane(new THREE.Vector3(0, 1, 0), -y);
    stage.addHandle({
      object: this.steerGrip,
      plane: flat(ARROW_Y),
      hint: 'Drag to steer: the direction sets where the boat points, the length sets its speed',
      start: drag.grab,
      drag: (p) => {
        const dx = p.x - this.boat.position.x;
        const dz = p.z - this.boat.position.z;
        const heading = THREE.MathUtils.radToDeg(Math.atan2(-dx, -dz));
        drag.steer(Math.hypot(dx, dz) / KV, heading);
      },
      end: drag.release,
    });
    stage.addHandle({
      object: this.currentGrip,
      plane: flat(this.currentAnchor.y),
      hint: 'Drag to change how fast the river flows',
      start: drag.grab,
      drag: (p) => drag.current((p.x - (this.currentAnchor.x + this.ride)) / KV),
      end: drag.release,
    });
  }

  view(name: '3d' | 'above') {
    if (name === 'above') this.stage.view(0, 1);
    else this.stage.view(-12, 52);
  }

  /** Frames the whole crossing as seen from either the shore or the water. */
  layout(state: RiverState, animate: boolean) {
    const { s, crossing } = state;
    const xs = [0, s.drift, s.bwx * s.time, -crossing.current * s.time];
    const lo = Math.min(...xs);
    const hi = Math.max(...xs);
    const span = Math.max(hi - lo + 24, 56);
    this.currentAnchor.x = lo - 6;
    this.stage.fit(new THREE.Vector3((lo + hi) / 2 + this.ride, 0, 0), span, WIDTH + 14, animate);
    this.update(state);
  }

  update(state: RiverState) {
    const { t, crossing, s, frame, vectors } = state;
    const vw = crossing.current;

    // The water (ripples and the water's own copy of the wake) moves downstream.
    const drift = vw * t;
    this.water.position.x = drift;
    this.ripples.offset.x = -drift / this.rippleTile;

    // Riding with the water: carry the camera along at the current's speed.
    const ride = frame === 'water' ? drift : 0;
    if (ride !== this.ride) {
      this.stage.shift(ride - this.ride);
      this.ride = ride;
    }

    // The boat, pointing where it's steered, at its place on the river.
    const bx = s.bgx * t;
    const bz = HALF - s.bwy * t;
    this.boat.position.set(bx, 0, bz);
    this.boat.rotation.y = THREE.MathUtils.degToRad(crossing.heading);

    // Wakes: the path over the riverbed (from the shore) and over the water (from the raft).
    const groundAt = (time: number) => new THREE.Vector3(s.bgx * time, 0.15, HALF - s.bwy * time);
    const waterAt = (time: number) => new THREE.Vector3(s.bwx * time, 0.15, HALF - s.bwy * time);
    const shore = frame === 'shore';
    this.stage.setLine(this.groundTrail, t > 0 && shore ? [groundAt(0), groundAt(t)] : []);
    this.stage.setLine(this.groundAhead, shore && t < s.time ? [groundAt(t), groundAt(s.time)] : []);
    this.stage.setLine(this.waterTrail, t > 0 && !shore ? [waterAt(0), waterAt(t)] : []);
    this.stage.setLine(this.waterAhead, !shore && t < s.time ? [waterAt(t), waterAt(s.time)] : []);

    // Where it lands on the far bank.
    const lands = Math.abs(s.drift) > 1.5;
    this.landing.visible = lands;
    this.landingLabel.visible = lands;
    this.landing.position.set(s.drift, 0.65, -HALF - 1.5);
    this.landingLabel.position.set(s.drift, 0.7, -HALF - 3.5);
    this.landingLabel.element.textContent = `lands ${fmt(Math.abs(s.drift))} m ${s.drift > 0 ? 'downstream' : 'upstream'}`;

    // Velocity arrows, tip to tail, from the boat.
    const at = new THREE.Vector3(bx, ARROW_Y, bz);
    const bwVec = new THREE.Vector3(s.bwx, 0, -s.bwy).multiplyScalar(KV);
    const wgVec = new THREE.Vector3(vw, 0, 0).multiplyScalar(KV);
    const bwTip = at.clone().add(bwVec);
    this.bw.group.visible = vectors;
    if (vectors) this.bw.set(at, bwVec);
    this.bwLabel.visible = vectors;
    // Blue's label goes on the side away from the current, so it doesn't sit on green's.
    this.bwLabel.position.copy(at).add(bwVec.clone().multiplyScalar(0.6)).add(new THREE.Vector3(-4.2, 0, 0));
    const sum = vectors && shore && vw > 0;
    this.wg.group.visible = sum;
    this.bg.group.visible = sum;
    this.wgLabel.visible = sum;
    this.bgLabel.visible = sum;
    if (sum) {
      this.wg.set(bwTip, wgVec);
      this.bg.set(at, bwVec.clone().add(wgVec));
      this.wgLabel.position.copy(bwTip).add(wgVec.clone().multiplyScalar(0.5)).add(new THREE.Vector3(0, 0, -2.6));
      this.bgLabel.position.copy(at).add(bwVec.clone().add(wgVec).multiplyScalar(0.5)).add(new THREE.Vector3(4.6, 0, 0.6));
    }

    // Grips show until the boat sets off.
    const rest = t === 0;
    this.steerGrip.visible = rest;
    this.steerGrip.position.copy(bwTip);
    if (!vectors && rest) this.bw.set(at, bwVec);
    this.bw.group.visible = vectors || rest;

    // The current arrow near the near bank (it rides with the camera when watching from the water).
    const anchor = this.currentAnchor.clone().add(new THREE.Vector3(this.ride, 0, 0));
    this.currentArrow.set(anchor, wgVec.clone().setLength(Math.max(wgVec.length(), 0.001)));
    this.currentArrow.group.visible = vw > 0.01 && shore;
    this.currentGrip.visible = rest && shore;
    this.currentGrip.position.copy(anchor).add(wgVec);
    this.currentLabel.visible = shore;
    this.currentLabel.position.copy(anchor).add(new THREE.Vector3(wgVec.x / 2, 0, 2.2));
    this.currentLabel.element.textContent = `current ${fmt(vw)} m/s`;

    // From the water, an arrow shows the shore sliding the other way.
    const shoreMoves = !shore && vw > 0;
    this.shoreArrow.group.visible = shoreMoves;
    this.shoreLabel.visible = shoreMoves;
    if (shoreMoves) {
      // It floats with the water, as the camera does, so it stays put on screen.
      const from = new THREE.Vector3(this.currentAnchor.x + wgVec.x, 0.8, HALF + 3);
      this.shoreArrow.set(from, wgVec.clone().negate());
      this.shoreLabel.position.copy(from).add(new THREE.Vector3(-wgVec.x / 2, 0, 2.2));
    }

    this.stage.requestRender();
  }
}
