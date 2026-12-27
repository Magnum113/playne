import paint from './paint.json';
import { teams } from './teams.js';

// Атлас каждой машины собирается перед выходом на старт. UV задаются в
// blender/formula26.py. В сеть уходят только формы, цвета и текст надписей.
const metal = [
  '4e5661',
  'a9b5b7',
  '202329',
  '06070b',
  '082d44',
  'f8bc43',
  'e11909',
  'fafcff',
  'ff7c17',
  'f5bc1e',
  '10161b',
  '49565c',
  '626e7a',
];
const lettering = [
  ['FERRARI', 'FERRARI', 'SCUDERIA', 'SF'],
  ['McLaren', 'McLaren', 'McLAREN', 'MCL'],
  ['PETRONAS', 'PETRONAS', 'AMG', 'W17'],
  ['ORACLE', 'ORACLE', 'Red Bull', 'RB'],
  ['ASTON MARTIN', 'aramco', 'ASTON MARTIN', 'AMR'],
  ['BWT', 'BWT', 'ALPINE', 'A'],
  ['WILLIAMS', 'WILLIAMS', 'ATLASSIAN', 'W'],
  ['Audi', 'Audi', 'AUDI', 'R26'],
  ['HAAS', 'HAAS', 'TOYOTA', 'TGR'],
  ['RACING BULLS', 'VISA', 'RACING BULLS', 'VC'],
  ['CADILLAC', 'CADILLAC', 'CADILLAC', 'C'],
];
function canvas(w, h, scale) {
  const c = document.createElement('canvas');
  c.width = w * scale;
  c.height = h * scale;
  const ctx = c.getContext('2d');
  ctx.scale(scale, scale);
  return ctx;
}
function fill(ctx, colour, ...xy) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(xy[0], xy[1]);
  for (let i = 2; i < xy.length; i += 2) ctx.lineTo(xy[i], xy[i + 1]);
  ctx.closePath();
  ctx.fill();
}
function text(ctx, value, x, y, w, h, colour, slant = 0.15, outline = null) {
  ctx.save();
  ctx.font = '1000 100px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const m = ctx.measureText(value);
  ctx.translate(x, y);
  ctx.scale(w / m.width, h / (m.actualBoundingBoxAscent || 74));
  ctx.transform(1, 0, -slant, 1, 0, 0);
  if (outline) {
    ctx.strokeStyle = outline;
    ctx.lineWidth = 6;
    ctx.lineJoin = 'round';
    ctx.strokeText(value, 0, 34);
  }
  ctx.fillStyle = colour;
  ctx.fillText(value, 0, 34);
  ctx.restore();
}
export function livery(id, number, low) {
  const ctx = canvas(1024, 640, low ? 0.3125 : 1);
  const c = [...paint[id], ...metal].map((hex) => '#' + hex);
  if (number === teams[id].numbers[1]) {
    c[19] = '#5bf3f8';
    c[8] = '#e9ff09'; // метка выбранного номера на камере
  }
  const [base, dark, accent, fore, aft, nose, cover] = c;
  const [wing, pod, fin, tag] = lettering[id];
  const white = '#fbfcff',
    black = '#11141d',
    red = '#ef1028';
  const rearInk = [white, white, white, white, white, '#112069', white, black, white, '#113add', white][id];
  const wingInk = [white, white, accent, white, white, '#0e318c', white, white, white, white, white][id];
  ctx.fillStyle = c[12];
  ctx.fillRect(0, 0, 1024, 640);
  for (let i = 0; i < c.length; i++) {
    ctx.fillStyle = c[i];
    ctx.fillRect(i * 32, 0, 32, 36);
  }
  function section(x, y, w, h, body, draw) {
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    ctx.fillStyle = body;
    ctx.fillRect(0, 0, w, h);
    draw();
    ctx.restore();
  }
  const poly = (...args) => fill(ctx, ...args);
  const label = (...args) => text(ctx, ...args);
  section(0, 40, 710, 94, aft, () => {
    if (id === 10) {
      ctx.fillStyle = white;
      ctx.fillRect(526, 0, 184, 94);
    }
    poly(base, 0, 0, 53, 0, 17, 94, 0, 94);
    poly(accent, 60, 0, 70, 0, 34, 94, 24, 94);
    poly(accent, 654, 0, 690, 0, 654, 94, 618, 94);
    label(
      wing,
      id === 10 ? 287 : 307,
      48,
      id === 10 ? 362 : wing.length <= 4 ? 229 : 421,
      58,
      rearInk,
      id === 10 ? 0 : 0.1,
    );
    label(String(number), 579, 47, 63, 45, id === 10 ? black : rearInk);
  });
  for (const [front, x, w] of [
    [true, 720, 168],
    [false, 900, 122],
  ]) {
    section(x, 40, w, 94, front ? fore : aft, () => {
      poly(base, 0, 0, w * 0.31, 0, w * 0.11, 94, 0, 94);
      poly(accent, w * 0.18, 94, w * 0.23, 94, w * 0.46, 0, w * 0.41, 0);
      label(
        front ? tag : String(number),
        w * 0.53,
        front ? 55 : 47,
        w * 0.4,
        front ? 19 : 33,
        front ? wingInk : rearInk,
      );
    });
  }
  for (const left of [true, false]) {
    // Угол подреза к заднему колесу и верхний вырез радиатора.
    section(left ? 0 : 514, 142, 508, 192, id === 10 && left ? black : base, () => {
      ctx.save();
      if (!left) {
        ctx.translate(508, 0);
        ctx.scale(-1, 1);
      }
      switch (id) {
        case 0:
          poly(black, 0, 189, 129, 161, 450, 137, 508, 141, 508, 192, 0, 192);
          poly(white, 0, 28, 133, 26, 310, 36, 509, 63, 509, 54, 252, 11, 0, 8);
          poly(accent, 42, 37, 93, 37, 85, 66, 67, 81, 48, 68);
          break;
        case 1:
          poly(black, 0, 0, 508, 0, 508, 117, 356, 71, 144, 31, 96, 39, 0, 41);
          poly(black, 0, 192, 508, 192, 508, 107, 301, 126, 180, 118, 0, 143);
          poly(white, 0, 123, 136, 135, 259, 132, 161, 142, 0, 137);
          break;
        case 2:
          poly(dark, 0, 57, 167, 42, 415, 86, 508, 94, 508, 192, 0, 192);
          poly(accent, 0, 54, 162, 36, 384, 63, 508, 94, 508, 108, 233, 59, 127, 53, 0, 82);
          poly(accent, 17, 164, 218, 156, 508, 126, 508, 133, 188, 171);
          break;
        case 3:
          poly(dark, 0, 154, 508, 87, 508, 192, 0, 192);
          poly(red, 0, 3, 382, 12, 508, 54, 279, 37, 93, 42);
          poly(nose, 0, 151, 262, 142, 508, 113, 508, 125, 158, 158, 0, 157);
          break;
        case 4:
          poly(dark, 0, 165, 508, 107, 508, 192, 0, 192);
          poly(accent, 0, 143, 289, 130, 508, 102, 508, 112, 239, 145, 0, 150);
          break;
        case 5:
          poly(dark, 0, 0, 395, 0, 258, 39, 286, 64, 465, 108, 508, 152, 508, 192, 0, 192);
          poly(base, 0, 11, 157, 0, 433, 0, 353, 34, 296, 49, 133, 32, 0, 61);
          poly(white, 0, 149, 287, 125, 424, 154, 198, 150, 0, 170);
          break;
        case 6:
          poly(dark, 0, 0, 508, 0, 508, 133, 245, 122, 0, 138);
          poly(white, 0, 0, 388, 0, 270, 11, 0, 45);
          poly(accent, 35, 147, 251, 109, 508, 129, 396, 135, 260, 134);
          break;
        case 7:
          poly(accent, 0, 0, 169, 0, 82, 39, 0, 131);
          poly(dark, 0, 161, 241, 129, 508, 34, 508, 192, 0, 192);
          poly(accent, 185, 158, 378, 114, 508, 58, 508, 91, 359, 135);
          break;
        case 8:
          poly(dark, 0, 0, 157, 0, 109, 26, 228, 55, 0, 51);
          poly(red, 0, 13, 121, 0, 252, 29, 371, 66, 91, 41, 0, 154);
          poly(dark, 0, 181, 292, 125, 508, 88, 508, 192, 0, 192);
          break;
        case 9:
          poly(dark, 0, 8, 325, 42, 508, 121, 508, 162, 225, 129, 0, 157);
          poly(white, 0, 117, 320, 44, 405, 104, 371, 151, 0, 191);
          poly(red, 245, 58, 375, 63, 508, 125, 370, 104);
          poly('#fbc614', 70, 6, 475, 48, 418, 21, 0, 0);
          break;
        case 10:
          for (let i = 0; i < 5; i++)
            poly(accent, i * 28 + 6, 172, i * 28 + 16, 172, i * 28 + 132, 115, i * 28 + 122, 115);
          break;
      }
      ctx.restore();
      const sideInk = [
        white,
        black,
        white,
        white,
        white,
        '#123990',
        white,
        black,
        red,
        '#1a30bb',
        left ? white : black,
      ][id];
      const width = [188, 204, 217, 225, 238, 167, 207, 147, 170, 134, 205][id];
      label(pod, left ? 201 : 307, 90, width, id === 5 ? 49 : 35, sideInk, id === 10 ? 0 : 0.13);
      label(teams[id].car, left ? 94 : 414, 117, 67, 12, sideInk);
    });
    section(left ? 0 : 514, 342, 508, 176, id === 10 && left ? black : cover, () => {
      ctx.save();
      if (!left) {
        ctx.translate(508, 0);
        ctx.scale(-1, 1);
      }
      if (id === 0 || id === 6 || id === 8 || id === 7)
        poly(base, 0, 93, 124, 115, 254, 111, 508, 56, 508, 176, 0, 176);
      if (id === 1) poly(dark, 0, 176, 84, 108, 183, 148, 356, 101, 508, 56, 508, 176);
      if (id === 2)
        for (let j = 0; j < 20; j++) {
          const x = 230 + (j % 5) * 54,
            y = 46 + Math.floor(j / 5) * 26 + (j % 2) * 11;
          poly(
            j === 17 ? red : '#72868a',
            x,
            y - 8,
            x + 2,
            y - 2,
            x + 10,
            y + 6,
            x,
            y + 2,
            x - 10,
            y + 6,
            x - 2,
            y - 2,
          );
        }
      if (id === 3 || id === 9) {
        ctx.fillStyle = '#ffcb0b';
        ctx.beginPath();
        ctx.arc(190, 85, 66, 0, Math.PI * 2);
        ctx.fill();
        poly(red, 43, 86, 117, 46, 222, 70, 309, 61, 248, 134, 166, 105, 90, 121);
      }
      if (id === 5) poly(dark, 0, 0, 508, 0, 508, 84, 353, 43, 236, 16, 0, 31);
      if (id === 7 || id === 8 || id === 9)
        poly(id === 9 ? dark : accent, 244, 0, 508, 0, 508, 112, 321, 121, 231, 110, 391, 79);
      if (id !== 10) poly(accent, 100, 139, 356, 115, 508, 77, 508, 93, 229, 144);
      if (id === 4) poly(base, 0, 141, 316, 68, 508, 34, 508, 176, 0, 176);
      ctx.restore();
      const colour = [
        black,
        black,
        white,
        white,
        white,
        white,
        white,
        white,
        black,
        white,
        left ? white : black,
      ][id];
      label(
        fin,
        left ? 153 : 355,
        78,
        fin.length < 5 ? 135 : 190,
        34,
        colour,
        0.1,
        id === 3 || id === 9 ? black : null,
      );
      label(String(number), left ? 345 : 163, 92, 69, 46, white, 0.16, black);
    });
  }
  section(0, 528, 488, 109, fore, () => {
    for (const x of [0, 286]) {
      label(teams[id].name.toUpperCase(), x + 101, 49, 144, 38, wingInk);
      poly(accent, x, 97, x + 202, 97, x + 202, 109, x, 109);
    }
  });
  section(680, 528, 341, 109, nose, () => {
    if (id === 3) poly(base, 0, 0, 274, 0, 260, 109, 0, 109);
    if (id === 10) poly(black, 0, 0, 341, 0, 341, 55, 0, 55);
    for (const y of [12, 89]) poly(id === 0 ? white : accent, 11, y, 283, y + 3, 11, y + 6);
    ctx.translate(150, 55);
    ctx.rotate(-Math.PI / 2);
    label(String(number), 0, 0, 70, 73, white, 0.1, black);
    label(tag, 0, 77, 42, 32, id === 3 ? white : wingInk, 0.12, black);
    label(teams[id].name.toUpperCase(), 0, -88, 67, 14, black);
  });
  return ctx.canvas;
}

