import { continueRace } from "../ops/share-gateway/race-policy.mjs";
import { vehicles } from "../rally/src/vehicles.js";
import { challengePublicOrigin } from "./challenge-links";
import { previewBrand } from "./challenge-art";
import { xml, renderPreview } from "./challenge-preview";
import { raceArt, numberFont } from "./race-art";

export { racePagePolicy } from "../ops/share-gateway/race-policy.mjs";

export type RaceCard = {
  code: string;
  ms: number;
  city: boolean;
  battle?: boolean;
  vehicle: number;
  nickname: string;
  gp?: {
    mode: "formula" | "asphalt";
    track: string;
    course: string;
    car: string;
    distance: string;
  };
};

const edition = "grid-1";
const icon = encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="84 32 46 48">${previewBrand}</svg>`,
);

export function raceLink(origin: string, code: string) {
  const local = new URL("/api/race/links/" + code, origin).href;
  const host = challengePublicOrigin(origin);
  const url = host === new URL(origin).origin ? local : `${host}/r/${code}`;
  // В самой игре изображение загружается с её домена.
  return { url, imageUrl: `${local}/image.png?v=${edition}` };
}

function details(card: RaceCard) {
  const { ms } = card;
  const time =
    [Math.floor(ms / 60000), Math.floor(ms / 1000) % 60]
      .map((n) => String(n).padStart(2, "0"))
      .join(":") +
    "." +
    String(ms % 1000).padStart(3, "0");
  const course = card.gp?.course ?? (card.battle ? "Бой · " : "") + (card.city ? "Порт Аврора" : "Северный перевал");
  const car = card.gp && card.vehicle>=11 ? {name:card.gp.car,key:"gp"+(card.vehicle-11)} : vehicles[card.vehicle];
  return { time, course, car };
}

export function renderRacePng(card: RaceCard) {
  const { ms, nickname, vehicle, city } = card;
  const key = JSON.stringify(["race", edition, ms, nickname, vehicle, city, card.gp, !!card.battle]);
  return renderPreview(key, () => raceArt(card, details(card)), numberFont());
}

export function racePage(origin: string, token: string, card: RaceCard) {
  const { time, course, car } = details(card);
  const { url } = raceLink(origin, card.code);
  const image = `${url}/image.png?v=${edition}`;
  const play = new URL("/race/", origin);
  if (card.gp && !card.battle) {
    play.searchParams.set("mode",card.gp.mode);
    play.searchParams.set("circuit",card.gp.track);
    play.searchParams.set("car",String(card.vehicle));
    play.searchParams.set("duel",token);
  } else {
    if (!card.city) play.searchParams.set("mode", "snow");
    if (card.battle) play.searchParams.set("battle", "1");
    if (card.gp) play.searchParams.set("circuit", card.gp.track);
    play.searchParams.set("challenge", token);
  }
  const title = xml(`${card.nickname} · ${time} — Побьёшь моё время?`);
  const description = xml(
    `${course}${card.gp ? " · " + card.gp.distance : ""} · ${car.name}. Выходи на старт против призрака в гонках Playne.`,
  );
  const alt = xml(`${course}. ${card.nickname} на ${car.name} — ${time}.`);
  return `<!doctype html><html lang="ru"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · Playne</title><link rel="icon" href="data:image/svg+xml,${icon}"><link rel="canonical" href="${xml(url)}">
<meta name="robots" content="noindex,nofollow,noarchive"><meta name="description" content="${description}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Playne"><meta property="og:locale" content="ru_RU">
<meta property="og:title" content="${title}"><meta property="og:description" content="${description}"><meta property="og:url" content="${xml(url)}">
<meta property="og:image" content="${xml(image)}"><meta property="og:image:type" content="image/png"><meta property="og:image:alt" content="${alt}">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${title}"><meta name="twitter:description" content="${description}">
<meta name="twitter:image" content="${xml(image)}"><meta name="twitter:image:alt" content="${alt}">
<style>body{background:#121322;color:#fff;font:700 18px system-ui;margin:0;text-align:center}main{max-width:680px;margin:6vh auto;padding:16px}img{width:100%;height:auto;border-radius:20px}a{display:block;color:#16152a;background:#bfa5fa;border-radius:16px;padding:18px;margin:20px 0;text-decoration:none}small a{display:inline;color:#b9b3cf;background:none;font-weight:400}</style>
</head><body><main>
<noscript><img width="1200" height="630" src="${xml(image)}" alt="${alt}"></noscript>
<a id="play" href="${xml(play.href)}">Принять вызов →</a>
<script>${continueRace}</script><small><a href="${xml(new URL("/race/LICENSES.txt", origin).href)}">Авторы моделей</a></small>
</main></body></html>`;
}
