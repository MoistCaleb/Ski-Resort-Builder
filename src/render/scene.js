// Renderer, fixed isometric camera, lights and the sky's color through the day.

import * as THREE from 'three';

const AZIMUTH = Math.PI / 4; // camera looks from the valley corner up at the mountain
const ELEVATION = (34 * Math.PI) / 180;
/** The camera can turn one 45° step either way from the main angle. */
export const YAW_STEP = Math.PI / 4;

function cameraDir(yaw, out = new THREE.Vector3()) {
  const a = AZIMUTH + yaw;
  return out.set(Math.sin(a) * Math.cos(ELEVATION), Math.sin(ELEVATION), Math.cos(a) * Math.cos(ELEVATION)).normalize();
}
export const CAMERA_DIR = cameraDir(0);

// Light through the day: [minutes, sky top, sky horizon, sun color, sun intensity, ambient intensity]
const SKY = [
  [6.5 * 60, '#27305a', '#6b5f8f', '#ffb38a', 0.6, 0.5],
  [8 * 60, '#6c9fd6', '#ead9cf', '#ffeedb', 2.7, 1.0],
  [9.5 * 60, '#5e9fe2', '#cfe5f7', '#fff2de', 2.9, 1.05],
  [14.5 * 60, '#5e9fe2', '#d4e7f7', '#fff0d8', 2.9, 1.05],
  [16 * 60, '#7d9fd0', '#f5cfb0', '#ffc690', 2.5, 0.95],
  [17 * 60, '#5b5f9c', '#f0a98c', '#ff9f78', 1.6, 0.8],
  [18.5 * 60, '#1f2650', '#4a4a7e', '#9da0dd', 0.5, 0.55],
  // Night skiing evenings run on into the dark.
  [19.5 * 60, '#121a40', '#2c3466', '#8f96d8', 0.28, 0.42],
  [21.5 * 60, '#0b1030', '#1e2654', '#8f96d8', 0.2, 0.38],
];

export class SceneView {
  constructor(canvas, worldSize) {
    this.worldSize = worldSize;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = null;

    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 2000);
    this.target = new THREE.Vector3(worldSize * 0.55, 14, worldSize * 0.55);
    this.zoom = 1;
    this.yaw = 0; // current turn from the main angle (radians)
    this.yawGoal = 0; // -1, 0 or 1 steps
    this._dir = cameraDir(0);
    this.minZoom = 0.85;
    this.maxZoom = 9 * (worldSize / 160);

    // Cool sky light from above, blue-grey bounce from below, so shade reads as cold snow.
    this.hemi = new THREE.HemisphereLight('#e2ebff', '#6a6fa8', 1.05);
    this.scene.add(this.hemi);
    // Low sun from the right: slopes facing it glow, the others fall into blue shade.
    this.sun = new THREE.DirectionalLight('#fff2de', 2.9);
    const c = worldSize / 2;
    const k = worldSize / 160;
    this.sun.target.position.set(c, 0, c);
    this.sun.position.set(c + 130 * k, 105 * k, c + 10 * k);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = -125 * k;
    sc.right = 125 * k;
    sc.top = 125 * k;
    sc.bottom = -125 * k;
    sc.near = 10;
    sc.far = 420 * k;
    this.sun.shadow.mapSize.set(2560, 2560);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.25;
    this.sun.shadow.radius = 3;
    this.scene.add(this.sun, this.sun.target);

