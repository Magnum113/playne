import { builder } from './battle-models.js';
import { axles } from './tyres.js';
import { mounts } from './armory.js';

// Ширина по порогу и координаты переднего и заднего свесов.
// Открытый болид получает отдельные кронштейны для антикрыльев.
const profiles = [
  [0.887, 2.04, 2, 0.61],
  [0.972, 2.27, 2.28, 0.45],
  [0.907, 2.29, 2.29, 0.55],
  [0.976, 2.27, 2.3, 0.51],
  [0.982, 2.17, 2.22, 0.44],
  [0.881, 2.26, 2.26, 0.48],
  [1, 2.38, 2.42, 0.43],
  [0.977, 2.3, 2.17, 0.43],
  [0.972, 2.23, 2.27, 0.46],
  [0.916, 2.29, 2.31, 0.53],
  [0.85, 2.69, 2.52, 0.32],
];

const coal = 0x141627,
  black = 0x070b15,
  smoke = 0x343646,
  nickel = 0x9ea5ae;
const enamel = 0xfff0c9,
  brass = 0xffb232,
  ember = 0xfa3921;
const colors = [
  [0xbb1731, 0xffb123, 0xff3f18], // Они
  [0xee5414, 0xffb314, 0x21ffeb], // Мегалодон
  [0x6631e3, 0xabfe16, 0x92ff33], // Богомол
];

export function displayRadius(id) {
  const [width, front, back] = profiles[id];
  return Math.hypot(width, Math.max(front + 0.22, back + 0.29));
}
export const exhaustHeight = (id) => (id === 10 ? 0.7 : profiles[id][3] + 0.025);
export const exhaustZ = (id) => profiles[id][2] + 0.235;
export const plume = (skin) => colors[skin][2];