const sideband = { S: '#ff202f', M: '#ffda0a', H: '#f8fbff', I: '#15e361', W: '#1897ff' };
export function rubber(tyre) {
  const ctx = canvas(512, 512, 1);
  const ink = sideband[tyre] || sideband.M;
  ctx.fillStyle = '#18191d';
  ctx.fillRect(0, 0, 512, 512);
  ctx.save();
  ctx.translate(182, 182);
  function circle(r, colour, line = 1) {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.strokeStyle = colour;
    ctx.lineWidth = line;
    ctx.stroke();
  }
  circle(141, '#131318', 51);
  circle(111, '#84888f', 6);
  circle(162, ink, 4);
  circle(154, ink, 2);
  circle(119, ink, 3);
  circle(164, '#42464a');
  for (let i = 0; i < 10; i++) {
    fill(ctx, '#545963', -6, 19, 6, 19, 3, 111, -3, 111);
    ctx.rotate(Math.PI / 5);
  }
  circle(13, '#ceb375', 11);
  for (let i = 0; i < 4; i++) {
    const name = i % 2 ? 'P ZERO' : 'PIRELLI';
    for (let j = 0; j < name.length; j++) {
      ctx.save();
      ctx.rotate((j - (name.length - 1) / 2) * 0.154);
      text(ctx, name[j], 0, -137, 17, 20, ink, 0.07);
      ctx.restore();
    }
    ctx.rotate(Math.PI / 2);
  }
  ctx.restore();
  const g = ctx.createLinearGradient(372, 0, 504, 0);
  for (const [x, col] of [
    [0, '#1a1b1f'],
    [0.1, '#35363a'],
    [0.24, '#252629'],
    [0.63, '#2b2c2e'],
    [0.95, '#323337'],
    [1, '#18191a'],
  ])
    g.addColorStop(x, col);
  ctx.fillStyle = g;
  ctx.fillRect(365, 0, 147, 408);
  for (let i = 0; i < 61; i++) {
    ctx.fillStyle = i % 3 ? '#00000012' : '#ffffff09';
    ctx.fillRect(372 + i * 2.15, 0, 1, 408);
  }
  if (tyre === 'I' || tyre === 'W') {
    const wet = tyre === 'W';
    ctx.save();
    ctx.beginPath();
    ctx.rect(366, 0, 145, 408);
    ctx.clip();
    ctx.fillStyle = '#0c0d0e';
    for (const offset of wet ? [-31, -8, 8, 31] : [-6, 6]) ctx.fillRect(436 + offset, 0, wet ? 5 : 3, 408);
    for (let i = -1; i < 23; i++) {
      const y = 6 + (i * 386) / 22;
      for (const q of [-1, 1])
        fill(
          ctx,
          '#101113',
          438 + q * 7,
          y,
          438 + q * 71,
          y + 11,
          438 + q * 71,
          y + 18,
          438 + q * 7,
          y + (wet ? 6 : 3),
        );
    }
    ctx.restore();
  }
  ['#17181b', '#101116', '#686e79', '#3c4246', '#eab970', '#c8c8c8'].forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.fillRect(369 + i * 23, 411, 23, 100);
  });
  return ctx.canvas;
}
