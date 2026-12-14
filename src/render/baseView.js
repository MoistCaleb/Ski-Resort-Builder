// The base area (lodge and parking lot) and falling snow.

import * as THREE from 'three';

export const lambert = (color) => new THREE.MeshLambertMaterial({ color, flatShading: true });

function buildRoad(terrain, parking) {
  const start = parking.x + 6;
  const end = terrain.size - 0.5;
  const half = 1.8;
  const pos = [];
  const steps = Math.max(2, Math.ceil((end - start) / 2));
  const at = (t, side) => {
    const d = start + (end - start) * t;
    // A gentle S-bend so it reads as a road, not a ruler line.
    const wiggle = Math.sin(t * Math.PI * 2) * 5 * t;
    const x = d + wiggle + side * half * Math.SQRT1_2;
    const z = d - wiggle - side * half * Math.SQRT1_2;
    return [x, terrain.heightAt(x, z) + 0.08, z];
  };
  for (let k = 0; k < steps; k++) {
    const t0 = k / steps;
    const t1 = (k + 1) / steps;
    const a = at(t0, -1);
    const b = at(t0, 1);
    const c = at(t1, 1);
    const d = at(t1, -1);
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  const road = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: '#7d7f8a', side: THREE.DoubleSide }));
  road.receiveShadow = true;
  return road;
}

export function buildBase(terrain) {
  const group = new THREE.Group();
  const { lodge, parking } = terrain.base;

  const lodgeGroup = buildLodge(0);
  lodgeGroup.position.set(lodge.x, lodge.y, lodge.z);
  group.add(lodgeGroup);
  group.userData.lodge = lodgeGroup;
  group.userData.lodgeTier = 0;

  // Parking lot with a few cars.
  const lot = new THREE.Mesh(new THREE.BoxGeometry(14, 0.12, 10), lambert('#8f939c'));
  lot.position.set(parking.x, parking.y + 0.05, parking.z);
  lot.rotation.y = Math.PI / 4;
  group.add(lot);
  const carColors = ['#e4572e', '#29335c', '#f3a712', '#669bbc', '#a8c686', '#f4f7fc', '#3d405b'];
  const cars = new THREE.Group();
  for (let i = 0; i < 10; i++) {
    const row = i < 5 ? -2.4 : 2.4;
    const col = (i % 5) * 2.6 - 5.2;
    const car = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.55, 2.4), lambert(carColors[i % carColors.length]));
    body.position.y = 0.4;
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.45, 1.3), lambert('#cfe3f2'));
    cab.position.set(0, 0.88, -0.1);
    const roofSnow = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.1, 1.32), lambert('#f4f7fc'));
    roofSnow.name = 'snow';
    roofSnow.position.set(0, 1.15, -0.1);
    car.add(body, cab, roofSnow);
    car.position.set(col, 0, row);
    cars.add(car);
  }
  cars.position.set(parking.x, parking.y + 0.1, parking.z);
  cars.rotation.y = Math.PI / 4;
  group.add(cars);

  // The access road: from the lot out through the valley to the edge of the map.
  group.add(buildRoad(terrain, parking));
  group.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return group;
}

/** Swap the lodge model when it's upgraded. */
export function setLodgeTier(base, tier) {
  if (base.userData.lodgeTier === tier) return;
  const old = base.userData.lodge;
  const next = buildLodge(tier);
  next.position.copy(old.position);
  base.remove(old);
  old.traverse((o) => o.geometry?.dispose());
  base.add(next);
  base.userData.lodge = next;
  base.userData.lodgeTier = tier;
}

const windowMat = new THREE.MeshBasicMaterial({ color: '#ffd98a' });

/** One timber building with a steep snowy roof. w: width, d: depth, h: wall height. */
export function cabin(w, d, h, roofColor) {
  const g = new THREE.Group();
  const walls = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lambert('#9c6a45'));
  walls.position.y = h / 2;
  const rw = w / 2 + 0.8;
  const rh = Math.min(3.4, w * 0.42);
  const roofShape = new THREE.Shape();
  roofShape.moveTo(-rw, 0);
  roofShape.lineTo(0, rh);
  roofShape.lineTo(rw, 0);
  roofShape.lineTo(-rw, 0);
  const roof = new THREE.Mesh(
    new THREE.ExtrudeGeometry(roofShape, { depth: d + 0.9, bevelEnabled: false }).translate(0, h, -(d + 0.9) / 2),
    lambert(roofColor),
  );
  const snow = new THREE.Mesh(
    new THREE.ExtrudeGeometry(roofShape, { depth: d + 1.1, bevelEnabled: false })
      .scale(0.98, 0.35, 1)
      .translate(0, h + rh * 0.67, -(d + 1.1) / 2),
    lambert('#f4f7fc'),
  );
  snow.name = 'snow';
  g.add(walls, roof, snow);
  const count = Math.max(1, Math.round(w / 2.6));
  for (let k = 0; k < count; k++) {
    const x = -w / 2 + (w / count) * (k + 0.5);
    const win = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(1.2, w / count - 0.5), 1.1), windowMat);
    win.position.set(x, Math.min(1.9, h * 0.56), d / 2 + 0.01);
    g.add(win);
  }
  return g;
}

