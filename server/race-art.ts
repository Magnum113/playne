import { readFileSync } from "node:fs";
import type { Vehicle } from "../rally/src/vehicles.js";
import { previewBrand } from "./challenge-art";
import { xml } from "./challenge-preview";
import type { RaceCard } from "./race-preview";

// В однофайловой сборке API ресурсы встроены, в шлюзе доступны рядом с Noto Sans.
// Внешние URL и имена файлов из запроса здесь не используются.
declare const __PLAYNE_RACE_ASSETS__: Record<string, string> | undefined;
const bundled =
  typeof __PLAYNE_RACE_ASSETS__ === "undefined" ? null : __PLAYNE_RACE_ASSETS__;
const asset = (file: string) =>
  bundled
    ? bundled[file]
    : readFileSync(`${process.cwd()}/server/assets/race/${file}`).toString(
        "base64",
      );
let digits: Buffer | undefined;
export const numberFont = () =>
  (digits ??= Buffer.from(asset("Unbounded.ttf"), "base64"));

const harbour = `
  <path fill="url(#sunset)" d="M465 0h735v342H465z"/>
  <circle cx="931" cy="210" r="141" fill="#ffdda5"/>
  <path fill="#ffefe2" opacity=".8" d="m640 144 290-27-184 26zm294-58 266-31v7zm-143 77 409-40v7zm-15-99 139-22-81 17z"/>
  <path fill="#b7719a" d="M604 289v-44h44v-49h53v15h36v46h44v-76h30v60h21v-24h52v29h45v-52h35v38h13v-24h43v-27h39v49h21v-55h53v51h18v-70h50v170H604Z"/>
  <g fill="#4a3b6b">
    <path d="M611 272v-88l55-11v20h38V84l44-9v17l15-3v151h18v-17h44v54h171v-72l39-6v8l21-4v-77l44-8v13h19v61h33V77l48-7v257H611Z"/>
    <path fill="#f4a785" d="M709 90h7v69h-7zm12-2h3v71h-3zm29 10h3v70h-3zm313 37 29-6v4l-29 6zm0 10 29-6v4l-29 6zm0 10 29-6v4l-29 6zm96-67 41-6v3l-41 6zm0 11 41-6v3l-41 6z"/>
  </g>
  <g transform="translate(804 106)" fill="#342e54">
    <path d="M0 41h173v8H0zM40 43 73 0h4l22 41h-5L75 5 46 43Zm39-32 84 30h-8L80 15ZM50 46h13l-21 108h-9zm32 0h-9l41 108h9zM48 54h46v16H48z"/>
    <path d="M146 46v42h-2V46zm10 0v42h-2V46zM131 86h39v14h-39z"/>
  </g>
  <g fill="#27243c">
    <path id="palm" d="M1118 219q9-89 3-139-31 6-43 44-1-40 29-50-27-2-58 20 24-37 60-29-24-20-56-14 40-22 67 5 8-29 43-42-23 23-26 44 31-23 64 1-27-7-55 10 33-1 48 36-34-23-54-24 21 21 13 54-7-32-24-45 11 63 3 129Z"/>
    <use xlink:href="#palm" transform="translate(73 91) scale(.55)"/>
    <path d="m552 275 648-40v89H552z"/>
  </g>`;

const mountains = `
  <path fill="url(#winter)" d="M465 0h735v342H465z"/>
  <circle cx="885" cy="182" r="128" fill="#fffbed"/>
  <path fill="#95b3df" d="m532 239 174-130 21 17 70-61 24 41 16-6 71 83 152-139 21 12L1137 5l63 74v275H532Z"/>
  <path fill="#f5fdff" d="m642 204 155-139-21 42 13 1-59 70 17-44zm181-61-26-78 24 41 16-6 71 83-61-48 12 30zm111-3 126-96 21 12L1137 5l-32 77-13-5-61 71 22-65zm203-135 63 74v23l-42-35z"/>
  <path fill="#5675ae" d="m554 247 144-115 30 33 17-11 60 46 147-146 60 77 16-13 68 64 104-84v200H554Z"/>
  <path fill="#e1f4ff" d="m756 249 196-195-58 90 9 2-57 62 25-53zm196-195 60 77 16-13 68 64-61-33-2 14-50-51 8 38z"/>
  <g fill="#253265">
    <path id="pine" d="m0 0 15 34h-6l12 28h-9l16 30H4v15h-9V92h-24l16-30h-8l13-28h-7z"/>
    ${[1.2, 0.9, 1.9, 1.5, 1.3, 1, 0.91, 0.72, 0.95, 1.35, 1.4, 1.68, 2.1, 1.7, 2.5].map((s, i) => `<use xlink:href="#pine" transform="translate(${631 + i * 41} ${294 - 98 * s}) scale(${s})"/>`).join("")}
  </g>
  <path fill="#deedff" d="M503 305 1200 249v81H503Z"/>`;

