import { FLOW_COLORS, makeFlowPuzzle } from "../src/flow";
import type { ChallengeGame, PublicChallenge } from "../src/challenges";
import { LINE_INTRO_PATH, LINE_INTRO_PUZZLE } from "../src/line";

const tile = (x: number, y: number, size: number, color: string, rx = 6) =>
  `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${rx}" fill="${color}"/>`;
const shapes = (cells: number[][], x: number, y: number, color: string) =>
  cells.map(([cx, cy]) => tile(x + cx * 35, y + cy * 35, 31, color)).join("");
const hex = (x: number, y: number, color: string) =>
  `<path d="M${x} ${y - 35}l30.31 17.5v35L${x} ${y + 35}l-30.31-17.5v-35Z" fill="${color}" stroke="#fffefa" stroke-width="4"/>`;

/** Public game art only. Never include solution paths or move logs. */
export function challengeArt(
  game: ChallengeGame,
  flow?: PublicChallenge["flow"],
  mode?: PublicChallenge["mode"],
): string {
  const art: Record<ChallengeGame, () => string> = {
    flow: () => {
      const puzzle = makeFlowPuzzle(
        flow?.kind ?? "level",
        flow?.kind === "daily" ? flow.key : Number(flow?.key ?? 1),
        flow?.version ?? 2,
      );
      const dense = flow?.version === 4;
      const step = Math.min(
          13,
          264 / (dense ? Math.max(puzzle.width, puzzle.height) : puzzle.height),
        ),
        left = 878 - (puzzle.width * step) / 2,
        top = 188 + (dense ? (264 - puzzle.height * step) / 2 : 0);
      const cubes = puzzle.cells
        .map((color, i) => {
          if (color < 0) return "";
          const x = left + (i % puzzle.width) * step,
            y = top + Math.floor(i / puzzle.width) * step;
          return `<rect x="${x}" y="${y + 2}" width="${step - 0.5}" height="${step - 0.5}" rx="2.5" fill="${FLOW_COLORS[color].dark}"/>${tile(x, y, step - 0.5, FLOW_COLORS[color].hex, 2.5)}`;
        })
        .join("");
      const ant = (x: number, color: string) =>
        `<g transform="translate(${x} 469)" stroke="#38534c" stroke-width="2" stroke-linecap="round"><path d="m-5-7-9-7m19 7 9-7m-20 12-10 2m22-2 10 2m-20 2-8 10m18-10 8 10"/><ellipse cy="8" rx="7" ry="9" fill="${color}"/><ellipse cy="-1" rx="5" ry="6" fill="${color}"/><path d="m-4-14-4-8m12 8 4-8"/><ellipse cy="-12" rx="9" ry="8" fill="${color}"/><circle cx="-4" cy="-14" r="3" fill="white" stroke="none"/><circle cx="4" cy="-14" r="3" fill="white" stroke="none"/><circle cx="-4" cy="-15" r="1.5" fill="#26362e" stroke="none"/><circle cx="4" cy="-15" r="1.5" fill="#26362e" stroke="none"/></g>`;
      return `<rect x="710" y="180" width="336" height="312" rx="20" fill="#ffe1b3"/><rect x="${dense ? 737 : left - 9}" y="${dense ? 182 : top - 6}" width="${dense ? 282 : puzzle.width * step + 18}" height="${dense ? 282 : puzzle.height * step + 18}" rx="10" fill="#fff6e0"/>${cubes}<ellipse cx="878" cy="475" rx="21" ry="8" fill="#484a42"/>${ant(819, "#ff887c")}${ant(937, "#62cfb4")}`;
    },
    malokto: () => `<g transform="translate(874 343)">
      <defs>
        <linearGradient id="malokto-cave" x2="70%" y2="100%">
          <stop stop-color="#52ab96"/><stop offset="1" stop-color="#342543"/>
        </linearGradient>
        <clipPath id="malokto-clip"><rect x="-168" y="-126" width="336" height="252" rx="26"/></clipPath>
      </defs>
      <g clip-path="url(#malokto-clip)">
        <path d="M-168-126H168V126H-168Z" fill="url(#malokto-cave)"/>
        <path d="M-48-126H66L22 46-59 98Z" fill="#c7f2cc" opacity=".32"/>
        <path d="M-168-126h84l32 29-66 30 32 38-52 36 60 57-28 62h-62Z" fill="#1b443f"/>
        <path d="M168-126h-44l-27 43 27 40-61 52 52 39-38 34 21 44h70Z" fill="#24334c"/>
        <path d="m-140 107 12-61 39 34 1 40Zm245-39 6-58 27 28-5 38Z" fill="#ae8eed"/>
        <path d="m-128 46 7 46 33 28-1-40Zm239-36 5 44 17 22 5-38Z" fill="#7953b4"/>
        <g transform="rotate(9)">
          <path d="M-22-36v-9q0-9 9-9h26q9 0 9 9v9" fill="none" stroke="#103f3e" stroke-width="9"/>
          <path d="M-24-38H24L41-16V19L22 40H-22L-41 19v-35Z" fill="#fcf2dd" stroke="#73b6a4" stroke-width="3"/>
          <path d="M-29 32h58l-7 8h-44Z" fill="#ad94db"/>
          <circle r="25" fill="#125956" stroke="#c6e6d8" stroke-width="3"/>
          <path d="M0-19 16-8 13 11 0 19-13 11-16-8Z" fill="#92f7cd"/>
          <path d="M0-19 16-8 0 5-16-8ZM0 5v14l13-8 3-19Z" fill="#47c6ab"/>
        </g>
      </g>
    </g>`,
    perception: () => `<g transform="translate(709 234) scale(.86)">
      <rect x="20" y="34" width="118" height="132" rx="20" fill="#e1f3ec" transform="rotate(-7 79 100)"/>
      <g fill="#137866">${[[48,66],[77,58],[106,70],[43,98],[74,91],[104,103],[54,127],[86,125]].map(([x,y])=>`<circle cx="${x}" cy="${y}" r="7"/>`).join("")}</g>
      <rect x="148" y="18" width="124" height="148" rx="20" fill="#eee6fb"/>
      <path d="M171 133h76M184 133l43-80" stroke="#7953b4" stroke-width="5" stroke-linecap="round"/>
      <path d="M215 133a31 31 0 0 0-16-27" fill="none" stroke="#7953b4" stroke-width="2" stroke-dasharray="4 4"/>
      <circle cx="227" cy="53" r="8" fill="#7953b4"/><circle cx="184" cy="133" r="5" fill="#fffefa" stroke="#7953b4" stroke-width="3"/>
      <rect x="282" y="34" width="118" height="132" rx="20" fill="#f9e9d8" transform="rotate(7 341 100)"/>
      <path d="M298 109h11l8-22 12 43 13-63 12 42h30" fill="none" stroke="#995726" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
      <g fill="#995726"><circle cx="318" cy="148" r="3"/><circle cx="339" cy="148" r="3"/><circle cx="360" cy="148" r="3"/></g>
    </g>`,
    circle: () =>
      `<path d="M877 195C955 192 1020 257 1020 337s-59 142-140 143c-79 1-143-62-143-141s59-143 140-144Z" fill="none" stroke="#137866" stroke-width="3.5" stroke-linecap="round"/><circle cx="879" cy="337" r="4.5" fill="#137866"/>`,
    flash: () =>
      Array.from({ length: 16 }, (_, i) =>
        tile(
          754 + (i % 4) * 66,
          209 + Math.floor(i / 4) * 66,
          58,
          [1, 4, 6, 10, 15].includes(i) ? "#137866" : "#e9eeea",
          8,
        ),
      ).join(""),
    rotate: () =>
      `<rect x="738" y="260" width="137" height="158" rx="19" fill="#eee6fb"/>${shapes(
        [
          [0, 0],
          [0, 1],
          [0, 2],
          [1, 2],
          [2, 2],
        ],
        753,
        284,
        "#7953b4",
      )}<rect x="917" y="260" width="137" height="158" rx="19" fill="#e1f3ec"/>${shapes(
        [
          [0, 0],
          [1, 0],
          [2, 0],
          [0, 1],
          [0, 2],
        ],
        932,
        284,
        "#137866",
      )}<path d="M868 236a36 36 0 0 1 57 0m-1-15 1 15-15-1" fill="none" stroke="#7953b4" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,
    line: () => {
      const p = LINE_INTRO_PUZZLE;
      return `<rect x="758" y="216" width="240" height="240" rx="16" fill="#fffefa" stroke="#dedfd8" stroke-width="1.5"/>${[1, 2].map((n) => `<path d="M${758 + n * 80} 216v240M758 ${216 + n * 80}h240" stroke="#e8e9e2" stroke-width="1.5"/>`).join("")}<polyline points="${LINE_INTRO_PATH.map((c) => `${798 + (c % 3) * 80},${256 + Math.floor(c / 3) * 80}`).join(" ")}" fill="none" stroke="#137866" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>${Object.entries(
        p.numbers,
      )
        .map(([cell, n]) => {
          const x = 798 + (Number(cell) % 3) * 80,
            y = 256 + Math.floor(Number(cell) / 3) * 80;
          return `<circle cx="${x}" cy="${y}" r="19" fill="#fffefa" stroke="#137866" stroke-width="2"/><text x="${x}" y="${y + 7}" font-size="20" font-weight="700" text-anchor="middle" fill="#252a2d">${n}</text>`;
        })
        .join("")}`;
    },
    slide: () =>
      `<rect x="752" y="211" width="252" height="252" rx="16" fill="#fffefa" stroke="#dedfd8" stroke-width="1.5"/>${[1, 2, 3, 4, 5].map((n) => `<path d="M${752 + n * 42} 211v252M752 ${211 + n * 42}h252" stroke="#e8e9e2"/>`).join("")}<rect x="757" y="300" width="74" height="32" rx="7" fill="#b03434"/><rect x="841" y="258" width="32" height="74" rx="7" fill="#bea5f7"/><rect x="925" y="216" width="32" height="116" rx="7" fill="#137866"/><rect x="799" y="384" width="116" height="32" rx="7" fill="#eab385"/><rect x="967" y="342" width="32" height="74" rx="7" fill="#c8e4da"/><path d="M1013 316h38m-10-10 10 10-10 10" fill="none" stroke="#b03434" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,
    dispatch: () =>
      `<g stroke-linecap="round" stroke-linejoin="round"><path d="M731 336h140l99-98h58M871 336h157M871 336l99 98h58" fill="none" stroke="#a8b4b2" stroke-width="13"/><path d="M731 336h140l99-98h58M871 336h157M871 336l99 98h58" fill="none" stroke="#fffefa" stroke-width="4" stroke-dasharray="4 9"/><circle cx="1028" cy="238" r="23" fill="#e1f3ec" stroke="#137866" stroke-width="3"/><rect x="1005" y="313" width="46" height="46" rx="6" fill="#eee6fb" stroke="#7953b4" stroke-width="3"/><path d="m1028 408 25 45h-50Z" fill="#f9e9d8" stroke="#995726" stroke-width="3"/><circle cx="871" cy="336" r="15" fill="#7953b4"/><path d="m864 335 13-8m0 0-2 9m2-9-9-1" fill="none" stroke="#fffefa" stroke-width="2.5"/><rect x="757" y="319" width="49" height="33" rx="10" fill="#137866"/><rect x="785" y="326" width="11" height="9" rx="2" fill="#e1f3ec"/></g>`,
    colorfle: () => mode === "grid"
      ? `<g transform="rotate(-7 878 338)" data-shade-grid="example">${Array.from({ length: 9 }, (_, i) =>
          `<rect x="${758 + (i % 3) * 83}" y="${218 + Math.floor(i / 3) * 83}" width="74" height="74" rx="16" fill="${i === 5 ? "#c4b1f5" : "#9575dd"}"/>`
        ).join("")}</g>`
      : [
        [-1, -1, "#72cbb4"],
        [1, -1, "#9bd6c4"],
        [-2, 0, "#bce6d7"],
        [0, 0, "#137866"],
        [2, 0, "#5dbca3"],
        [-1, 1, "#a2c7b6"],
        [1, 1, "#d0eadf"],
      ]
        .map(([x, y, color]) =>
          hex(879 + Number(x) * 32, 337 + Number(y) * 56, String(color)),
        )
        .join(""),
    geo: () =>
      `<circle cx="871" cy="340" r="111" fill="#e1f3ec" stroke="#137866" stroke-width="3"/><ellipse cx="871" cy="340" rx="46" ry="111" fill="none" stroke="#70b8a4" stroke-width="2"/><path d="M760 340h222m-203-62h184m-184 124h184M871 229v222" stroke="#70b8a4" stroke-width="2"/><path d="M970 229c-27 0-44 20-44 43 0 35 44 74 44 74s44-39 44-74c0-23-17-43-44-43Z" fill="#7953b4" stroke="#fffefa" stroke-width="5"/><circle cx="970" cy="271" r="13" fill="#eee6fb"/>`,
    pressure: () =>
      `<circle cx="879" cy="337" r="120" fill="#fffefa" stroke="#e8e9e2" stroke-width="2"/><path d="M784 381a103 103 0 1 1 190 0" fill="none" stroke="#e1f3ec" stroke-width="15"/><path d="M932 249a103 103 0 0 1 49 71" fill="none" stroke="#bea5f7" stroke-width="15"/>${Array.from(
        { length: 7 },
        (_, i) => {
          const a = ((i * 40 - 210) * Math.PI) / 180;
          return `<path d="M${879 + 82 * Math.cos(a)} ${337 + 82 * Math.sin(a)}l${-9 * Math.cos(a)} ${-9 * Math.sin(a)}" stroke="#a8b4b2" stroke-width="2"/>`;
        },
      ).join(
        "",
      )}<path d="M879 337l56-71" stroke="#137866" stroke-width="7" stroke-linecap="round"/><circle cx="879" cy="337" r="10" fill="#137866"/><rect x="850" y="390" width="58" height="25" rx="12" fill="#eee6fb"/>`,
    naglaz: () =>
      `<g stroke="#137866" stroke-linecap="round" stroke-linejoin="round"><path d="M812 219v-20m0 20-7 52-13 49-21 67-29 62h37c3-26 14-46 33-46s30 20 33 46h37l-29-62-21-67-13-49-7-52Z" fill="#e1f3ec" stroke-width="3"/><path d="M798 286h28m-37 37h46m-67 66h88m-57-103 36 37-51 55 14 11m27-103-36 37 51 55-14 11M764 407h96" fill="none" stroke-width="2.5"/></g><path d="M920 350h42m-11-11 11 11-11 11" fill="none" stroke="#7953b4" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><rect x="1002" y="235" width="21" height="195" rx="9" fill="#bea5f7"/><path d="m1002 421 10.5 27 10.5-27" fill="#7953b4"/><rect x="1002" y="235" width="21" height="18" rx="8" fill="#7953b4"/>`,
  };
  return `<g data-game-art="${game}" font-family="Noto Sans">${art[game]()}</g>`;
}

/** The same supplied brand geometry as SiteHeader.PlayneMark, with flat fills. */
export const previewBrand = `<g transform="translate(84 32) scale(.036)"><path fill="#bea5f7" fill-rule="evenodd" d="M334 97H545C850 97 1078 295 1078 578S850 1059 490 1059V558C490 349 435 160 334 97ZM551 365C524 348 496 368 496 400V777C496 809 524 826 551 809L849 623C877 605 877 567 849 548Z"/><path fill="#61d7c1" d="M232 97H334C435 160 490 349 490 558V1075C490 1176 411 1254 314 1254S137 1176 137 1075V194C137 138 174 97 232 97Z"/><rect x="881" y="1018" width="236" height="236" rx="82" fill="#efb17b"/></g>`;
