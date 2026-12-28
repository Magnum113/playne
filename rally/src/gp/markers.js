import * as THREE from 'three';
import { mod, sample } from './spec.js';
import { lowGrip, straightZones } from './zones.js';
import { openPitLap, PIT_ENTRY_END } from './pit.js';
import { barrier, outerBarrier, pitDivider, PIT_FLARE, PIT_WALL_START } from './tracks.js';

const mint = '#5bf3ce',
  ink = '#0c1020',
  white = '#ffffff',
  violet = '#bd9aff';
function signs(side) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 512;
  const g = tile.getContext('2d');
  const paint = (index, label, bg, fg, line, arrow = false) => {
    const x = (index % 2) * 256,
      y = Math.floor(index / 2) * 128;
    g.save();
    g.translate(x, y);
    g.fillStyle = ink;
    g.fillRect(0, 0, 256, 128);
    g.fillStyle = bg;
    g.fillRect(5, 5, 246, 118);
    g.fillStyle = fg;
    g.font = 'italic 900 ' + (line ? 58 : 89) + 'px Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(label, arrow ? 128 - side * 35 : 128, line ? 43 : 67, arrow ? 144 : 219);
    if (line) {
      g.font = '800 44px Arial, sans-serif';
      g.fillText(line, 128, 96, 209);
    }
    if (arrow) {
      g.translate(side === 1 ? 184 : 72, 63);
      g.scale(side, 1);
      g.beginPath();
      g.moveTo(-10, -8);
      g.lineTo(22, -8);
      g.lineTo(22, -28);
      g.lineTo(53, 0);
      g.lineTo(22, 28);
      g.lineTo(22, 8);
      g.lineTo(-10, 8);
      g.fill();
    }
    g.restore();
  };
  paint(0, 'DRS', mint, ink);
  paint(1, 'DRS', white, ink);
  g.lineWidth = 11;
  g.strokeStyle = '#ff394e';
  g.beginPath();
  g.moveTo(270, 110);
  g.lineTo(493, 17);
  g.stroke();
  paint(2, 'PIT', ink, white, '300 м');
  paint(3, 'PIT', ink, violet, '150 м');
  paint(4, 'PIT', violet, ink, '', true);
  // Red and white safety panels cover the closed pit entrance.
  g.fillStyle = white;
  g.fillRect(256, 256, 256, 128);
  g.fillStyle = '#df2548';
  g.fillRect(256, 256, 128, 128);
  // Four unpadded colour samples for the line paint and mounting posts.
  for (const [i, tint] of [mint, white, ink, violet].entries()) {
    g.fillStyle = tint;
    g.fillRect(128 * i, 384, 128, 128);
  }
  const map = new THREE.CanvasTexture(tile);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return new THREE.MeshBasicMaterial({
    map,
    color: new THREE.Color(1.33, 1.33, 1.33),
    polygonOffset: true,
    polygonOffsetUnits: -2,
    polygonOffsetFactor: -1,
    side: THREE.DoubleSide,
  });
}

