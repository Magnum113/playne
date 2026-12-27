import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import type { Pool } from "pg";
import { setImmediate as giveTime } from "node:timers/promises";
import { randomBytes } from "node:crypto";
import { inflate } from "node:zlib";
import { promisify } from "node:util";
import { entrySeen, entryFinish } from "./retention";
import { raceLink, type RaceCard } from "./race-preview";
import {
  GP_VERSION,
  BOARD_VERSION,
  MAX_BYTES,
  MAX_WIRE_BYTES,
  TIMEOUT,
  boardKey,
  inspectRecording,
  recordedCar,
  verifyRecording,
  type Run,
} from "../rally/src/gp/replay.js";
import {
  settings,
  circuits,
  HZ,
  labelCar,
  lapLabel,
  type Setup,
} from "../rally/src/gp/spec.js";

const decompress = promisify(inflate);
type Player = { id: string; nickname: string } | null;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const limit = (max: number) => ({
  config: { rateLimit: { max, timeWindow: "1 minute" } },
});
const valid = (raw: unknown): raw is Setup => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const cfg = settings(raw);
  if (cfg.track === "port" && cfg.vehicle < 11) return false;
  return (
    Object.keys(raw).length === Object.keys(cfg).length &&
    Object.entries(cfg).every(
      ([k, v]) => (raw as Record<string, unknown>)[k] === v,
    )
  );
};
const publicRun = (row: Run & { setup?: Setup }) => ({
  id: row.id,
  name: row.name,
  vehicle: row.vehicle,
  ms: row.ms,
  frames: Buffer.from(row.frames).toString("base64"),
  setup: row.setup,
});
const personal = `SELECT DISTINCT ON (owner_id) id,owner_id,elapsed_ms,vehicle,completed_at
  FROM playne_gp_runs
  WHERE board=$1 AND owner_id IS NOT NULL AND completed_at IS NOT NULL
  ORDER BY owner_id,elapsed_ms,completed_at,id`;

// Возвращаем ровно по одной записи на участника и на машину. Выбранный
// отдельно призрак в число машин на решётке не входит.
async function opponents(
  pool: Pool,
  cfg: Setup,
  player: Player,
  ghost: string | null,
) {
  const { rows } = await pool.query<Run>(
    `WITH best AS (${personal}), unique_cars AS (
       SELECT DISTINCT ON (vehicle) id,owner_id,vehicle,elapsed_ms,completed_at
       FROM best
       WHERE vehicle <> $2 AND owner_id IS DISTINCT FROM $3::uuid
         AND owner_id IS DISTINCT FROM (SELECT owner_id FROM playne_gp_runs WHERE id=$4 AND board=$1)
       ORDER BY vehicle,elapsed_ms DESC,completed_at DESC,id
     ), picks AS (
       SELECT * FROM unique_cars ORDER BY elapsed_ms DESC,completed_at DESC,id LIMIT $5
     )
     SELECT r.id,r.vehicle,r.elapsed_ms AS ms,u.nickname AS name,r.frames
     FROM picks p JOIN playne_gp_runs r ON r.id=p.id JOIN playne_users u ON u.id=p.owner_id
     ORDER BY p.elapsed_ms DESC,p.completed_at DESC,p.id`,
    [
      boardKey(cfg),
      cfg.vehicle,
      player?.id ?? null,
      ghost,
      cfg.mode === "formula" ? 10 : 3,
    ],
  );
  return rows;
}

export async function publicGrandPrix(pool: Pool, code: string) {
  const { rows } = await pool.query(
    `SELECT r.challenge_id AS token,coalesce(u.nickname,'Гость') AS nickname,
            r.elapsed_ms AS ms,r.setup,r.vehicle
     FROM playne_gp_runs r LEFT JOIN playne_users u ON u.id=r.owner_id
     WHERE r.challenge_code=$1 AND r.challenge_id IS NOT NULL
       AND r.completed_at IS NOT NULL AND r.version BETWEEN 1 AND $2
       AND (r.owner_id IS NOT NULL OR r.started_at > now() - interval '24 hours')`,
    [code, GP_VERSION],
  );
  if (!rows[0] || !valid(rows[0].setup)) return;
  const { token, nickname, ms, vehicle, setup } = rows[0];
  const course = circuits.find((t) => t.key === setup.track)!.name;
  const card: RaceCard = {
    code,
    nickname,
    ms,
    vehicle,
    city: true,
    gp: {
      mode: setup.mode,
      track: setup.track,
      course,
      car: labelCar(vehicle),
      distance: lapLabel(setup.laps),
    },
  };
  return { token, card };
}