/** Warming hut, lodge, or grand lodge. */
export function buildLodge(tier) {
  const g = new THREE.Group();
  if (tier === 0) {
    const hut = cabin(4.6, 3.8, 2.4, '#7a3b2e');
    const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.6, 0.6), lambert('#6d6a75'));
    chimney.position.set(1.2, 3.6, -0.6);
    const door = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.6), lambert('#5a3a26'));
    door.position.set(1.4, 0.8, 1.92);
    // A couple of picnic benches outside.
    for (const x of [-1.6, 0.6]) {
      const bench = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.5, 0.7), lambert('#7d5a3c'));
      bench.position.set(x, 0.25, 3.6);
      g.add(bench);
    }
    g.add(hut, chimney, door);
  } else if (tier === 1) {
    const main = cabin(8, 5.5, 3.4, '#7a3b2e');
    const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.8, 2.4, 0.8), lambert('#6d6a75'));
    chimney.position.set(2.2, 5.6, -1);
    const door = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.9), lambert('#5a3a26'));
    door.position.set(1.3, 0.95, 2.77);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.3, 2.2), lambert('#8a6442'));
    deck.position.set(0, 0.15, 3.9);
    g.add(main, chimney, door, deck);
  } else {
    const main = cabin(11, 6.5, 4.6, '#5e2f4a');
    const left = cabin(5, 5, 3.2, '#5e2f4a');
    left.position.set(-7.2, 0, 0.8);
    const right = cabin(5, 5, 3.2, '#5e2f4a');
    right.position.set(7.2, 0, 0.8);
    const tower = new THREE.Mesh(new THREE.BoxGeometry(1.6, 9.5, 1.6), lambert('#9c6a45'));
    tower.position.set(0, 4.75, -1.2);
    const spire = new THREE.Mesh(new THREE.ConeGeometry(1.4, 2.4, 4), lambert('#5e2f4a'));
    spire.position.set(0, 10.7, -1.2);
    spire.rotation.y = Math.PI / 4;
    const door = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 2.4), lambert('#5a3a26'));
    door.position.set(0, 1.2, 3.27);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(12, 0.3, 2.8), lambert('#8a6442'));
    deck.position.set(0, 0.15, 4.7);
    for (const x of [-4, 4]) {
      const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.8, 2.4, 0.8), lambert('#6d6a75'));
      chimney.position.set(x, 7.2, -1.5);
      g.add(chimney);
    }
    g.add(main, left, right, tower, spire, door, deck);
  g.scale.setScalar(0.85);
  }
  g.rotation.y = Math.PI / 4;
  g.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return g;
}

export class Snowfall {
  constructor(scene, size) {
    const count = 760;
    this.size = size;
    const pos = new Float32Array(count * 3);
    this.speed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = Math.random() * size;
      pos[i * 3 + 1] = Math.random() * 90;
      pos[i * 3 + 2] = Math.random() * size;
      this.speed[i] = 2 + Math.random() * 3;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.points = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ color: '#ffffff', size: 2, sizeAttenuation: false, transparent: true, opacity: 0.55 }),
    );
    this.points.frustumCulled = false;
    scene.add(this.points);
    this.count = count;
    this.wind = 0;
    this.setWeather(0.6, 0.2);
  }

  /** amount 0..1: how much snow is falling; wind 0..1 blows it sideways and faster. */
  setWeather(amount, wind) {
    this.amount = amount;
    this.wind = wind;
    this.points.visible = amount > 0;
    this.points.geometry.setDrawRange(0, Math.round(this.count * amount));
    this.points.material.opacity = 0.5 + 0.25 * amount;
  }

  update(dt) {
    const a = this.points.geometry.attributes.position.array;
    const t = performance.now() / 1000;
    for (let i = 0; i < this.speed.length; i++) {
      a[i * 3 + 1] -= this.speed[i] * dt * (1 + this.wind * 1.5);
      a[i * 3] += (Math.sin(t + i) * 0.6 - this.wind * 9) * dt;
      a[i * 3 + 2] += this.wind * 3 * dt;
      if (a[i * 3] < 0) a[i * 3] += this.size;
      if (a[i * 3 + 1] < 0) {
        a[i * 3 + 1] = 90;
        a[i * 3] = Math.random() * this.size;
        a[i * 3 + 2] = Math.random() * this.size;
      }
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}
