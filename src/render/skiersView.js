// Little low-poly skiers, drawn with a few instanced meshes (one per body part).

import * as THREE from 'three';

const MAX = 600;
const SKIN = ['#f1c7a5', '#d9a07b', '#a86f4c', '#7a4e36', '#f5d6bd'];
const SKI = ['#ffd23f', '#ef476f', '#118ab2', '#06d6a0', '#f8f9fa', '#073b4c'];

// Each part: geometry, which color it uses, and its offset in each pose.
function parts() {
  return [
    { key: 'legs', geo: new THREE.BoxGeometry(0.42, 0.55, 0.3).translate(0, 0.3, 0) },
    { key: 'body', geo: new THREE.BoxGeometry(0.5, 0.55, 0.34).translate(0, 0.82, 0) },
    { key: 'head', geo: new THREE.IcosahedronGeometry(0.2, 0).translate(0, 1.27, 0) },
    { key: 'hat', geo: new THREE.ConeGeometry(0.2, 0.3, 6).translate(0, 1.5, 0) },
    {
      key: 'skis',
      geo: (() => {
        const a = new THREE.BoxGeometry(0.09, 0.04, 1.5).translate(-0.13, 0.02, 0.1);
        const b = new THREE.BoxGeometry(0.09, 0.04, 1.5).translate(0.13, 0.02, 0.1);
        const g = new THREE.BufferGeometry();
        const pa = a.toNonIndexed().attributes.position.array;
        const pb = b.toNonIndexed().attributes.position.array;
        const arr = new Float32Array(pa.length + pb.length);
        arr.set(pa);
        arr.set(pb, pa.length);
        g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
        g.computeVertexNormals();
        return g;
      })(),
    },
  ];
}

export class SkiersView {
  constructor(world, scene) {
    this.world = world;
    this.parts = parts().map((p) => {
      const mesh = new THREE.InstancedMesh(p.geo, new THREE.MeshLambertMaterial({ flatShading: true }), MAX);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, new THREE.Color());
      scene.add(mesh);
      return { ...p, mesh };
    });
    this.slots = new Map(); // skier id -> slot
    this.free = [];
    this.order = []; // slot -> skier id
    this.colorDirty = false;

    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.9, 1.25, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#e03c31', depthTest: false, transparent: true }),
    );
    this.ring.renderOrder = 10;
    this.ring.visible = false;
    scene.add(this.ring);

    this._m = new THREE.Matrix4();
    this._local = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._c = new THREE.Color();
    this.scale = 1.15;
  }

  _assign(skier) {
    let slot = this.free.pop();
    if (slot === undefined) slot = this.order.length;
    this.order[slot] = skier.id;
    this.slots.set(skier.id, slot);
    const g = skier.guest;
    const seed = g.id * 9301;
    const colors = {
      legs: g.pants,
      body: g.jacket,
      head: SKIN[seed % SKIN.length],
      hat: g.hat,
      skis: SKI[(seed >> 3) % SKI.length],
    };
    for (const p of this.parts) p.mesh.setColorAt(slot, this._c.set(colors[p.key]));
    this.colorDirty = true;
    return slot;
  }

  update(selectedId) {
    const world = this.world;
    // Release slots of skiers who left.
    for (const [id, slot] of this.slots) {
      if (!world.skiers.has(id)) {
        this.slots.delete(id);
        this.order[slot] = null;
        this.free.push(slot);
      }
    }
    let maxSlot = -1;
    for (const skier of world.skiers.values()) {
      let slot = this.slots.get(skier.id);
      if (slot === undefined) {
        if (this.slots.size >= MAX) continue;
        slot = this._assign(skier);
      }
      maxSlot = Math.max(maxSlot, slot);
      this._writeSkier(skier, slot);
    }
    for (let slot = 0; slot <= maxSlot; slot++) {
      if (this.order[slot] == null) this._hide(slot);
    }
    for (const p of this.parts) {
      p.mesh.count = maxSlot + 1;
      p.mesh.instanceMatrix.needsUpdate = true;
      if (this.colorDirty && p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true;
    }
    this.colorDirty = false;

    const sel = selectedId != null ? world.skiers.get(selectedId) : null;
    this.ring.visible = !!sel && sel.pose !== 'hidden';
    if (this.ring.visible) {
      this.ring.position.set(sel.x, sel.y + 0.08, sel.z);
      const pulse = 1 + Math.sin(performance.now() / 180) * 0.12;
      this.ring.scale.setScalar(pulse);
    }
  }

  _hide(slot) {
    this._m.makeScale(0, 0, 0);
    for (const p of this.parts) p.mesh.setMatrixAt(slot, this._m);
  }

  _writeSkier(skier, slot) {
    if (skier.pose === 'hidden') return this._hide(slot);
    const s = this.scale;
    // Base transform: position + facing.
    this._e.set(0, skier.heading, 0);
    if (skier.pose === 'fallen') this._e.set(0, skier.heading, Math.PI / 2.3);
    this._q.setFromEuler(this._e);
    this._p.set(skier.x, skier.y, skier.z);
    this._s.set(s, s, s);
    this._m.compose(this._p, this._q, this._s);

    for (const p of this.parts) {
      this._local.identity();
      if (skier.pose === 'ski' && (p.key === 'body' || p.key === 'head' || p.key === 'hat')) {
        // Lean forward a bit when skiing.
        this._local.makeRotationX(0.25).premultiply(new THREE.Matrix4().makeTranslation(0, 0, 0.12));
      }
      if (skier.pose === 'sit') {
        if (p.key === 'legs') this._local.makeRotationX(-Math.PI / 2).setPosition(0, 0.15, 0.25);
        else if (p.key === 'skis') this._local.makeTranslation(0, -0.15, 0.45);
        else this._local.makeTranslation(0, -0.3, 0);
      }
      if ((skier.pose === 'walk' || skier.pose === 'stand') && p.key === 'skis') {
        // Carrying skis: tuck them upright on the shoulder.
        this._local.makeRotationX(-1.3).setPosition(0.32, 0.75, 0.05);
        this._local.multiply(new THREE.Matrix4().makeScale(0.5, 1, 0.9));
      }
      if (skier.pose === 'walk' && p.key !== 'skis') {
        const bob = Math.abs(Math.sin(performance.now() / 140 + skier.id)) * 0.06;
        this._local.premultiply(new THREE.Matrix4().makeTranslation(0, bob, 0));
      }
      p.mesh.setMatrixAt(slot, this._local.premultiply(this._m));
    }
  }

  /** Nearest skier to a screen point, within `radius` pixels. */
  pick(sceneView, sx, sy, radius = 30) {
    let best = null;
    let bestD = radius;
    for (const skier of this.world.skiers.values()) {
      if (skier.pose === 'hidden') continue;
      const p = sceneView.worldToScreen(skier.x, skier.y + 0.8, skier.z);
      const d = Math.hypot(p.x - sx, p.y - sy);
      if (d < bestD) {
        bestD = d;
        best = skier;
      }
    }
    return best;
  }
}
