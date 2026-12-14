// The base area (lodge and parking lot) and falling snow.

import * as THREE from 'three';

const lambert = (color) => new THREE.MeshLambertMaterial({ color, flatShading: true });

export function buildBase(terrain) {
  const group = new THREE.Group();
  const { lodge, parking } = terrain.base;

  // Lodge: timber walls, a steep snowy roof, chimney and warm windows.
  const lodgeGroup = new THREE.Group();
  const walls = new THREE.Mesh(new THREE.BoxGeometry(8, 3.4, 5.5), lambert('#9c6a45'));
  walls.position.y = 1.7;
  const roofShape = new THREE.Shape();
  roofShape.moveTo(-4.8, 0);
  roofShape.lineTo(0, 3.4);
  roofShape.lineTo(4.8, 0);
  roofShape.lineTo(-4.8, 0);
  const roofGeo = new THREE.ExtrudeGeometry(roofShape, { depth: 6.4, bevelEnabled: false }).translate(0, 3.4, -3.2);
  const roof = new THREE.Mesh(roofGeo, lambert('#7a3b2e'));
  const snowGeo = new THREE.ExtrudeGeometry(roofShape, { depth: 6.6, bevelEnabled: false })
    .scale(0.98, 0.35, 1)
    .translate(0, 3.4 + 3.4 * 0.67, -3.3);
  const snow = new THREE.Mesh(snowGeo, lambert('#f4f7fc'));
  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.8, 2.4, 0.8), lambert('#6d6a75'));
  chimney.position.set(2.2, 5.6, -1);
  lodgeGroup.add(walls, roof, snow, chimney);
  const windowMat = new THREE.MeshBasicMaterial({ color: '#ffd98a' });
  for (const x of [-2.6, 0, 2.6]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.1), windowMat);
    w.position.set(x, 1.9, 2.76);
    lodgeGroup.add(w);
  }
  const door = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.9), lambert('#5a3a26'));
  door.position.set(1.3, 0.95, 2.77);
  lodgeGroup.add(door);
  lodgeGroup.position.set(lodge.x, lodge.y, lodge.z);
  lodgeGroup.rotation.y = Math.PI / 4;
  group.add(lodgeGroup);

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
    roofSnow.position.set(0, 1.15, -0.1);
    car.add(body, cab, roofSnow);
    car.position.set(col, 0, row);
    cars.add(car);
  }
  cars.position.set(parking.x, parking.y + 0.1, parking.z);
  cars.rotation.y = Math.PI / 4;
  group.add(cars);
  group.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  group.userData.windows = windowMat;
  return group;
}

export class Snowfall {
  constructor(scene, size) {
    const count = 380;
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
  }

  update(dt) {
    const a = this.points.geometry.attributes.position.array;
    const t = performance.now() / 1000;
    for (let i = 0; i < this.speed.length; i++) {
      a[i * 3 + 1] -= this.speed[i] * dt;
      a[i * 3] += Math.sin(t + i) * 0.6 * dt;
      if (a[i * 3 + 1] < 0) {
        a[i * 3 + 1] = 90;
        a[i * 3] = Math.random() * this.size;
        a[i * 3 + 2] = Math.random() * this.size;
      }
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}