// A single draw per sign family. Anchors are sampled from the same centre
// line as the physics, so the boards, road marks and minimap agree on a lap.
export function raceMarkers(scene, t) {
  const side = t.pitSide ?? 1,
    half = t.width / 2;
  const paint = signs(side);
  function batch(draw) {
    const pos = [],
      uv = [],
      indices = [];
    function quad(tile, ...pts) {
      const i = pos.length / 3;
      for (const q of pts) pos.push(...q);
      indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
      if (tile < 6) {
        const u = (tile % 2) * 0.5,
          v = 1 - Math.floor(tile / 2) * 0.25;
        uv.push(u + 0.005, v - 0.245, u + 0.495, v - 0.245, u + 0.495, v - 0.005, u + 0.005, v - 0.005);
      } else for (let j = 0; j < 4; j++) uv.push(0.125 + 0.25 * (tile - 6), 0.125);
    }
    function pt(s, d, h) {
      const p = sample(t, s, d);
      return [p.x, p.y + h, p.z];
    }
    function board(tile, s, d, w = 2.58, h = 1.28) {
      function sign(k, width, lo, hi, z) {
        quad(
          k,
          pt(z, d - width / 2, lo),
          pt(z, d + width / 2, lo),
          pt(z, d + width / 2, hi),
          pt(z, d - width / 2, hi),
        );
      }
      sign(8, 0.124, -0.18, 2.1, s + 0.025);
      sign(tile, w, 1.18, 1.18 + h, s);
    }
    function stripe(tile, s, d, w, l) {
      quad(
        tile,
        pt(s - l / 2, d - w / 2, 0.029),
        pt(s - l / 2, d + w / 2, 0.029),
        pt(s + l / 2, d + w / 2, 0.029),
        pt(s + l / 2, d - w / 2, 0.029),
      );
    }
    draw(board, stripe, quad, pt);
    if (!indices.length) return null;
    const geo = new THREE.BufferGeometry();
    geo.setIndex(indices);
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const m = new THREE.Mesh(geo, paint);
    m.visible = false;
    scene.add(m);
    return m;
  }
  const profiles = [0, 0.4].map((water) =>
    batch((board, stripe) => {
      for (const { start, length } of straightZones(t, water)) {
        const end = start + length;
        const outside = -side * (half + 1.6);
        board(0, start, outside);
        board(1, end, outside, 2.1, 1.04);
        stripe(6, start, 0, t.width, 0.27);
        stripe(7, end, 0, t.width, 0.16);
        for (const d of [-1, 1]) {
          for (let i = 0; i < 5; i++) {
            stripe(6, start + 2 + i * 5, d * (half - 0.35), 0.31, 3);
            stripe(7, end - 2 - i * 5, d * (half - 0.35), 0.29, 1.6);
          }
        }
      }
    }),
  );
  const pits = t.pitIn
    ? batch((board, stripe) => {
        const s = -t.pitIn;
        for (const [index, dist] of [300, 150, 0].entries()) {
          const d = index === 2 ? outerBarrier(t, s, side) - 0.18 : half + 1.72;
          board(index + 2, s - dist, side * d, index === 2 ? 3.25 : 2.55, 1.64);
        }
        for (let i = 0; i < 23; i++) stripe(9, s + 4 - i * 5, side * (half - 0.61), 0.38, 3.54);
        for (const pos of [s - 72, s - 20]) stripe(4, pos, side * (half - 2.76), 3.6, 6.6);
        stripe(9, s, side * (half - 2.63), 5.25, 0.36);
        for (let at = s + 3; at < PIT_ENTRY_END - 2; at += 6) stripe(9, at, side * pitDivider(t), 0.29, 3.6);
        for (let at = s + 23; at < PIT_WALL_START - 14; at += 52)
          stripe(4, at, side * (half + 4.5), 3.7, 6.3);
      })
    : null;
  // In a sprint, on the last lap and in asphalt races the lane is closed.
  // Show the physical boundary instead of leaving open tarmac behind it.
  const closed = t.pitIn
    ? batch((board, stripe, quad, point) => {
        for (let a = -t.pitIn - PIT_FLARE; a < PIT_WALL_START; a += 4) {
          const b = Math.min(a + 4, PIT_WALL_START);
          const x = side * barrier(t, a, side),
            y = side * barrier(t, b, side);
          quad(5, point(a, x, -0.07), point(b, y, -0.07), point(b, y, 0.85), point(a, x, 0.85));
          quad(
            7,
            point(a, x, 0.85),
            point(b, y, 0.85),
            point(b, y + side * 0.32, 0.85),
            point(a, x + side * 0.32, 0.85),
          );
        }
      })
    : null;
  return (r) => {
    const active = r?.me.single && r.water < 0.76 && !r.me.pitting;
    for (let i = 0; i < 2; i++) if (profiles[i]) profiles[i].visible = !!active && +lowGrip(r.water) === i;
    if (pits) {
      // Keep the dashes on the asphalt after automatic booking closes.
      // The driver can still steer across them before the solid divider.
      const open = r && (openPitLap(r) || r.me.pitting);
      closed.visible = !!r && !open;
      pits.visible = !!(open && r.me.s > 0 && mod(r.me.s, t.length) > t.length - t.pitIn - 700);
    }
  };
}
