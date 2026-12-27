import { byCircuit } from "../rally/src/battle-routes.js";
import { evaluateMalokto } from "./malokto-bank";
import { evaluatePerception, perceptionMinimumMs, type PerceptionTask } from "../src/perception";
import {
  makePressDeck,
  replayPressRun,
  appendPressBatch,
  replayEndlessPressRun,
  PRESSURE_RULES_VERSION,
} from "../src/pressure";
import { FLOW_VERSION } from "../src/flow";
import { chooseRounds, legacyPairIds, objects, pairs } from "../src/data";
import { score } from "../src/game";
import { makeShadeGrid, checkShadeGrid } from "./shade-grid";
import { evaluateCircle } from "../src/circle";
import { geoDailyScore } from "../src/geoDaily";
import {
  isBrainGame,
  createBrain,
  publicBrain,
  publicComparison,
  brainAnswer,
} from "./brain";
import type { BrainChallenge } from "../src/brain";
import { LINE_STAGE_POOLS } from "../src/linePuzzles";
import {
  getDailyLinePuzzles,
  getLinePuzzles,
  lineMoscowDate,
  validateLineAnswer,
  scoreLinePuzzle,
} from "../src/line";
import {
  randomTargets,
  shadeScore,
  validHSV,
  SHADE_SCORE_VERSION,
} from "../src/colorfle";
import {
  chooseGeoRounds,
  distanceKm,
  geoScore,
  geoFrom5000,
  geoWholeRound,
  validPoint,
  validGeoMode,
  geoIsTimed,
  geoIsLandmarks,
  type GeoMode,
} from "../src/geo";
export const GAME_NAMES = {
  naglaz: "На глаз",
  circle: "Круг",
  colorfle: "Оттенок",
  geo: "Где я?",
  pressure: "Жми",
  line: "Одной линией",
  flash: "Вспышка",
  rotate: "Поворот",
  slide: "Передвинь",
  dispatch: "Диспетчер",
  flow: "Рой",
  perception: "Приметь",
  malokto: "Мало кто",
} as const;
export type GameId = keyof typeof GAME_NAMES;
export const isGame = (v: unknown): v is GameId =>
  typeof v === "string" && Object.hasOwn(GAME_NAMES, v);
export const SCORE_VERSION = 1;
export const scoreVersion = (game: GameId) =>
  game === "flow" ? FLOW_VERSION : game === "geo"
    ? 4
    : game === "colorfle"
      ? SHADE_SCORE_VERSION
      : SCORE_VERSION;
