// A small 3D toolkit shared by the interactive visuals, built on three.js
// (https://threejs.org, an open-source 3D library for the web).
//
// Stage3D sets up everything a visual needs: a camera you can turn by dragging
// the empty space, soft lighting and shadows, colors that follow the site's
// light/dark switch, labels written in the site's handwriting, and "handles":
// objects you can grab and drag, like a cart or the tip of an arrow.
//
// Nothing is redrawn unless something changed, so an idle visual costs nothing.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

export { THREE };

// ---- Colors -----------------------------------------------------------------

/** Named colors. The first group comes from the site's CSS; the rest are scene colors. */
export type Role =
  | 'text'
  | 'muted'
  | 'accent'
  | 'highlight'
  | 'green'
  | 'border'
  | 'ground'
  | 'track'
  | 'body'
  | 'wood'
  | 'water'
  | 'grass'
  | 'handle'
  | 'sky'
  | 'board'
  | 'purple'
  | 'steel';

const isDark = () => document.documentElement.dataset.mode === 'dark';

function readPalette(): Record<Role, string> {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(name).trim();
  const dark = isDark();
  return {
    text: v('--text'),
    muted: v('--text-muted'),
    accent: v('--accent'),
    highlight: v('--highlight'),
    green: v('--force-green'),
    border: v('--border'),
    // A floor a shade darker than the board in light mode, lighter in dark mode.
    ground: dark ? '#2c4d43' : '#e4e9ef',
    track: dark ? '#6f8a80' : '#aab4c1',
    body: dark ? '#e9e6da' : '#3b4453',
    wood: dark ? '#9a6b42' : '#c9a27a',
    water: dark ? '#2f6474' : '#a9cbf3',
    grass: dark ? '#3f6447' : '#cfe0c3',
    // Orange in both modes, so grips never look like a force arrow.
    handle: dark ? '#ffa94d' : '#f08c00',
    // Tension, springs, and pushes (see --force-purple in visuals.css).
    purple: v('--force-purple') || (dark ? '#d2b8ff' : '#7b3fe4'),
    steel: dark ? '#c9d1d6' : '#8d98a5',
    // The air behind everything; the floor fades into it in the distance.
    sky: dark ? '#22403a' : '#f1f4f7',
    // An upright measuring board behind a scene.
    board: dark ? '#29493f' : '#fbfcfd',
  };
}

// ---- Arrows -----------------------------------------------------------------

/** A 3D arrow: a round shaft and a cone tip. set() points it from one place to another. */
export class Arrow3D {
  group = new THREE.Group();
  private shaft: THREE.Mesh;
  private head: THREE.Mesh;

  constructor(
    material: THREE.Material,
    private radius = 0.06,
    private headLength = 0.35,
  ) {
    this.shaft = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 16), material);
    this.head = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 20), material);
    this.shaft.castShadow = true;
    this.head.castShadow = true;
    this.group.add(this.shaft, this.head);
  }

  /** Points the arrow from `from` along `vector`. Hides it when it's too short to see. */
  set(from: THREE.Vector3, vector: THREE.Vector3, scale = 1) {
    const length = vector.length();
    const r = this.radius * scale;
    const minimum = r * 2;
    this.group.visible = length > minimum;
    if (!this.group.visible) return;
    const head = Math.min(this.headLength * scale, length * 0.5);
    const dir = vector.clone().normalize();
    this.group.position.copy(from);
    this.group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    this.shaft.scale.set(r, length - head, r);
    this.shaft.position.set(0, (length - head) / 2, 0);
    this.head.scale.set(r * 2.6, head, r * 2.6);
    this.head.position.set(0, length - head / 2, 0);
  }
}

// ---- Handles ----------------------------------------------------------------

export interface Handle {
  /** What you grab. Children count too. */
  object: THREE.Object3D;
  /** The flat surface the pointer slides along while dragging. */
  plane: () => THREE.Plane;
  start?: (point: THREE.Vector3) => void;
  drag: (point: THREE.Vector3) => void;
  end?: () => void;
  /** Words for the tooltip, e.g. "drag to change the velocity" */
  hint?: string;
}

// ---- The stage --------------------------------------------------------------

export interface StageOptions {
  /** Canvas height in pixels for a given width. */
  height: (width: number) => number;
  /** Where the camera looks, and from which angles at first. */
  target: THREE.Vector3;
  /** Degrees around the vertical axis (0 = straight in front) and down from straight overhead. */
  azimuth: number;
  polar: number;
  /** Field of view, in degrees, top to bottom. */
  fov?: number;
  /** How far the camera can turn around the vertical axis, in degrees each way. */
  maxAzimuth?: number;
  /** How far down toward the floor the camera can tilt, in degrees from overhead. */
  maxPolar?: number;
  minPolar?: number;
}