    this.raycaster = new THREE.Raycaster();
    this._skyColor = new THREE.Color();
    this._tmpA = new THREE.Color();
    this._tmpB = new THREE.Color();
    this.resize();
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.aspect = w / h;
    this.updateCamera();
  }

  /** Shift the view so the camera target sits higher on screen (e.g. above an open card). */
  setLift(fraction) {
    this.liftFraction = fraction;
    this.updateCamera();
  }

  /** Half-height of the view in world units at zoom 1, fitting the whole map. */
  _baseHalfHeight() {
    const span = this.worldSize * Math.SQRT2; // map width across the screen
    return Math.max(span * 0.36, (span * 0.52) / this.aspect);
  }

  updateCamera() {
    const halfH = this._baseHalfHeight() / this.zoom;
    const halfW = halfH * this.aspect;
    const cam = this.camera;
    const shift = halfH * (this.liftFraction || 0);
    cam.left = -halfW;
    cam.right = halfW;
    cam.top = halfH - shift;
    cam.bottom = -halfH - shift;
    cameraDir(this.yaw, this._dir);
    cam.position.copy(this.target).addScaledVector(this._dir, 600);
    cam.lookAt(this.target);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  /** Turn one step left (-1) or right (+1), up to one step from the main angle. Returns the new step. */
  turn(dir) {
    this.yawGoal = Math.max(-1, Math.min(1, this.yawGoal + dir));
    return this.yawGoal;
  }

  /** Ease the camera toward its goal angle. True while turning. */
  stepTurn(dt) {
    const goal = this.yawGoal * YAW_STEP;
    if (Math.abs(goal - this.yaw) < 1e-4) {
      if (this.yaw !== goal) {
        this.yaw = goal;
        this.updateCamera();
      }
      return false;
    }
    this.yaw += (goal - this.yaw) * Math.min(1, dt * 9);
    if (Math.abs(goal - this.yaw) < 0.002) this.yaw = goal;
    this.updateCamera();
    return true;
  }

  /** World units per screen pixel at the current zoom. */
  unitsPerPixel() {
    return (this.camera.top - this.camera.bottom) / window.innerHeight;
  }

  setZoom(z, anchorScreen) {
    const before = anchorScreen ? this.screenToPlane(anchorScreen.x, anchorScreen.y, this.target.y) : null;
    this.zoom = Math.min(this.maxZoom, Math.max(this.minZoom, z));
    this.updateCamera();
    if (before) {
      const after = this.screenToPlane(anchorScreen.x, anchorScreen.y, this.target.y);
      this.pan(before.x - after.x, before.z - after.z);
    }
  }

  pan(dx, dz) {
    const s = this.worldSize;
    this.target.x = Math.min(s, Math.max(0, this.target.x + dx));
    this.target.z = Math.min(s, Math.max(0, this.target.z + dz));
    this.updateCamera();
  }

  /** A picking ray from a screen point. */
  ray(sx, sy) {
    const ndc = new THREE.Vector2((sx / window.innerWidth) * 2 - 1, -(sy / window.innerHeight) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    return this.raycaster.ray;
  }

  /** Where a screen point hits the horizontal plane y = h. */
  screenToPlane(sx, sy, h) {
    const r = this.ray(sx, sy);
    const t = (h - r.origin.y) / r.direction.y;
    return { x: r.origin.x + r.direction.x * t, z: r.origin.z + r.direction.z * t };
  }

  worldToScreen(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: ((v.x + 1) / 2) * window.innerWidth, y: ((1 - v.y) / 2) * window.innerHeight };
  }

  /** Update the sky and lights for the time of day. */
  /** 0 = clear sky, 1 = a grey storm: dims the sun and greys the sky. */
  setOvercast(v) {
    this.overcast = v;
  }

  setTimeOfDay(minutes) {
    let i = 0;
    while (i < SKY.length - 2 && minutes > SKY[i + 1][0]) i++;
    const a = SKY[i];
    const b = SKY[i + 1];
    const t = Math.min(1, Math.max(0, (minutes - a[0]) / (b[0] - a[0])));
    const o = this.overcast || 0;
    const grey = (c, g) => c.lerp(this._tmpB.set(g), o * 0.8);
    const top = grey(this._tmpA.set(a[1]).lerp(this._tmpB.set(b[1]), t), '#8b96a8').getStyle();
    const horizon = grey(this._tmpA.set(a[2]).lerp(this._tmpB.set(b[2]), t), '#d3d8df').getStyle();
    const bg = `linear-gradient(180deg, ${top} 0%, ${horizon} 100%)`;
    if (bg !== this._bg) {
      document.body.style.background = bg;
      this._bg = bg;
    }
    this.sun.color.copy(this._tmpA.set(a[3]).lerp(this._tmpB.set(b[3]), t));
    this.sun.intensity = (a[4] + (b[4] - a[4]) * t) * (1 - 0.62 * o);
    this.hemi.intensity = (a[5] + (b[5] - a[5]) * t) * (1 + 0.15 * o);
    this.dusk = Math.min(1, Math.max(0, (minutes - 15.8 * 60) / 90));
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
