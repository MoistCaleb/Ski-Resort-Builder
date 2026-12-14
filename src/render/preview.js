// A small painted preview of a generated mountain, drawn on a 2D canvas from the
// same angle as the game camera (summit at the back, valley at the front).

const SUN = normalize([0.78, 0.63, 0.06]); // same direction as the 3D sun

function normalize(v) {
  const l = Math.hypot(...v);
  return v.map((c) => c / l);
}

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const SNOW = hex('#f6f9fd');
const SHADE = hex('#b9c5e2');
const ROCK = hex('#736c80');
const mix = (a, b, t) => a.map((c, i) => Math.round(c + (b[i] - c) * t));

/** Draw `terrain` into `canvas`, filling its CSS size at the device pixel ratio. */
export function drawPreview(canvas, terrain) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth || 160;
  const h = canvas.clientHeight || 110;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const size = terrain.size;
  const lift = 0.9; // how much height raises a point on screen
  const skirt = 7;
  // Projection: x to the lower right, z to the lower left, height up.
  const raw = (x, y, z) => [x - z, (x + z) * 0.5 - y * lift];
  const minY = -terrain.maxHeight * lift - 4;
  const maxY = size + skirt;
  const scale = Math.min(w / (2 * size + 8), h / (maxY - minY));
  const ox = w / 2;
  const oy = (h - (maxY - minY) * scale) / 2 - minY * scale;
  const P = (x, y, z) => {
    const [sx, sy] = raw(x, y, z);
    return [ox + sx * scale, oy + sy * scale];
  };

  const n = terrain.resolution;
  const c = terrain.cell;
  const H = (i, j) => terrain._rawHeight(i, j);

  // Map edge: two dark walls at the front.
  ctx.fillStyle = '#38333f';
  ctx.beginPath();
  for (let k = 0; k <= n; k++) ctx.lineTo(...P(k * c, H(k, n), size));
  for (let k = n; k >= 0; k--) ctx.lineTo(...P(k * c, -skirt, size));
  ctx.fill();
  ctx.fillStyle = '#5f5869';
  ctx.beginPath();
  for (let k = 0; k <= n; k++) ctx.lineTo(...P(size, H(n, k), k * c));
  for (let k = n; k >= 0; k--) ctx.lineTo(...P(size, -skirt, k * c));
  ctx.fill();

  // Ground, back to front.
  for (let d = 0; d <= 2 * (n - 1); d++) {
    for (let i = Math.max(0, d - (n - 1)); i <= Math.min(n - 1, d); i++) {
      const j = d - i;
      const h00 = H(i, j);
      const h10 = H(i + 1, j);
      const h01 = H(i, j + 1);
      const h11 = H(i + 1, j + 1);
      const dx = (h10 + h11 - h00 - h01) / (2 * c);
      const dz = (h01 + h11 - h00 - h10) / (2 * c);
      const nrm = normalize([-dx, 1, -dz]);
      const lit = Math.max(0, nrm[0] * SUN[0] + nrm[1] * SUN[1] + nrm[2] * SUN[2]);
      const slope = (Math.atan(Math.hypot(dx, dz)) * 180) / Math.PI;
      let col = mix(SHADE, SNOW, Math.min(1, Math.max(0, (lit - 0.45) / 0.5)));
      if (slope > 38) col = mix(col, ROCK, Math.min(1, (slope - 38) / 10));
      ctx.fillStyle = `rgb(${col[0]},${col[1]},${col[2]})`;
      ctx.beginPath();
      ctx.moveTo(...P(i * c, h00, j * c));
      ctx.lineTo(...P((i + 1) * c, h10, j * c));
      ctx.lineTo(...P((i + 1) * c, h11, (j + 1) * c));
      ctx.lineTo(...P(i * c, h01, (j + 1) * c));
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = ctx.fillStyle; // hide hairline seams
      ctx.lineWidth = 0.6;
      ctx.stroke();
    }
  }

  // Trees as little dark pines, back to front.
  const trees = [...terrain.trees].sort((a, b) => a.x + a.z - (b.x + b.z));
  const t = Math.max(1.6, scale * 2.4);
  for (const tree of trees) {
    const [x, y] = P(tree.x, tree.y, tree.z);
    ctx.fillStyle = (tree.x * 7 + tree.z) % 3 < 1 ? '#2f6e57' : '#24584a';
    ctx.beginPath();
    ctx.moveTo(x, y - t * 1.5);
    ctx.lineTo(x - t * 0.55, y);
    ctx.lineTo(x + t * 0.55, y);
    ctx.fill();
  }

  // The lodge, as a red roof in the valley.
  const L = terrain.base.lodge;
  const [lx, ly] = P(L.x, L.y, L.z);
  ctx.fillStyle = '#e03c31';
  ctx.beginPath();
  ctx.moveTo(lx, ly - 4);
  ctx.lineTo(lx - 4, ly);
  ctx.lineTo(lx + 4, ly);
  ctx.fill();
}