const autodrome = `
  <path fill="url(#sunset)" d="M470 0h730v346H470z"/>
  <circle cx="978" cy="170" r="115" fill="#fff5bf"/>
  <path d="M620 255L756 199 824 212 900 184 947 191 1032 146 1172 57 1200 75V327H620Z" fill="#b56675"/>
  <path d="M575 279L1200 123V315H575Z" fill="#403254"/>
  <path d="M588 270L1200 91V108L588 280Z" fill="#282343"/>
  <path d="M625 281L1200 173M652 287L1200 211M698 286L1200 233" fill="none" stroke="#fd9c88" stroke-width="7"/>
  <path d="M650 271L650 252M780 257L780 221M911 242L911 183M1043 227L1043 143M1174 214L1174 105" stroke="#231f3c" stroke-width="7"/>
  <path d="M665 292L1200 213V282L670 318Z" fill="#282343"/>
  <g transform="translate(785 25) rotate(-5)">
    <path d="M0 191V7H184V191M0 83L185 53M0 52L183 84" fill="none" stroke="#322a4d" stroke-width="10"/>
    <rect x="-9" y="12" width="202" height="46" rx="8" fill="#151528"/>
    ${[0,1,2,3,4].map(i=>`<circle cx="${14+39*i}" cy="35" r="13" fill="#ff315e" stroke="#541c41" stroke-width="4"/>`).join("")}
  </g>`;

