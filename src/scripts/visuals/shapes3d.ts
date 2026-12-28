// 3D pieces shared by the Unit 2 (forces) visuals: labeled force arrows in
// the force colors, a coil spring that can stretch, and slotted weights.

import { Arrow3D, Stage3D, THREE, type Role } from './scene3d';
import { symbolHtml, type ForceKind } from './fbd';

export { symbolHtml };

export const FORCE_ROLE: Record<ForceKind, Role> = {
  gravity: 'highlight',
  normal: 'accent',
  friction: 'green',
  pull: 'purple',
  applied: 'handle',
};

const LABEL_CLASS: Record<ForceKind, string> = {
  gravity: 'a',
  normal: 'v',
  friction: 'g',
  pull: 'p',
  applied: 'h',
};

/**
 * One force arrow in 3D with its symbol at the tip. Force arrows are drawn on
 * top of everything, the way they are drawn on top of a picture in a textbook:
 * gravity on a block sitting on the floor points into the floor, and should
 * still be seen.
 */
export class ForceArrow {
  arrow: Arrow3D;
  label: ReturnType<Stage3D['label']>;

  constructor(
    stage: Stage3D,
    public kind: ForceKind,
    /** The symbol in pieces (every second piece is a subscript), or ready-made HTML. */
    symbol: string[] | string,
    options: { radius?: number; head?: number; dashed?: boolean } = {},
  ) {
    const material = stage.material(FORCE_ROLE[kind], {
      roughness: 0.4,
      transparent: options.dashed,
      opacity: options.dashed ? 0.5 : 1,
      depthTest: false,
      depthWrite: false,
    });
    this.arrow = new Arrow3D(material, options.radius ?? 0.05, options.head ?? 0.22);
    this.arrow.group.traverse((o) => {
      o.renderOrder = options.dashed ? 9 : 10;
      o.castShadow = false;
    });
    this.label = stage.label('', `${LABEL_CLASS[kind]} big`);
    this.setSymbol(symbol);
    stage.scene.add(this.arrow.group, this.label);
  }

  setSymbol(symbol: string[] | string) {
    const html = typeof symbol === 'string' ? symbol : symbolHtml(symbol);
    if (this.label.element.innerHTML !== html) this.label.element.innerHTML = html;
  }

  /**
   * Draws the arrow from `from` along `vector` (already in meters), with the
   * label `labelGap` past the tip, or, when labelGap is negative, behind the tail.
   */
  set(from: THREE.Vector3, vector: THREE.Vector3, visible = true, labelGap = 0.3) {
    const show = visible && vector.length() > 0.04;
    this.arrow.group.visible = show;
    this.label.visible = show;
    if (!show) return;
    this.arrow.set(from, vector);
    const dir = vector.clone().normalize();
    if (labelGap >= 0) this.label.position.copy(from).add(vector).addScaledVector(dir, labelGap);
    else this.label.position.copy(from).addScaledVector(dir, labelGap);
  }

  hide() {
    this.arrow.group.visible = false;
    this.label.visible = false;
  }
}

/** A helix that runs from (0, 0, 0) straight down to (0, −length, 0), with short straight ends. */
class Helix extends THREE.Curve<THREE.Vector3> {
  constructor(
    private length: number,
    private radius: number,
    private coils: number,
  ) {
    super();
  }

  getPoint(t: number, target = new THREE.Vector3()) {
    const lead = 0.08; // the straight bits at each end, as a share of the length
    if (t < lead || t > 1 - lead) return target.set(0, -this.length * t, 0);
    const k = (t - lead) / (1 - 2 * lead);
    const angle = k * this.coils * Math.PI * 2;
    // Ease the radius in and out so the coil meets the straight ends smoothly.
    const r = this.radius * Math.min(1, k * 12, (1 - k) * 12);
    return target.set(Math.sin(angle) * r, -this.length * t, Math.cos(angle) * r);
  }
}

/** A coil spring hanging down from its group's origin. setLength() stretches it. */
export class Spring3D {
  group = new THREE.Group();
  private mesh: THREE.Mesh;
  private length = -1;

  constructor(
    stage: Stage3D,
    private radius = 0.22,
    private coils = 12,
    private wire = 0.025,
  ) {
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), stage.material('steel', { roughness: 0.3, metalness: 0.6 }));
    this.mesh.castShadow = true;
    this.group.add(this.mesh);
  }

  setLength(length: number) {
    if (Math.abs(length - this.length) < 1e-4) return;
    this.length = length;
    this.mesh.geometry.dispose();
    this.mesh.geometry = new THREE.TubeGeometry(new Helix(length, this.radius, this.coils), this.coils * 18, this.wire, 8);
  }
}

/** A slotted weight: a short cylinder with its mass written on it. */
export function makeWeight(stage: Stage3D, kg: number, radius = 0.16) {
  const height = 0.05 + 0.05 * kg;
  const group = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, height, 32),
    stage.material('steel', { roughness: 0.35, metalness: 0.55 }),
  );
  body.castShadow = true;
  body.receiveShadow = true;
  body.position.y = height / 2;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.008, 6, 32), stage.material('muted'));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = height;
  group.add(body, rim);
  group.userData.height = height;
  group.userData.kg = kg;
  return group;
}

// ---- Draggable weights ------------------------------------------------------

/** A place weights can be stacked: on a block, on a hanger. */
export interface WeightSpot {
  name: string;
  /** Where the bottom of the stack sits, right now. */
  base: () => THREE.Vector3;
}

interface Disc {
  kg: number;
  mesh: THREE.Group;
  /** The spot it's stacked on, or '' for the tray. */
  on: string;
  /** Its place in the tray. */
  home: THREE.Vector3;
}