export function registerGrandPrix(
  app: FastifyInstance,
  pool: Pool,
  browser: (req: FastifyRequest, reply: FastifyReply) => string,
  user: (req: FastifyRequest) => Promise<Player>,
  failure: (message: string, status?: number) => never,
  origin: string,
  admin?: string,
) {
  const checking = new Set<string>();
  const missing = () => failure("Заезд не найден", 404);
  const old = () => failure("Трасса обновилась. Перезагрузите игру.", 409);

  app.get<{ Querystring: { key: string } }>(
    "/api/race/gp/leaders",
    limit(100),
    async (req, reply) => {
      const { key } = req.query;
      if (
        typeof key !== "string" ||
        key.length > 80 ||
        !key.startsWith(BOARD_VERSION + "-")
      )
        return old();
      const hash = browser(req, reply),
        player = await user(req);
      await entrySeen(
        pool,
        req.headers["x-playne-entry"],
        hash,
        player?.id,
        admin,
      );
      const { rows } = await pool.query(
        `WITH best AS (${personal}), ranked AS (
         SELECT id,owner_id,elapsed_ms AS ms,vehicle,
                row_number() OVER (ORDER BY elapsed_ms,completed_at,id)::int AS rank
         FROM best
       )
       SELECT r.id,r.ms,r.vehicle,r.rank,u.nickname AS name,r.owner_id=$2 AS mine
       FROM ranked r JOIN playne_users u ON u.id=r.owner_id
       WHERE rank<=50 OR r.owner_id=$2 ORDER BY rank`,
        [key, player?.id ?? null],
      );
      return {
        nickname: player?.nickname ?? null,
        best: rows.find((r) => r.mine)?.ms ?? null,
        rows,
      };
    },
  );

  app.post<{ Body: { version: number; setup: Setup; ghost?: string } }>(
    "/api/race/gp/start",
    { ...limit(30), bodyLimit: 1024 },
    async (req, reply) => {
      if (req.body?.version !== GP_VERSION) return old();
      const { setup, ghost } = req.body;
      if (
        !valid(setup) ||
        (ghost !== undefined &&
          (typeof ghost !== "string" || !uuid.test(ghost)))
      )
        return failure("Некорректные параметры гонки");
      const hash = browser(req, reply),
        player = await user(req);
      const rivals = await opponents(pool, setup, player, ghost ?? null);
      const { rows } = await pool.query(
        `INSERT INTO playne_gp_runs(version,board,setup,vehicle,owner_id,browser_hash,rival_ids)
         VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [
          GP_VERSION,
          boardKey(setup),
          setup,
          setup.vehicle,
          player?.id ?? null,
          hash,
          rivals.map((r) => r.id),
        ],
      );
      return { id: rows[0].id, rivals: rivals.map(publicRun) };
    },
  );

  app.post<{
    Params: { id: string };
    Body: { version: number; recording: string; encoding?: "deflate" };
  }>(
    "/api/race/gp/:id/finish",
    { ...limit(12), bodyLimit: Math.ceil(MAX_WIRE_BYTES / 3) * 4 + 256 },
    async (req, reply) => {
      const { id } = req.params;
      if (!uuid.test(id)) return missing();
      if (req.body?.version !== GP_VERSION) return old();
      const raw = req.body.recording;
      const data = typeof raw === "string" ? Buffer.from(raw, "base64") : null;
      const encoding = req.body.encoding;
      if (
        !data?.length ||
        data.length > MAX_WIRE_BYTES ||
        data.toString("base64") !== raw ||
        (encoding !== undefined && encoding !== "deflate")
      )
        return failure("Некорректная запись заезда");
      const bytes =
        encoding === "deflate"
          ? await decompress(data, { maxOutputLength: MAX_BYTES }).catch(
              () => null,
            )
          : data;
      const ticks = bytes ? inspectRecording(bytes) : 0;
      if (!bytes || !ticks) return failure("Некорректная запись заезда");
      const hash = browser(req, reply),
        player = await user(req);
      const owner = player?.id ?? null;
      const { rows } = await pool.query(
        `SELECT board,setup,elapsed_ms AS ms,place,peak_kmh AS peak,rival_ids,
                best_lap AS lap,stops,extract(epoch FROM now()-started_at)::float8 AS age
         FROM playne_gp_runs WHERE id=$1 AND version=$2 AND browser_hash=$3
           AND owner_id IS NOT DISTINCT FROM $4::uuid`,
        [id, GP_VERSION, hash, owner],
      );
      const row = rows[0];
      if (!row) return missing();
      const signedIn = !!player;
      if (!signedIn && row.age > 86400)
        return failure("Срок сохранения заезда истёк", 410);
      if (row.ms)
        return {
          signedIn,
          ms: row.ms,
          place: row.place,
          peak: row.peak,
          lap: row.lap,
          stops: row.stops,
        };
      if (row.age > 86400) return failure("Срок сохранения заезда истёк", 410);
      if (row.age + 2 < ticks / HZ || ticks < 30 * HZ)
        return failure("Заезд ещё не мог завершиться", 422);
      if (checking.size >= 3 || checking.has(id))
        return failure(
          "Идёт проверка заезда. Повторите попытку через несколько секунд.",
          429,
        );
      checking.add(id);
      try {
        const ids: string[] = row.rival_ids;
        const rivals = ids.length
          ? (
              await pool.query<Run>(
                `SELECT r.id,r.vehicle,r.elapsed_ms AS ms,u.nickname AS name,r.frames FROM playne_gp_runs r
           JOIN playne_users u ON u.id=r.owner_id WHERE r.id=ANY($1::uuid[]) AND r.board=$2
           AND r.completed_at IS NOT NULL ORDER BY array_position($1::uuid[],r.id)`,
                [ids, row.board],
              )
            ).rows
          : [];
        if (ids.length !== rivals.length)
          return failure("Повтор соперника больше не доступен", 409);
        const result = await verifyRecording(
          row.setup,
          bytes,
          rivals.map(recordedCar),
          () => giveTime(),
        );
        if (
          !result ||
          result.ms < 30000 ||
          result.ms > TIMEOUT * 1000 ||
          result.lap < 30000
        )
          return failure("Не удалось подтвердить финиш по записи заезда.", 422);
        const { ms, place, peak, lap, stops, frames } = result;
        const saved = await pool.query(
          `UPDATE playne_gp_runs SET completed_at=now(),elapsed_ms=$5,place=$6,peak_kmh=$7,
             best_lap=$8,stops=$9,frames=$10
           WHERE id=$1 AND version=$2 AND browser_hash=$3 AND owner_id IS NOT DISTINCT FROM $4::uuid
             AND completed_at IS NULL`,
          [
            id,
            GP_VERSION,
            hash,
            owner,
            ms,
            place,
            peak,
            lap,
            stops,
            Buffer.from(frames),
          ],
        );
        if (!saved.rowCount) return failure("Заезд уже проверен", 409);
        await entryFinish(pool, hash, "race").catch(() =>
          console.error("Race metrics unavailable"),
        );
        return { signedIn, ms, place, peak, lap, stops };
      } finally {
        checking.delete(id);
      }
    },
  );

  for (const duel of [false, true]) {
    const path = duel ? "duel" : "replay";
    app.get<{ Params: { id: string } }>(
      "/api/race/gp/" + path + "/:id",
      limit(60),
      async (req) => {
        if (!uuid.test(req.params.id)) return missing();
        const { rows } = await pool.query(
          `SELECT r.id,r.setup,r.vehicle,r.elapsed_ms AS ms,r.frames,coalesce(u.nickname,'Гость') AS name
         FROM playne_gp_runs r LEFT JOIN playne_users u ON u.id=r.owner_id
         WHERE r.version BETWEEN 1 AND $2 AND r.completed_at IS NOT NULL AND
          ${
            duel
              ? "r.challenge_id=$1 AND (r.owner_id IS NOT NULL OR r.started_at>now()-interval '24 hours')"
              : "r.id=$1 AND r.owner_id IS NOT NULL"
          }`,
          [req.params.id, GP_VERSION],
        );
        if (!rows[0]) return missing();
        return publicRun(rows[0]);
      },
    );
  }

  app.post<{ Params: { id: string } }>(
    "/api/race/gp/:id/challenge",
    limit(24),
    async (req, reply) => {
      if (!uuid.test(req.params.id)) return missing();
      const player = await user(req);
      const { rows } = await pool.query(
        `UPDATE playne_gp_runs SET challenge_id=coalesce(challenge_id,gen_random_uuid()),
              challenge_code=coalesce(challenge_code,$5)
       WHERE id=$1 AND version BETWEEN 1 AND $2 AND completed_at IS NOT NULL
         AND (owner_id=$3 OR (owner_id IS NULL AND browser_hash=$4
              AND started_at>now()-interval '24 hours'))
       RETURNING challenge_id AS token,challenge_code AS code,
         CASE WHEN owner_id IS NULL THEN started_at+interval '24 hours' END AS "expiresAt"`,
        [
          req.params.id,
          GP_VERSION,
          player?.id ?? null,
          browser(req, reply),
          randomBytes(9).toString("base64url"),
        ],
      );
      if (!rows[0]) return missing();
      const { code, ...rest } = rows[0];
      return { ...rest, ...raceLink(origin, code) };
    },
  );
}
