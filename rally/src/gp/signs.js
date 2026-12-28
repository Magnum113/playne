import * as THREE from 'three';
import { teams } from './teams.js';

// One atlas for banners, seats, pit boards and distance markers. Leave a
// gutter on every side, otherwise the distant mip levels pick up neighbours.
export function signage(track, random, mobile = false) {
  const size = 2048;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = mobile ? 1536 : size;
  const g = canvas.getContext('2d');
  // Draw at the physical atlas size while preserving every sign's UVs.
  g.scale(canvas.width / size, canvas.height / size);
  const uv = (x, y, w, h) => [(x + 3) / size, 1 - (y + h - 3) / size, (x + w - 3) / size, 1 - (y + 3) / size];
  const white = '#f9faf9',
    black = '#131826',
    mint = '#50f7d0',
    red = '#eb2b36';
  function rect(x, y, w, h, color) {
    g.fillStyle = color;
    g.fillRect(x, y, w, h);
  }
  function text(str, x, y, width, height, color, italic = true) {
    g.save();
    g.translate(x, y);
    g.font = '900 ' + height + 'px Arial, sans-serif';
    g.textBaseline = 'middle';
    g.textAlign = 'center';
    g.fillStyle = color;
    const k = width / g.measureText(str).width;
    g.transform(k, 0, italic ? -0.215 : 0, 1, 0, 0);
    g.fillText(str, 0, height * 0.047);
    g.restore();
  }
  function band(x, y, w, h, color) {
    g.save();
    g.translate(x, y);
    g.transform(1, 0, -0.32, 1, 0, 0);
    rect(0, 0, w, h, color);
    g.restore();
  }
  function circle(x, y, r, color) {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fillStyle = color;
    g.fill();
  }
  rect(0, 0, size, size, black);
  const pits = teams.map((team, i) => {
    const y = 128 * i;
    band(51, y, 254, 128, team.color);
    band(320, y, 22, 128, team.color);
    text(String(team.numbers[0]), 153, y + 64, team.numbers[0] > 9 ? 109 : 52, 94, black);
    text(team.name.toUpperCase(), 614, y + 64, Math.min(484, team.name.length * 52), 86, white);
    text(team.car, 925, y + 64, 122, 44, team.color);
    return uv(0, y, 1024, 128);
  });
  const country = track.title;
  const sponsors = [
    [black, mint, 'PLAYNE', white],
    [mint, black, 'PLAYNE', black],
    [red, white, country, white],
    [black, white, 'GP  26', red],
    ['#153587', white, country, mint],
  ].map(([bg, fg, name, stripes], i) => {
    const y = (11 + i) * 128;
    rect(0, y, 1024, 128, bg);
    for (let k = 0; k < 3; k++) {
      band(52 + k * 42, y, 30, 128, stripes);
      band(903 + k * 42, y, 30, 128, stripes);
    }
    text(name, 512, y + 64, Math.min(644, name.length * 84), 103, fg);
    return uv(0, y, 1024, 128);
  });

  // Individual silhouettes rendered into a single seating plane. The aisles
  // follow the supporting rails in the Blender model.
  const palette = [red, '#f2eee4', '#b4c6da', '#526d97', '#d2e6ee', '#414359', '#f09325', '#4b4d55', mint];
  const shirts = ['#fa4732', '#a72221', '#fd7e26', '#2c5694', white, '#f5ca24', '#e24e30'];
  const fan =
    shirts[
      ['monza', 'spa', 'silverstone', 'spielberg', 'suzuka', 'interlagos', 'austin'].indexOf(track.key)
    ] ?? shirts[track.round % shirts.length];
  const crowd = uv(1024, 0, 1024, 720);
  for (let row = 0; row < 18; row++) {
    const y = row * 40;
    rect(1024, y, 1024, 40, '#465369');
    rect(1024, y + 30, 1024, 10, '#252839');
    for (let j = 0; j < 42; j++) {
      const x = 1024 + ((j + 0.5) * 1024) / 42;
      if (j === 5 || j === 26) {
        rect(x - 15, y, 32, 32, '#9596a0');
        continue;
      }
      const shirt = random() < 0.32 ? fan : palette[Math.floor(random() * palette.length)];
      const l = y + 12 + random() * 7;
      rect(x - 9, l + 6, 18, 19, shirt);
      circle(x, l + 9, 9.3, shirt);
      circle(x, l - 3, 6, random() < 0.25 ? '#966e58' : '#f3bb91');
      circle(x - 1, l - 6, 5, random() < 0.41 ? red : '#322521');
      if (random() < 0.12) rect(x + 7, l - 15, 3.8, 24, '#f3bb91');
      rect(x - 8, l + 19, 17, 7, '#242532');
    }
  }
  const shade = g.createLinearGradient(0, 0, 0, 720);
  shade.addColorStop(0, '#08162995');
  shade.addColorStop(1, '#08162920');
  rect(1024, 0, 1024, 720, shade);

  const brakes = [150, 100, 50, 80].map((n, i) => {
    const x = 1024 + i * 256,
      y = 736;
    rect(x, y, 256, 200, white);
    if (i === 3) {
      circle(x + 128, y + 100, 96, red);
      circle(x + 128, y + 100, 72, white);
    }
    text(n + '', x + 128, y + 101, i === 3 ? 102 : 209, i === 3 ? 102 : 160, '#121622', false);
    return uv(x, y, 256, 200);
  });

  g.save();
  g.translate(1024, 950);
  const w = 368,
    h = 232;
  g.beginPath();
  g.rect(0, 0, w, h);
  g.clip();
  const flag = uv(1024, 950, w, h);
  rect(0, 0, w, h, white);
  if (track.key === 'monza' || track.key === 'spa') {
    rect(0, 0, 122, h, track.key === 'monza' ? '#118955' : '#121212');
    if (track.key === 'spa') rect(122, 0, 124, h, '#ffdc33');
    rect(246, 0, 122, h, red);
  } else if (track.key === 'spielberg') {
    rect(0, 0, w, h / 3, red);
    rect(0, (h * 2) / 3, w, h / 3, red);
  } else if (track.key === 'suzuka') {
    circle(184, 116, 72, '#c21836');
  } else if (track.key === 'interlagos') {
    rect(0, 0, w, h, '#119656');
    g.beginPath();
    g.moveTo(24, 116);
    g.lineTo(184, 22);
    g.lineTo(344, 116);
    g.lineTo(184, 210);
    g.fillStyle = '#ffde37';
    g.fill();
    circle(184, 116, 54, '#263f83');
  } else if (track.key === 'silverstone') {
    rect(0, 0, w, h, '#213980');
    for (const a of [-0.56, 0.56, 0, Math.PI / 2]) {
      g.save();
      g.translate(184, 116);
      g.rotate(a);
      const b = Math.abs(a) === 0.56 ? 20 : 37;
      rect(-250, -b, 500, b * 2, white);
      rect(-250, -b * 0.55, 500, b * 1.1, red);
      g.restore();
    }
  } else if (!['austin', 'miami', 'vegas'].includes(track.key)) {
    // Fixed colour bands work on platforms without emoji flags.
    const bands = (colors, vertical = false) =>
      colors.forEach((c, i) => {
        const x = vertical ? w / colors.length : w,
          y = vertical ? h : h / colors.length;
        rect(vertical ? x * i : 0, vertical ? 0 : y * i, x + 1, y + 1, c);
      });
    function star(x, y, r, color, n = 5) {
      g.beginPath();
      for (let j = 0; j < 2 * n; j++) {
        const a = (j * Math.PI) / n - Math.PI / 2,
          d = j % 2 ? r * 0.41 : r;
        g.lineTo(x + d * Math.cos(a), y + d * Math.sin(a));
      }
      g.fillStyle = color;
      g.fill();
    }
    const navy = '#102974',
      green = '#108657',
      gold = '#ffd245';
    switch (track.key) {
      case 'melbourne':
        rect(0, 0, w, h, navy);
        g.save();
        g.scale(0.48, 0.47);
        for (const a of [-0.56, 0.56, 0, Math.PI / 2]) {
          g.save();
          g.translate(w / 2, h / 2);
          g.rotate(a);
          rect(-230, -23, 460, 46, white);
          rect(-230, -13, 460, 26, red);
          g.restore();
        }
        g.restore();
        star(85, 170, 39, white, 7);
        for (const [x, y] of [
          [275, 36],
          [220, 104],
          [321, 88],
          [278, 191],
          [295, 134],
        ])
          star(x, y, 15, white, 7);
        break;
      case 'shanghai':
        rect(0, 0, w, h, red);
        star(68, 63, 38, gold);
        for (const [x, y] of [
          [130, 22],
          [151, 49],
          [151, 82],
          [129, 106],
        ])
          star(x, y, 13, gold);
        break;
      case 'montreal':
        rect(0, 0, 93, h, red);
        rect(w - 93, 0, 93, h, red);
        star(184, 115, 74, red, 11);
        rect(180, 137, 8, 66, red);
        break;
      case 'monaco':
        bands([red, white]);
        break;
      case 'barcelona':
      case 'madrid':
        bands([red, gold, gold, red]);
        rect(80, 90, 36, 49, red);
        circle(98, 142, 17, red);
        star(98, 82, 17, '#99620b');
        break;
      case 'hungaroring':
        bands([red, white, green]);
        break;
      case 'zandvoort':
        bands([red, white, navy]);
        break;
      case 'baku':
        bands(['#029abe', red, green]);
        circle(178, 116, 32, white);
        circle(187, 116, 26, red);
        star(217, 116, 13, white, 8);
        break;
      case 'sepang':
        for (let i = 0; i < 14; i += 2) rect(0, (h * i) / 14, w, h / 14, red);
        rect(0, 0, 190, 132, navy);
        circle(81, 66, 49, gold);
        circle(96, 66, 43, navy);
        star(123, 66, 33, gold, 14);
        break;
      case 'singapore':
        bands([red, white]);
        circle(64, 58, 43, white);
        circle(84, 58, 45, red);
        for (let i = 0; i < 5; i++)
          star(92 + 28 * Math.sin(i * Math.PI * 0.4), 58 - 28 * Math.cos(i * Math.PI * 0.4), 10, white);
        break;
      case 'mexico':
        bands([green, white, red], true);
        circle(183, 121, 34, green);
        circle(183, 111, 28, white);
        star(183, 108, 27, '#8e6533');
        break;
      case 'lusail':
        rect(110, 0, w, h, '#8c123d');
        for (let i = 0; i < 9; i++) {
          g.fillStyle = white;
          g.beginPath();
          g.moveTo(109, (h * i) / 9);
          g.lineTo(152, (h * (i + 0.5)) / 9);
          g.lineTo(109, (h * (i + 1)) / 9);
          g.fill();
        }
        break;
      case 'yasmarina':
        bands([green, white, black]);
        rect(0, 0, w * 0.26, h, red);
        break;
    }
  } else {
    for (let i = 0; i < 13; i += 2) rect(0, (i * h) / 13, w, h / 13, '#bf263c');
    rect(0, 0, 154, 125, '#213980');
    for (let j = 0; j < 9; j++)
      for (let i = 0; i < (j % 2 ? 5 : 6); i++) circle(14 + i * 25 + (j % 2) * 13, 10 + j * 13, 3.6, white);
  }
  g.restore();

  const pit = uv(1408, 950, 640, 232);
  rect(1408, 950, 640, 232, mint);
  text('PIT', 1642, 1066, 319, 194, black);
  text(track.pitSide > 0 ? '»' : '«', 1921, 1056, 166, 232, black);
  const title = uv(1024, 1200, 1024, 128);
  rect(1024, 1200, 1024, 128, '#152039');
  band(1068, 1200, 264, 128, mint);
  text('GP 26', 1184, 1264, 191, 76, black);
  text(country, 1671, 1264, Math.min(651, 84 * country.length), 92, white);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return { texture, pits, sponsors, crowd, brakes, flag, title, pit };
}