export function armorGeometry(id, skin) {
  const [width, front, back, level] = profiles[id],
    [tint, trim, neon] = colors[skin];
  const [xf, xr] = axles[id],
    [roof, center] = mounts[id];
  const formula = id === 10,
    nose = -front - 0.043,
    deck = exhaustHeight(id);
  const a = builder(),
    lights = builder();
  const { plate, box, rod, tube } = a;
  const xWidth = formula ? 0.68 : 0.794;
  const mirror = (s, points, y = 0) => points.map(([x, v]) => [x * s, v + y]);
  function cheek(s, outline, distance, color, thickness = 0.021, glow = false) {
    (glow ? lights : a).plate(color, mirror(s, outline, level), nose - distance, thickness, false, 0.002);
  }
  // Передний отбойник с рельефным оскалом. Геометрия зубов даёт
  // настоящие тени на решётку, даже на кадровке снизу.
  box(black, 0, level - 0.038, nose + 0.157, 2 * xWidth, 0.327, 0.371, 0.073);
  box(coal, 0, level + 0.109, nose + 0.042, xWidth * 1.93, 0.132, 0.24, 0.048);
  box(coal, 0, level - 0.216, nose + 0.091, 2 * xWidth + 0.111, 0.082, 0.362, 0.027);
  box(trim, 0, level - 0.202, nose - 0.088, 2 * xWidth - 0.067, 0.039, 0.037, 0.011);
  box(black, 0, level - 0.027, nose - 0.058, 1.128, 0.237, 0.066, 0.028);
  for (const s of [-1, 1]) {
    const xv = width * s;
    // Две щёки, оптика с глубокими скошенными визорами.
    cheek(
      s,
      [
        [0.38, -0.178],
        [0.514, 0.116],
        [xWidth + 0.06, 0.199],
        [xWidth + 0.116, 0.083],
        [xWidth, -0.211],
      ],
      0.043,
      tint,
      0.118,
    );
    cheek(
      s,
      [
        [0.255, 0.148],
        [xWidth + 0.073, 0.28],
        [xWidth, 0.044],
        [0.372, 0.021],
      ],
      0.124,
      coal,
      0.079,
    );
    cheek(
      s,
      [
        [0.331, 0.132],
        [xWidth + 0.032, 0.237],
        [xWidth - 0.074, 0.1],
        [0.442, 0.063],
      ],
      0.17,
      neon,
      0.014,
      true,
    );
    cheek(
      s,
      [
        [0.484, 0.167],
        [xWidth + 0.05, 0.279],
        [xWidth, 0.212],
      ],
      0.181,
      trim,
    );
    cheek(
      s,
      [
        [0.66, -0.16],
        [xWidth, 0.09],
        [xWidth + 0.072, 0.063],
        [xWidth - 0.071, -0.178],
      ],
      0.113,
      smoke,
    );
    for (let i = 0; i < 2; i++)
      tube(nickel, s * (xWidth - 0.066 - i * 0.098), level - 0.139, nose - 0.127, 0.023, 0.041);
    if (skin === 1) {
      for (let j = 0; j < 4; j++) {
        const x = j * 0.12,
          l = 0.035 + (j % 3) * 0.017;
        cheek(
          s,
          [
            [x + 0.012, 0.088],
            [x + 0.106, 0.096],
            [x + 0.055, -l],
          ],
          0.119,
          enamel,
          0.028,
        );
        if (j !== 3)
          cheek(
            s,
            [
              [x + 0.071, -0.158],
              [x + 0.153, -0.156],
              [x + 0.118, -0.07],
            ],
            0.114,
            enamel,
            0.023,
          );
      }
    } else if (skin === 0) {
      rod(
        brass,
        [s * 0.62, level - 0.135, nose - 0.101],
        [s * 0.55, level - 0.047, nose - 0.221],
        0.101,
        0.079,
      );
      rod(
        enamel,
        [s * 0.55, level - 0.047, nose - 0.221],
        [s * 0.43, level + 0.231, nose - 0.16],
        0.08,
        0.005,
      );
      for (let j = 0; j < 3; j++)
        cheek(
          s,
          [
            [0.027 + j * 0.126, -0.118],
            [0.117 + j * 0.126, -0.119],
            [0.131 + j * 0.126, 0.033],
            [0.09 + j * 0.126, 0.09],
            [0.04 + j * 0.126, 0.041],
          ],
          0.105,
          brass,
        );
      // Рога из отдельных металлических сегментов.
      const root = [s * 0.71, level + 0.145, nose + 0.281],
        elbow = [s * 1.066, level + 0.322, nose + 0.408],
        bend = [s * 1.169, level + 0.611, nose + 0.701],
        point = [s * 1.066, level + 0.878, nose + 1.061];
      rod(tint, root, elbow, 0.142, 0.126);
      rod(coal, elbow, bend, 0.129, 0.072);
      rod(brass, elbow, [s * 1.09, level + 0.406, nose + 0.5], 0.14, 0.122);
      rod(enamel, bend, point, 0.074, 0.001);
    } else {
      cheek(
        s,
        [
          [0.48, -0.089],
          [0.335, 0.053],
          [0.068, -0.131],
          [0.379, -0.167],
        ],
        0.151,
        trim,
        0.048,
      );
      cheek(
        s,
        [
          [0.518, 0.152],
          [0.633, 0.131],
          [0.486, -0.108],
          [0.365, -0.035],
        ],
        0.184,
        tint,
        0.057,
      );
      rod(coal, [s * 0.695, level + 0.06, nose + 0.25], [s * 0.997, level + 0.285, nose + 0.29], 0.11, 0.073);
      plate(
        tint,
        [
          [nose - 0.249, level + 0.071],
          [nose + 0.018, level + 0.192],
          [nose + 0.788, level + 0.491],
          [nose + 0.265, level + 0.063],
        ],
        s * 0.982,
        0.067,
      );
      plate(
        trim,
        [
          [nose - 0.247, level + 0.071],
          [nose + 0.757, level + 0.476],
          [nose + 0.322, level + 0.233],
        ],
        s * 1.025,
        0.016,
      );
    }
    // Крепление поперечины, трапеции из труб, защита порогов.
    const bottom = [s * 0.608, roof + 0.01, center + 0.165],
      outside = [xv, 0.387, 0.463];
    rod(coal, bottom, outside, 0.055);
    rod(trim, bottom, [xv, 0.487, -0.528], 0.033);
    rod(smoke, [s * 0.372, roof - 0.097, center - 0.22], [s * 0.778, roof + 0.054, center - 0.22], 0.066);
    const lo = -xf + 0.382,
      hi = xr - 0.415;
    box(coal, xv * 0.92, 0.215, (lo + hi) * 0.5, 0.257, 0.197, hi - lo, 0.033);
    plate(
      coal,
      [
        [lo, 0.21],
        [lo + 0.1, 0.484],
        [hi - 0.112, 0.661],
        [hi, 0.31],
        [hi - 0.06, 0.16],
      ],
      xv,
      0.127,
    );
    plate(
      tint,
      [
        [lo + 0.01, 0.268],
        [lo + 0.219, 0.453],
        [hi - 0.017, 0.538],
        [hi - 0.21, 0.24],
      ],
      xv + s * 0.08,
      0.05,
    );
    plate(
      black,
      [
        [lo - 0.06, 0.26],
        [hi, 0.478],
        [hi - 0.08, 0.191],
        [lo, 0.173],
      ],
      xv + s * 0.11,
      0.013,
    );
    for (let n = 0; n < 3; n++) {
      const z = lo + 0.08 + n * 0.191;
      plate(
        trim,
        [
          [z, 0.319],
          [z + 0.143, 0.328],
          [z + 0.392, 0.591 + n * 0.045],
          [z + 0.247, 0.571],
        ],
        xv + s * 0.12,
        0.028,
      );
    }
    rod(nickel, [xv + s * 0.085, 0.196, lo + 0.064], [xv + s * 0.085, 0.196, hi - 0.019], 0.032);
    for (let k = 0; k < 4; k++) {
      const z = hi - 0.14 - k * 0.114;
      rod(black, [xv, 0.319, z], [xv + s * 0.118, 0.496 - k * 0.023, z + 0.045], 0.046);
      rod(
        brass,
        [xv + s * 0.118, 0.496 - k * 0.023, z + 0.045],
        [xv + s * 0.173, 0.589 - k * 0.024, z + 0.124],
        0.054,
        0.046,
      );
      rod(
        black,
        [xv + s * 0.173, 0.589 - k * 0.024, z + 0.124],
        [xv + s * 0.178, 0.597 - k * 0.024, z + 0.132],
        0.034,
      );
    }
    // Контуры хвоста над задними колёсами. Три совершенно разных профиля.
    const start = back - (formula ? 0.93 : 1.393);
    const fin = (points, color, dx = 0, d = 0.056) =>
      plate(
        color,
        points.map(([z, y]) => [start + z, deck + y]),
        s * (width - 0.077 + dx),
        d,
      );
    rod(
      coal,
      [s * 0.528, deck - 0.078, back - 0.08],
      [s * (width - 0.081), deck + 0.317, back - 0.365],
      0.113,
    );
    fin(
      [
        [0.007, 0.054],
        [0.823, 0.115],
        [1.277, -0.016],
        [1.261, 0.325],
        [0.464, 0.439],
      ],
      coal,
      0,
      0.131,
    );
    if (skin === 1) {
      fin(
        [
          [0.025, 0.195],
          [0.542, 0.735],
          [1.172, 1.031],
          [0.907, 0.67],
          [1.011, 0.347],
          [1.355, 0.23],
        ],
        tint,
        0.018,
        0.088,
      );
      fin(
        [
          [0.12, 0.283],
          [0.542, 0.745],
          [1.178, 1.045],
          [0.591, 0.621],
        ],
        trim,
        0.072,
        0.036,
      );
      fin(
        [
          [0.238, 0.323],
          [0.84, 0.77],
          [0.759, 0.589],
          [0.828, 0.424],
        ],
        coal,
        0.074,
        0.024,
      );
      for (let j = 0; j < 3; j++)
        fin(
          [
            [0.477 + j * 0.1, 0.394],
            [0.622 + j * 0.092, 0.584],
            [0.611 + j * 0.094, 0.471],
          ],
          enamel,
          0.097,
          0.022,
        );
    } else if (skin === 0) {
      fin(
        [
          [0, 0.19],
          [0.792, 0.643],
          [1.303, 0.558],
          [1.202, 0.185],
        ],
        tint,
        0.043,
      );
      for (let j = 0; j < 3; j++) {
        const v = [s * (width - 0.023), deck + 0.36 + j * 0.055, start + 0.314 + j * 0.292];
        const e = [s * (width + 0.077), deck + 0.554 + j * 0.117, v[2] + 0.128];
        rod(brass, v, e, 0.102, 0.076);
        rod(enamel, e, [s * (width + 0.087), e[1] + 0.161 + j * 0.076, e[2] + 0.171], 0.081, 0.002);
      }
    } else {
      for (let j = 0; j < 2; j++) {
        const y = j * 0.324;
        fin(
          [
            [0.015, 0.181],
            [0.56, 0.41 + y * 0.33],
            [1.571, 0.456 + y * 1.6],
            [0.964, 0.212 + y],
          ],
          tint,
          0.036 + j * 0.062,
          0.08,
        );
        fin(
          [
            [0.1, 0.232],
            [1.602, 0.474 + y * 1.6],
            [1.146, 0.398 + y * 1.24],
          ],
          trim,
          0.08 + j * 0.062,
          0.025,
        );
      }
    }
    // Турбины со светящимися соплами и бронекольцом. Бортовые цвета
    // читаются и от третьего лица, и у преследуемого соперника.
    const x = s * (formula ? 0.413 : 0.621);
    tube(coal, x, deck, back - 0.023, 0.253, 0.414, 0.234, 14);
    tube(tint, x, deck, back + 0.128, 0.244, 0.124, 0.248, 14);
    tube(nickel, x, deck, back + 0.205, 0.204, 0.062, 0.243, 14);
    tube(black, x, deck, back + 0.236, 0.182, 0.021);
    lights.tube(neon, x, deck, back + 0.252, 0.151, 0.02);
    tube(black, x, deck, back + 0.265, 0.119, 0.021);
    lights.tube(0xffaf3d, x, deck, back + 0.278, 0.071, 0.02);
    for (let k = 0; k < 8; k++) {
      const a = k * 0.785398;
      tube(trim, x + Math.cos(a) * 0.215, deck + Math.sin(a) * 0.215, back + 0.204, 0.022, 0.048);
    }
    plate(
      coal,
      mirror(
        s,
        [
          [0.035, 0.056],
          [0.365, 0.143],
          [0.543, -0.054],
          [0.259, -0.193],
          [0.025, -0.101],
        ],
        deck,
      ),
      back + 0.054,
      0.176,
      false,
    );
    lights.plate(
      neon,
      mirror(
        s,
        [
          [0.047, 0.048],
          [0.345, 0.077],
          [0.292, -0.002],
          [0.117, -0.038],
        ],
        deck,
      ),
      back + 0.152,
      0.018,
      false,
    );
  }
  return { shell: a.done(), leds: lights.done() };
}