export function linePracticePuzzles(
  seed: string | number,
  day = lineMoscowDate(),
) {
  const excluded = new Set(getDailyLinePuzzles(day).map((puzzle) => puzzle.id));
  const puzzles = getLinePuzzles(seed);
  for (let attempt = 0; attempt < 50; attempt++) {
    if (puzzles.every((puzzle) => !excluded.has(puzzle.id))) return puzzles;
    const replacements = getLinePuzzles(`${seed}:practice:${attempt}`);
    puzzles.forEach((puzzle, index) => {
      if (excluded.has(puzzle.id)) puzzles[index] = replacements[index];
    });
  }
  // A deterministic fallback also covers unlucky seeds without leaking a daily board.
  return puzzles.map((puzzle, index) =>
    excluded.has(puzzle.id)
      ? LINE_STAGE_POOLS[index].find(
          (candidate) => !excluded.has(candidate.id),
        )!
      : puzzle,
  );
}
// Convert old rounds into tenths before summing, so displayed rounds match the total.
export const GEO_V3_UNITS_SQL = `CASE WHEN game='geo' AND version=2 THEN (SELECT coalesce(sum(CASE WHEN (a->>'score')::numeric >= 5000 THEN 1000 ELSE LEAST(999,round((a->>'score')::numeric/5)) END),0)::integer FROM jsonb_array_elements(answers) AS a) ELSE score_units END`;
export const GEO_V4_UNITS_SQL = `CASE WHEN game='geo' AND version IN(2,3) THEN (SELECT coalesce(sum(CASE WHEN (a->>'score')::numeric >= CASE WHEN version=2 THEN 5000 ELSE 100 END THEN 1000 ELSE LEAST(99,round((a->>'score')::numeric/CASE WHEN version=2 THEN 50 ELSE 1 END))*10 END),0)::integer FROM jsonb_array_elements(answers) AS a) ELSE score_units END`;
export function geoProjection(run: any, viewerVersion: number) {
  if (
    run.game !== "geo" ||
    !(
      (viewerVersion === 3 && run.version === 2) ||
      (viewerVersion === 4 && [2, 3].includes(run.version))
    )
  )
    return run;
  const answers = run.answers.map((a: any) => ({
    ...a,
    score:
      viewerVersion === 4
        ? geoWholeRound(a.score, run.version)
        : geoFrom5000(a.score),
  }));
  return {
    ...run,
    version: viewerVersion,
    answers,
    score_units: run.score_units === null ? null : scoreUnits(answers),
  };
}
export function makeChallenge(
  game: GameId,
  recent: string[] = [],
  mode: GeoMode | "practice" | "grid" = "classic",
  supportedPairIds: readonly string[] = legacyPairIds,
  pressureRulesVersion = 1,
  lineDay?: string,
  difficulty = 1,
  brainPack?: BrainChallenge,
): any {
  if (game === "perception") throw Error("Открой пять заданий дня");
  if (game === "flow") throw Error("Используй отдельный маршрут игры «Рой»");
  if (isBrainGame(game))
    return createBrain(
      game,
      mode,
      lineDay ?? lineMoscowDate(),
      difficulty,
      brainPack,
    );
  if (game === "line") {
    const day = lineDay ?? lineMoscowDate();
    return {
      puzzles:
        mode === "practice"
          ? linePracticePuzzles(Math.floor(Math.random() * 4294967296), day)
          : getDailyLinePuzzles(day),
      day,
      mode,
      rounds: {},
    };
  }
  if (game === "pressure") {
    if (pressureRulesVersion === PRESSURE_RULES_VERSION) {
      const seed = Math.floor(Math.random() * 4294967296);
      const avoid = recent.slice(0, 90);
      return {
        seed,
        recent: avoid,
        rulesVersion: PRESSURE_RULES_VERSION,
        levels: appendPressBatch(seed, [], avoid),
      };
    }
    // Already open older clients may finish their original thirty-level run.
    return { levels: makePressDeck(Math.random, recent) };
  }
  if (game === "naglaz")
    return { pairIds: chooseRounds(recent, supportedPairIds).map((p) => p.id) };
  if (game === "colorfle" && mode === "grid")
    return { boards: makeShadeGrid(), mode, timers: {} };
  if (game === "colorfle")
    return { targets: randomTargets(Math.random, recent), mode, timers: {} };
  if (game === "geo")
    return {
      places: chooseGeoRounds(recent, Math.random, mode as GeoMode),
      panoramas: {},
      mode,
    };
  return {};
}
export function publicChallenge(game: GameId, challenge: any) {
  if (game === "colorfle" && challenge.mode === "grid")
    return { ...publicComparison(challenge), mode: "grid", count: 5 };
  if (game === "malokto") return { day: challenge.day, count: 5, mode: "daily" };
  if (game === "perception") return { day: challenge.day, count: 5, mode: "daily", rounds: challenge.rounds ?? {} };
  if (isBrainGame(game)) return publicBrain(challenge);
  if (game === "line")
    return {
      ...publicComparison(challenge),
      puzzles: challenge.puzzles,
      day: challenge.day,
      mode: challenge.mode,
      rounds: Object.fromEntries(
        Object.entries(challenge.rounds ?? {}).map(([index, value]) => {
          const round = value as { startedAt: number; hints: number };
          return [index, { startedAt: round.startedAt, hints: round.hints }];
        }),
      ),
    };
  if (game === "geo")
    return {
      ...publicComparison(challenge),
      places: challenge.places,
      mode: validGeoMode(challenge.mode) ? challenge.mode : "classic",
      ...(challenge.mode === "daily"
        ? { day: challenge.day, speedScoring: !!challenge.speedScoring }
        : {}),
      panoramaIds: {
        ...challenge.cameraIds,
        ...Object.fromEntries(
          Object.entries(challenge.panoramas ?? {}).map(([index, value]) => [
            index,
            (value as { pano: string }).pano,
          ]),
        ),
      },
    };
  return challenge;
}
export function validateAnswer(
  game: GameId,
  challenge: any,
  index: number,
  input: any,
  now = Date.now(),
  version = 4,
) {
  if (game === "flow") throw Error("Используй отдельный маршрут игры «Рой»");
  if (game === "malokto") return evaluateMalokto(challenge.tasks?.[index], challenge.rounds?.[index], input?.text, now);
  if (game === "perception") {
    const task: PerceptionTask | undefined = challenge.tasks?.[index];
    const startedAt = challenge.rounds?.[index]?.startedAt;
    if (!task || !Number.isFinite(startedAt) || now < startedAt) throw new Error("Сначала начни задание");
    const elapsedMs = Math.max(0, now - startedAt);
    // Fast taps are an inaccurate answer, not an invalid request. Only wait for
    // the four reference cues; the evaluator grades how the next eight differ.
    const minimumMs = task.kind === "tempo" ? 800 + 3 * 60000 / task.bpm : perceptionMinimumMs(task);
    if (input?.skipped !== true && elapsedMs < minimumMs) throw new Error("Дождись окончания показа");
    if (task.kind === "tempo" && [input?.taps, input?.calibration].some(
      (taps) => Array.isArray(taps) && taps.some((tap: number) => tap > elapsedMs + 250),
    ))
      throw new Error("Некорректное время нажатий");
    const result = evaluatePerception(task, input);
    return { ...result, elapsedMs: Math.max(0, now - startedAt), kind: task.kind };
  }
  if (isBrainGame(game)) return brainAnswer(challenge, index, input, now);
  if (game === "line") {
    const puzzle = challenge.puzzles?.[index];
    const round = challenge.rounds?.[index];
    if (!puzzle || !validateLineAnswer(puzzle, input?.path))
      throw new Error("Пройди все клетки по порядку, не пересекая стены");
    if (!round || !Number.isFinite(round.startedAt) || now < round.startedAt)
      throw new Error("Сначала начни раунд");
    const elapsedMs = now - round.startedAt;
    const hints = round.hints;
    if (!Number.isInteger(hints) || hints < 0)
      throw new Error("Не удалось проверить подсказки");
    return {
      path: [...input.path],
      elapsedMs,
      hints,
      score: scoreLinePuzzle(elapsedMs, hints, puzzle),
    };
  }
  if (game === "pressure") {
    if (index !== 0) throw new Error("Некорректная попытка");
    if (challenge.rulesVersion === PRESSURE_RULES_VERSION)
      return replayEndlessPressRun(
        challenge.seed,
        challenge.recent,
        input?.rounds,
      );
    return replayPressRun(challenge.levels, input?.rounds);
  }
  if (game === "naglaz") {
    const pair = pairs.find((p) => p.id === challenge.pairIds[index]);
    if (
      !pair ||
      !Number.isFinite(input?.guess) ||
      input.guess <= 0 ||
      input.guess > 1e7
    )
      throw new Error("Некорректный размер");
    const ratio = input.guess / objects[pair.reference].size;
    if (ratio < 0.14999 || ratio > 1.65001)
      throw new Error("Размер вне диапазона");
    return {
      guess: input.guess,
      pairId: pair.id,
      score: score(input.guess, objects[pair.target].size),
    };
  }
  if (game === "colorfle" && challenge.mode === "grid")
    return checkShadeGrid(challenge.boards[index], index, challenge.timers?.[index]?.deadline, input, now);
  if (game === "colorfle") {
    if (!challenge.targets[index]) throw new Error("Некорректный цвет");
    const timed = challenge.mode === "timed";
    const timer = challenge.timers?.[index];
    if (timed && !Number.isFinite(timer?.deadline))
      throw new Error("Таймер ещё не запущен");
    const timedOut = timed && now >= timer.deadline;
    if (input?.expired && !timedOut) throw new Error("Время ещё не истекло");
    const choice = timedOut ? (timer.choice ?? null) : input?.choice;
    if (choice === null && timedOut)
      return { choice: null, score: 0, timedOut: true };
    if (!validHSV(choice)) throw new Error("Некорректный цвет");
    return {
      choice,
      score: shadeScore(choice, challenge.targets[index]),
      ...(timed ? { timedOut } : {}),
    };
  }
  if (game === "circle") {
    const pts = input?.points;
    if (
      !Array.isArray(pts) ||
      pts.length < 3 ||
      pts.length > 12000 ||
      pts.some(
        (p) =>
          !p ||
          !Number.isFinite(p.x) ||
          !Number.isFinite(p.y) ||
          p.x < 2 ||
          p.x > 598 ||
          p.y < 2 ||
          p.y > 598,
      )
    )
      throw new Error("Некорректная линия");
    const result = evaluateCircle(pts);
    if (!result.valid) throw new Error(result.message);
    return { score: result.score };
  }
  const panorama = challenge.panoramas?.[index];
  if (!panorama?.actual) throw new Error("Панорама не проверена");
  const actual = geoIsLandmarks(challenge.mode)
    ? { lat: challenge.places[index].lat, lng: challenge.places[index].lng }
    : panorama.actual;
  const timed = geoIsTimed(challenge.mode);
  if (timed && !Number.isFinite(panorama.deadline))
    throw new Error("Таймер ещё не запущен");
  const timedOut = timed && now >= panorama.deadline;
  if (input?.expired && !timedOut) throw new Error("Время ещё не истекло");
  const guess = timedOut ? (panorama.pin ?? null) : input?.guess;
  if (guess === null && timedOut)
    return {
      guess: null,
      actual,
      distance: null,
      score: 0,
      timedOut: true,
      location: challenge.places[index],
    };
  if (!guess || !validPoint(guess)) throw new Error("Некорректная точка");
  const distance = distanceKm(guess, actual);
  const points =
    version === 1
      ? distance <= 0.25
        ? 100
        : Math.min(99, Math.round(100 * Math.exp(-distance / 2000)))
      : version === 2
        ? distance <= 0.25
          ? 5000
          : Math.min(4999, Math.round(5000 * Math.exp(-distance / 2000)))
        : version === 3
          ? distance <= 0.25
            ? 100
            : geoFrom5000(
                Math.min(4999, Math.round(5000 * Math.exp(-distance / 2000))),
              )
          : geoScore(distance);
  const speedScoring = challenge.mode === "daily" && challenge.speedScoring;
  if (speedScoring && !Number.isFinite(panorama.startedAt))
    throw new Error("Время раунда ещё не отсчитывается");
  const elapsedMs = speedScoring ? Math.max(0, now - panorama.startedAt) : null;
  return {
    guess: { lat: guess.lat, lng: guess.lng },
    actual,
    distance,
    score: elapsedMs === null ? points : geoDailyScore(points, elapsedMs),
    ...(elapsedMs === null ? {} : { elapsedMs }),
    timedOut,
    location: challenge.places[index],
  };
}
export function scoreUnits(answers: any[]) {
  return Math.round(answers.reduce((s, a) => s + a.score, 0) * 10);
}
export function validNickname(value: unknown) {
  if (typeof value !== "string") throw new Error("Укажи ник");
  const nick = value.normalize("NFC").trim().replace(/\s+/gu, " ");
  if (
    [...nick].length < 2 ||
    [...nick].length > 40 ||
    /[<>\p{Cc}\p{Cf}]/u.test(nick) ||
    /https?:\/\/|www\./i.test(nick)
  )
    throw new Error("Ник: от 2 до 40 символов, без ссылок и служебных знаков");
  return nick;
}
export function initialNickname(profile: any) {
  const full =
    [profile.last_name, profile.first_name]
      .filter((x) => typeof x === "string" && x.trim())
      .join(" ") ||
    profile.real_name ||
    profile.display_name ||
    "Игрок";
  try {
    return validNickname([...String(full)].slice(0, 40).join(""));
  } catch {
    return "Игрок";
  }
}
export function safeReturn(value: unknown) {
  if (value === "/") return "/";
  if (value === "/race" || value === "/race/") return "/race/";
  if (
    typeof value === "string" &&
    /^\/race\/\?mode=(?:formula|asphalt)&circuit=(?:port|monza|spa|silverstone|spielberg|suzuka|interlagos|austin|melbourne|shanghai|miami|montreal|monaco|barcelona|hungaroring|zandvoort|madrid|baku|sepang|singapore|mexico|vegas|lusail|yasmarina)&car=(?:[1-9]|1\d|2[01])(?:&(?:gpclaim|duel|ghost)=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$/.test(value)
  ) return value;
  if (typeof value === "string" && /^\/race\/\?(?:mode=snow&)?battle=1(?:&view=history)?$/.test(value)) return value;
  if (typeof value === "string" && value.startsWith("/race/?battle=1&circuit=")) {
    const target = /^\/race\/\?battle=1&circuit=([a-z]+)(?:&(?:view=history|(?:claim|ghost|challenge)=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}))?$/.exec(value);
    if (target && byCircuit(target[1])) return value;
  }
  if (value === "/race/?view=history" || value === "/race/?mode=snow" ||
    value === "/race/?mode=snow&view=history") return value;
  if (
    typeof value === "string" &&
    /^\/race\/\?(?:mode=snow&)?(?:battle=1&)?(?:claim|ghost|challenge)=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
  ) return value;
  if (
    typeof value !== "string" ||
    !/^\/(?:account|naglaz|circle|colorfle|geo|pressure|swarm|perception|malokto|line|one-line|brain\/(?:flash|rotate|slide|dispatch)|leaderboard)\/(?:\?[^#]*)?$/.test(
      value,
    )
  )
    return "/account/";
  const url = new URL(value, "https://playne.invalid");
  const keys = new Set<string>();
  for (const [key, item] of url.searchParams) {
    if (keys.has(key)) return "/account/";
    keys.add(key);
    if (key === "claim" || key === "saved" || key === "retry") {
      if (
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          item,
        )
      )
        return "/account/";
    } else if (key === "challenge") {
      if (
        !/^\/(?:naglaz|circle|colorfle|geo|pressure|swarm|perception|malokto|line|one-line|brain\/(?:flash|rotate|slide|dispatch))\/$/.test(
          url.pathname,
        ) ||
        !/^[A-Za-z0-9_-]{43}$/.test(item)
      )
        return "/account/";
    } else if (key === "mode") {
      if (
        ["/perception/", "/malokto/"].includes(url.pathname)
          ? item !== "daily"
          : url.pathname === "/swarm/"
          ? !["daily", "level"].includes(item)
          : url.pathname === "/geo/"
          ? !validGeoMode(item)
          : ["/line/", "/one-line/"].includes(url.pathname) ||
              /^\/brain\/(flash|rotate|slide|dispatch)\/$/.test(url.pathname)
            ? !["classic", "practice"].includes(item)
            : url.pathname !== "/colorfle/" ||
              !["classic", "timed", "grid"].includes(item)
      )
        return "/account/";
    } else return "/account/";
  }
  if (keys.has("retry") && !keys.has("challenge")) return "/account/";
  return value;
}