export function catchFence() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const g = canvas.getContext('2d');
  g.strokeStyle = '#273648';
  g.lineWidth = 1.45;
  g.beginPath();
  for (let x = -128; x <= 384; x += 16) {
    g.moveTo(x, 0);
    g.lineTo(x + 128, 128);
    g.moveTo(x, 0);
    g.lineTo(x - 128, 128);
  }
  g.stroke();
  g.fillStyle = '#4c596b';
  for (const y of [0, 60, 124]) g.fillRect(0, y, 256, 3);
  g.fillRect(0, 0, 7, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

// Vertices at the pole are fixed. The free edge picks up both a large
// travelling wave and a faster ripple. One batch reuses the signage atlas.
export function flagMaterial(map, clock) {
  const mat = new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.gpClock = clock;
    shader.vertexShader =
      'uniform float gpClock; attribute vec4 cloth; varying float gpFold;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        float edge=cloth.z;
        float phase = cloth.w+edge*6.1-gpClock*4.3;
        float height = (uv.y-.477)*7.;
        float billow = sin(phase+.32*height)+.24*sin(2.42*phase-height*1.35);
        transformed.xz += cloth.xy*edge*(.47+.235*billow);
        transformed.y += edge*(-.155+.08*sin(phase*1.68));
        gpFold=1.+edge*(.25*cos(phase)+.12*sin(2.42*phase));
      `,
      );
    shader.fragmentShader =
      'varying float gpFold;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      outgoingLight *= gpFold;
      outgoingLight += diffuseColor.rgb*.14*gpFold;
      #include <opaque_fragment>
    `,
      );
  };
  return mat;
}