/**
 * A set of slotted weights in a tray. Drag one onto a spot to stack it there,
 * drag it off (or click it) to put it back. Clicking one in the tray stacks it
 * on the first spot.
 */
export class WeightSet {
  private discs: Disc[] = [];
  private dragging: Disc | null = null;
  private moved = false;
  private startPoint = new THREE.Vector3();

  constructor(
    private stage: Stage3D,
    kgs: number[],
    /** Where the tray's weights sit, left to right. */
    tray: (index: number) => THREE.Vector3,
    private spots: WeightSpot[],
    /** The flat sheet a weight slides in while dragged. */
    plane: () => THREE.Plane,
    events: { grab: () => void; change: () => void; release: () => void },
    radius = 0.16,
  ) {
    kgs.forEach((kg, i) => {
      const mesh = makeWeight(stage, kg, radius);
      const label = stage.label(`${kg} kg`, 'tick weight-label');
      label.position.set(0, mesh.userData.height + 0.06, 0);
      mesh.add(label);
      stage.scene.add(mesh);
      const disc: Disc = { kg, mesh, on: '', home: tray(i) };
      this.discs.push(disc);
      stage.addHandle({
        object: mesh,
        plane,
        hint: 'Drag onto a block to add it, or off to take it away',
        start: (p) => {
          this.dragging = disc;
          this.moved = false;
          this.startPoint.copy(p);
          events.grab();
        },
        drag: (p) => {
          if (p.distanceTo(this.startPoint) > 0.05) this.moved = true;
          if (!this.moved) return;
          mesh.position.copy(p).add(new THREE.Vector3(0, -mesh.userData.height / 2, 0));
          stage.requestRender();
        },
        end: () => {
          const point = mesh.position.clone().add(new THREE.Vector3(0, mesh.userData.height / 2, 0));
          if (!this.moved) {
            // A click: tray → first spot, spot → tray.
            disc.on = disc.on ? '' : this.spots[0].name;
          } else {
            disc.on = this.nearest(point);
          }
          this.dragging = null;
          this.layout();
          events.change();
          events.release();
        },
      });
    });
    this.layout();
  }

  /** The spot closest to a point, if the point is close enough to drop there. */
  private nearest(point: THREE.Vector3) {
    let best = '';
    let bestDistance = 0.75;
    for (const spot of this.spots) {
      const top = spot.base().add(new THREE.Vector3(0, this.stackHeight(spot.name) / 2, 0));
      const d = Math.hypot(point.x - top.x, (point.y - top.y) * 0.7);
      if (d < bestDistance) {
        bestDistance = d;
        best = spot.name;
      }
    }
    return best;
  }

  private stackHeight(name: string) {
    return this.discs.filter((d) => d.on === name && d !== this.dragging).reduce((h, d) => h + d.mesh.userData.height, 0);
  }

  /** Total mass stacked on a spot, in kg. */
  massOn(name: string) {
    return this.discs.filter((d) => d.on === name).reduce((m, d) => m + d.kg, 0);
  }

  /** Stacks weight number `index` on a spot ('' for the tray). */
  put(index: number, spot: string) {
    this.discs[index].on = spot;
    this.layout();
  }

  /** Puts every weight back in the tray. */
  clear() {
    for (const d of this.discs) d.on = '';
    this.layout();
  }

  /** Puts weights where they belong: stacked on their spots, or in the tray. Call it whenever a spot moves. */
  layout() {
    for (const spot of this.spots) {
      let y = 0;
      for (const d of this.discs) {
        if (d.on !== spot.name || d === this.dragging) continue;
        d.mesh.position.copy(spot.base()).add(new THREE.Vector3(0, y, 0));
        y += d.mesh.userData.height;
      }
    }
    for (const d of this.discs) if (!d.on && d !== this.dragging) d.mesh.position.copy(d.home);
    this.stage.requestRender();
  }
}

// ---- A system's boundary ----------------------------------------------------

/** A see-through box with a dashed outline, drawn around whatever is "the system". */
export class SystemBox {
  group = new THREE.Group();
  private fill: THREE.Mesh;
  private edges: ReturnType<Stage3D['line']>[] = [];

  constructor(private stage: Stage3D) {
    this.fill = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      stage.basic('accent', { transparent: true, opacity: 0.08, depthWrite: false }),
    );
    this.fill.renderOrder = 5;
    this.group.add(this.fill);
    for (let i = 0; i < 6; i++) {
      const line = stage.line('accent', 2, { dashed: true, dash: 0.12, gap: 0.09, opacity: 0.9 });
      this.edges.push(line);
      this.group.add(line);
    }
    stage.scene.add(this.group);
  }

  /** Draws the box around `box`, a little larger. */
  set(box: THREE.Box3 | null, pad = 0.12) {
    this.group.visible = !!box;
    if (!box) return;
    const min = box.min.clone().subScalar(pad);
    const max = box.max.clone().addScalar(pad);
    const size = max.clone().sub(min);
    this.fill.scale.copy(size);
    this.fill.position.copy(min).add(max).multiplyScalar(0.5);
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x ? max.x : min.x, y ? max.y : min.y, z ? max.z : min.z);
    const loops = [
      [v(0, 0, 0), v(1, 0, 0), v(1, 0, 1), v(0, 0, 1), v(0, 0, 0)],
      [v(0, 1, 0), v(1, 1, 0), v(1, 1, 1), v(0, 1, 1), v(0, 1, 0)],
      [v(0, 0, 0), v(0, 1, 0)],
      [v(1, 0, 0), v(1, 1, 0)],
      [v(1, 0, 1), v(1, 1, 1)],
      [v(0, 0, 1), v(0, 1, 1)],
    ];
    loops.forEach((points, i) => this.stage.setLine(this.edges[i], points));
  }
}