export class Stage3D {
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  labels: CSS2DRenderer;
  controls: OrbitControls;
  sun: THREE.DirectionalLight;
  width = 0;
  height = 0;

  private palette = readPalette();
  private materials: { material: { color: THREE.Color }; role: Role }[] = [];
  private lineMaterials: LineMaterial[] = [];
  private handles: Handle[] = [];
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private dragging: Handle | null = null;
  private hovered: Handle | null = null;
  private frameRequested = false;
  private themeListeners: (() => void)[] = [];
  private resizeListeners: ((width: number, height: number) => void)[] = [];
  /** A camera move in progress: from and to, with its start time. */
  private flight: { from: CameraState; to: CameraState; start: number; duration: number } | null = null;
  /** How far the camera sits from its target, to fit what the visual asked for. */
  private distance = 20;
  private fitSize = { width: 10, height: 6 };

  constructor(
    public container: HTMLElement,
    private options: StageOptions,
  ) {
    this.camera = new THREE.PerspectiveCamera(options.fov ?? 32, 2, 0.1, 2000);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setClearColor(this.palette.sky, 1);
    this.scene.fog = new THREE.Fog(this.palette.sky, 40, 120);
    this.renderer.domElement.classList.add('stage-canvas');
    container.appendChild(this.renderer.domElement);

    this.labels = new CSS2DRenderer();
    this.labels.domElement.classList.add('stage-labels');
    container.appendChild(this.labels.domElement);

    // Lighting: soft light from the sky, plus a "sun" that casts shadows.
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.6));
    this.sun = new THREE.DirectionalLight(0xffffff, 1.9);
    this.sun.castShadow = true;
    // Smaller shadow maps on phones: a page can hold several of these scenes.
    const shadowSize = window.innerWidth < 700 ? 1024 : 2048;
    this.sun.shadow.mapSize.set(shadowSize, shadowSize);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.radius = 4;
    this.scene.add(this.sun, this.sun.target);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.enablePan = false;
    // The wheel scrolls the page, as it does everywhere else on the site.
    this.controls.enableZoom = false;
    this.controls.rotateSpeed = 0.45;
    const maxAz = THREE.MathUtils.degToRad(options.maxAzimuth ?? 180);
    if (maxAz < Math.PI) {
      this.controls.minAzimuthAngle = -maxAz;
      this.controls.maxAzimuthAngle = maxAz;
    }
    this.controls.minPolarAngle = THREE.MathUtils.degToRad(options.minPolar ?? 0);
    this.controls.maxPolarAngle = THREE.MathUtils.degToRad(options.maxPolar ?? 86);
    this.controls.target.copy(options.target);
    this.controls.addEventListener('change', () => this.requestRender());
    this.controls.addEventListener('start', () => this.container.classList.add('turning'));
    this.controls.addEventListener('end', () => this.container.classList.remove('turning'));

    this.placeCamera({ target: options.target.clone(), azimuth: options.azimuth, polar: options.polar });
    this.listen();

    // Follow the site's light/dark switch.
    new MutationObserver(() => {
      this.palette = readPalette();
      for (const { material, role } of this.materials) material.color.set(this.palette[role]);
      this.renderer.setClearColor(this.palette.sky, 1);
      (this.scene.fog as THREE.Fog).color.set(this.palette.sky);
      for (const listener of this.themeListeners) listener();
      this.requestRender();
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-mode'] });

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
  }

  get dark() {
    return isDark();
  }

  color(role: Role) {
    return this.palette[role];
  }

  /** A material whose color follows the light/dark switch. */
  material(role: Role, options: THREE.MeshStandardMaterialParameters = {}) {
    const material = new THREE.MeshStandardMaterial({ color: this.palette[role], roughness: 0.6, metalness: 0.05, ...options });
    this.materials.push({ material, role });
    return material;
  }

  /** Thin 1-pixel lines, for grids. */
  thin(role: Role, opacity = 1) {
    const material = new THREE.LineBasicMaterial({ color: this.palette[role], transparent: opacity < 1, opacity });
    this.materials.push({ material, role });
    return material;
  }

  basic(role: Role, options: THREE.MeshBasicMaterialParameters = {}) {
    const material = new THREE.MeshBasicMaterial({ color: this.palette[role], ...options });
    this.materials.push({ material, role });
    return material;
  }

  /** A thick line in screen pixels (plain WebGL lines are always 1 pixel wide). */
  line(role: Role, width: number, options: { dashed?: boolean; dash?: number; gap?: number; opacity?: number } = {}) {
    const material = new LineMaterial({
      color: this.palette[role],
      linewidth: width,
      dashed: options.dashed ?? false,
      dashSize: options.dash ?? 0.4,
      gapSize: options.gap ?? 0.4,
      transparent: (options.opacity ?? 1) < 1,
      opacity: options.opacity ?? 1,
    });
    material.resolution.set(this.width || 1, this.height || 1);
    this.materials.push({ material, role });
    this.lineMaterials.push(material);
    const line = new Line2(new LineGeometry(), material);
    line.visible = false;
    return line;
  }

  /** Moves a line through new points. */
  setLine(line: Line2, points: THREE.Vector3[]) {
    if (points.length < 2) {
      line.visible = false;
      return;
    }
    const flat: number[] = [];
    for (const p of points) flat.push(p.x, p.y, p.z);
    line.geometry.dispose();
    line.geometry = new LineGeometry();
    line.geometry.setPositions(flat);
    if ((line.material as LineMaterial).dashed) line.computeLineDistances();
    line.visible = true;
  }

  /** A label written in the site's handwriting, placed in 3D. */
  label(text: string, className = '') {
    const el = document.createElement('div');
    el.className = `label3d ${className}`.trim();
    el.innerHTML = text;
    const object = new CSS2DObject(el);
    return object;
  }

  addHandle(handle: Handle) {
    this.handles.push(handle);
  }

  /** Where the floor starts fading into the background, and where it's gone (meters from the camera). */
  setFog(near: number, far: number) {
    const fog = this.scene.fog as THREE.Fog;
    fog.near = near;
    fog.far = far;
  }

  onTheme(listener: () => void) {
    this.themeListeners.push(listener);
  }

  onResize(listener: (width: number, height: number) => void) {
    this.resizeListeners.push(listener);
  }

  /** Draws the next frame, once, as soon as the browser is ready. */
  requestRender() {
    if (this.frameRequested) return;
    this.frameRequested = true;
    requestAnimationFrame(() => {
      this.frameRequested = false;
      let moving = false;
      if (this.flight) moving = this.stepFlight();
      if (this.controls.update()) moving = true;
      this.renderer.render(this.scene, this.camera);
      this.labels.render(this.scene, this.camera);
      if (moving) this.requestRender();
    });
  }

  /**
   * Tells the camera how big a region it should show (in meters, across and up),
   * centered on `target`. The camera keeps its angle and backs up or comes closer.
   */
  fit(target: THREE.Vector3, width: number, height: number, animate = true) {
    this.fitSize = { width, height };
    const to = { ...this.cameraState(), target: target.clone(), distance: this.distanceFor(width, height) };
    if (animate) this.flyTo(to);
    else this.placeCamera(to);
  }

  /** Turns the camera to a named angle, smoothly. */
  view(azimuth: number, polar: number, target?: THREE.Vector3) {
    this.flyTo({
      target: (target ?? this.controls.target).clone(),
      azimuth,
      polar,
      distance: this.distance,
    });
  }

  /** Slides the camera and what it looks at sideways, without animating (used to ride along with the water). */
  shift(dx: number) {
    this.controls.target.x += dx;
    this.camera.position.x += dx;
    if (this.flight) {
      this.flight.from.target.x += dx;
      this.flight.to.target.x += dx;
    }
  }

  get target() {
    return this.controls.target;
  }

  // ---- Inside ----------------------------------------------------------------

  private distanceFor(width: number, height: number) {
    const vfov = THREE.MathUtils.degToRad(this.camera.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * this.camera.aspect);
    return Math.max(width / 2 / Math.tan(hfov / 2), height / 2 / Math.tan(vfov / 2)) * 1.08;
  }

  private cameraState(): CameraState {
    const offset = this.camera.position.clone().sub(this.controls.target);
    const spherical = new THREE.Spherical().setFromVector3(offset);
    return {
      target: this.controls.target.clone(),
      azimuth: THREE.MathUtils.radToDeg(spherical.theta),
      polar: THREE.MathUtils.radToDeg(spherical.phi),
      distance: spherical.radius,
    };
  }

  private placeCamera(state: Partial<CameraState> & { target: THREE.Vector3 }) {
    const current = this.camera.position.lengthSq() > 0 ? this.cameraState() : null;
    const azimuth = state.azimuth ?? current?.azimuth ?? 0;
    const polar = state.polar ?? current?.polar ?? 60;
    this.distance = state.distance ?? this.distance;
    const offset = new THREE.Vector3().setFromSpherical(
      new THREE.Spherical(this.distance, THREE.MathUtils.degToRad(polar), THREE.MathUtils.degToRad(azimuth)),
    );
    this.controls.target.copy(state.target);
    this.camera.position.copy(state.target).add(offset);
    this.camera.lookAt(state.target);
    this.requestRender();
  }

  private flyTo(to: CameraState) {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      this.flight = null;
      this.placeCamera(to);
      return;
    }
    this.flight = { from: this.cameraState(), to, start: performance.now(), duration: 650 };
    this.requestRender();
  }

  private stepFlight() {
    const f = this.flight!;
    const k = Math.min((performance.now() - f.start) / f.duration, 1);
    const ease = 1 - Math.pow(1 - k, 3);
    // Turn the short way around.
    let dAz = f.to.azimuth - f.from.azimuth;
    if (dAz > 180) dAz -= 360;
    if (dAz < -180) dAz += 360;
    this.placeCamera({
      target: f.from.target.clone().lerp(f.to.target, ease),
      azimuth: f.from.azimuth + dAz * ease,
      polar: f.from.polar + (f.to.polar - f.from.polar) * ease,
      distance: f.from.distance + (f.to.distance - f.from.distance) * ease,
    });
    if (k >= 1) this.flight = null;
    return k < 1;
  }

  private resize() {
    const width = Math.round(this.container.clientWidth);
    if (!width) return;
    const height = Math.round(this.options.height(width));
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this.renderer.setSize(width, height);
    this.labels.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    for (const material of this.lineMaterials) material.resolution.set(width, height);
    for (const listener of this.resizeListeners) listener(width, height);
    // Keep the same region in view at the new shape.
    this.placeCamera({ ...this.cameraState(), target: this.controls.target.clone(), distance: this.distanceFor(this.fitSize.width, this.fitSize.height) });
  }

  private hit(event: PointerEvent): Handle | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const visible = this.handles.filter((h) => isShown(h.object));
    const hits = this.raycaster.intersectObjects(
      visible.map((h) => h.object),
      true,
    );
    if (!hits.length) return null;
    return visible.find((h) => isInside(hits[0].object, h.object)) ?? null;
  }

  private planePoint(event: PointerEvent, plane: THREE.Plane) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    return this.raycaster.ray.intersectPlane(plane, new THREE.Vector3());
  }

  private listen() {
    const canvas = this.renderer.domElement;
    let plane: THREE.Plane | null = null;
    // The "drag to..." hint fades once someone has tried it.
    canvas.addEventListener('pointerdown', () => this.container.classList.add('touched'), { once: true });

    // Grabbing a handle must win over turning the camera, so listen first (capture).
    canvas.addEventListener(
      'pointerdown',
      (event) => {
        const handle = this.hit(event);
        if (!handle) return;
        event.stopImmediatePropagation();
        event.preventDefault();
        this.dragging = handle;
        this.controls.enabled = false;
        plane = handle.plane();
        canvas.setPointerCapture(event.pointerId);
        this.container.classList.add('dragging');
        const point = this.planePoint(event, plane);
        if (point) handle.start?.(point);
        this.requestRender();
      },
      { capture: true },
    );

    canvas.addEventListener('pointermove', (event) => {
      if (this.dragging && plane) {
        const point = this.planePoint(event, plane);
        if (point) this.dragging.drag(point);
        this.requestRender();
        return;
      }
      if (event.pointerType !== 'mouse' || event.buttons) return;
      const handle = this.hit(event);
      if (handle !== this.hovered) {
        this.hovered = handle;
        this.container.classList.toggle('over-handle', !!handle);
        canvas.title = handle?.hint ?? '';
      }
    });

    const finish = (event: PointerEvent) => {
      if (!this.dragging) return;
      const handle = this.dragging;
      this.dragging = null;
      plane = null;
      this.controls.enabled = true;
      this.container.classList.remove('dragging');
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      handle.end?.();
      this.requestRender();
    };
    canvas.addEventListener('pointerup', finish);
    canvas.addEventListener('pointercancel', finish);
  }
}

interface CameraState {
  target: THREE.Vector3;
  azimuth: number;
  polar: number;
  distance: number;
}

function isInside(object: THREE.Object3D, ancestor: THREE.Object3D) {
  for (let o: THREE.Object3D | null = object; o; o = o.parent) if (o === ancestor) return true;
  return false;
}

function isShown(object: THREE.Object3D) {
  for (let o: THREE.Object3D | null = object; o; o = o.parent) if (!o.visible) return false;
  return true;
}

/** A glowing ball that marks something you can drag. */
export function makeGrip(stage: Stage3D, radius: number) {
  const grip = new THREE.Group();
  const ball = new THREE.Mesh(new THREE.SphereGeometry(radius, 24, 16), stage.material('handle', { roughness: 0.35, emissive: 0x000000 }));
  ball.castShadow = true;
  // A larger invisible ball around it, so it's easy to grab with a finger.
  const reach = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 2.6, 12, 8),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
  );
  grip.add(ball, reach);
  return grip;
}

/** Plain-language number formatting with a real minus sign. */
export { fmt } from './svg';