export function raceArt(
  card: RaceCard,
  details: { car: Pick<Vehicle,"key"|"name">; course: string; time: string },
) {
  const { city, nickname } = card;
  const { car, time, course } = details;
  const letters = Array.from(nickname);
  const name =
    letters.length > 19 ? letters.slice(0, 18).join("") + "…" : nickname;
  const nickSize = Math.min(
    37,
    Math.floor(385 / Math.max(1, Array.from(name).length)),
  );
  const accent = card.gp ? "#ff677a" : city ? "#ffac74" : "#8addee";
  return `<svg width="1200" height="630" viewBox="0 0 1200 630" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
  <defs>
    <linearGradient id="sunset" x2="0" y2="1"><stop stop-color="#8872bb"/><stop offset=".46" stop-color="#fa968c"/><stop offset="1" stop-color="#ffc783"/></linearGradient>
    <linearGradient id="winter" x2="0" y2="1"><stop stop-color="#6094dc"/><stop offset=".75" stop-color="#d0f9f8"/></linearGradient>
    <linearGradient id="tarmac" x2="0" y2="1"><stop stop-color="#65557d"/><stop offset=".8" stop-color="#22203e"/><stop offset="1" stop-color="#16162b"/></linearGradient>
    <linearGradient id="panel" x1="0" y1="1" x2=".95" y2="0"><stop stop-color="#111324"/><stop offset=".5" stop-color="#1b1933"/><stop offset="1" stop-color="#3b2b61"/></linearGradient>
    <radialGradient id="tyres"><stop stop-color="#090919"/><stop offset=".73" stop-color="#090919"/><stop offset="1" stop-color="#090919" stop-opacity="0"/></radialGradient>
    <pattern id="grid" width="38" height="38" patternUnits="userSpaceOnUse"><path fill="#fff" d="M0 0h19v19H0zM19 19h19v19H19z"/></pattern>
    <pattern id="dots" width="23" height="23" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="2" fill="#bea5f7"/></pattern>
  </defs>
  <rect width="1200" height="630" fill="#151528"/>
  ${card.gp ? autodrome : city ? harbour : mountains}
  <path d="M433 315 1200 251V630H433Z" fill="url(#tarmac)"/>
  <path d="m454 332 746-72v7zm0 68 746-103v4zm186 85 560-107v7zM440 577l760-145v4zm123 51 637-137v4Z" fill="#fff" opacity=".55"/>
  <path d="m407 489 793-153v37zm39 134 754-173v15z" fill="${accent}"/>
  <path d="M395 354 1200 277v4zm-33 233 838-181v5zM420 617l780-141v4Z" fill="#bea5f7"/>
  <path d="M0 0h721L425 630H0Z" fill="url(#panel)"/>
  <path d="M0 0h721L425 630H0Z" fill="url(#dots)" opacity=".115"/>
  <path d="M674 0h25L404 630h-25zm50 0h63L491 630h-63z" fill="#bea5f7" opacity=".15"/>
  <path d="M677 0h18L400 630h-18Z" fill="#bea5f7"/>
  <path d="M710 0h6L420 630h-6Z" fill="#61d7c1"/>
  <g transform="translate(556 0) skewX(-25)"><path fill="url(#grid)" d="M0 0h114v95H0z" opacity=".32"/></g>
  <g transform="translate(407 630) skewX(-25)"><path fill="url(#grid)" d="M0-76h300V0H0Z" opacity=".22"/></g>
  <ellipse cx="895" cy="419" rx="327" ry="67" fill="url(#tyres)" transform="rotate(-11 895 419)"/>
  <image x="565" y="${card.gp && card.vehicle>=11?197:168}" width="639" height="319.5" xlink:href="data:image/png;base64,${asset(car.key + ".png")}"/>
  <path d="M699 630l49-91h452v91Z" fill="#141527" opacity=".94"/>
  <g font-family="Noto Sans" font-weight="700" fill="#fffefa">
    <g transform="translate(-28 14)">${previewBrand}</g>
    <text x="114" y="85" font-size="44" letter-spacing="-2.2">playne<tspan fill="#61d7c1">.</tspan></text>
    <path d="M289 53h10l-17 32h-10z" fill="#bea5f7"/><path d="M304 53h10l-17 32h-10z" fill="#61d7c1"/><path d="M319 53h10l-17 32h-10z" fill="#f4b77e"/>
    <text x="341" y="84" font-size="${card.gp?.mode==='formula'?28:33}" letter-spacing="3">${card.gp?.mode==='formula'?'ФОРМУЛА 1':'ГОНКИ'}</text>
    ${card.gp?`<text x="64" y="147" font-size="22" fill="#fffefa" letter-spacing="2">${xml(card.gp.distance.toUpperCase())}</text>`:''}
    <text x="64" y="203" font-size="${card.battle ? Math.min(42, Math.floor(660 / course.length)) : city ? 43 : 36}" fill="${accent}" letter-spacing="1.1">${xml(course.toUpperCase())}</text>
    <path fill="#19182e" d="M398 234h206l-48 103H398Z"/>
    <g transform="translate(49 324) skewX(-10) scale(${time.length>9?".79":".896"} 1)" font-family="Unbounded" font-weight="900" font-size="90" letter-spacing="-4">
      <text x="0" y="7" fill="#151528" stroke="#151528" stroke-width="14">${time}</text>
      <text x="0" y="0" fill="#69eed3">${time}</text>
    </g>
    <g transform="translate(64 370)">
      <path d="M1 38V18a17 17 0 0 1 34 0v20l-8-6-9 6-9-6Z" fill="#ccbbff"/>
      <path d="M12 16v4m12-4v4" stroke="#17152d" stroke-linecap="round" stroke-width="5"/>
      <text x="53" y="32" font-size="${nickSize}" letter-spacing="-.5">${xml(name)}</text>
    </g>
    <g transform="translate(63 482)">
      <path fill="#c6a9ff" d="M12 0H456L419 83H0V12Q0 0 12 0Z"/>
      <text x="23" y="53" font-size="32" letter-spacing="-.95" fill="#19132c">Побьёшь моё время?</text>
      <path d="m383 23 14 18-14 18m19-36 14 18-14 18" stroke="#19132c" stroke-width="7" fill="none"/>
    </g>
    <text x="1151" y="593" text-anchor="end" font-size="${car.name.length>=21?26:32}" letter-spacing="-.5">${xml(car.name)}</text>
  </g></svg>`;
}
