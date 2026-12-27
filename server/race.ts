import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import type { Pool, PoolClient } from "pg";
import { setImmediate as giveTime } from "node:timers/promises";
import { randomBytes } from "node:crypto";
import {
  racePage,
  raceLink,
  racePagePolicy,
  renderRacePng,
} from "./race-preview";
import { entrySeen, entryFinish } from "./retention";
import {
  VERSION,
  SNOW_CONTACT,
  CITY_CONTACT,
  versions,
  editions,
  validSetup,
  HZ,
  MAX_TICKS,
  validRecording,
  verifyRun,
} from "../rally/src/replay.js";

const PAGE_SIZE = 10;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const limit = (max: number) => ({
  config: { rateLimit: { max, timeWindow: "1 minute" } },
});
const bestOrder = "elapsed_ms, completed_at, id";

// Результат перехода по ссылке «Войти и сохранить» относится только
// к завершённому гостевому заезду этого браузера в пределах суток.
export async function claimRace(
  client: PoolClient,
  userId: string,
  browserHash: string,
  path: string,
) {
  const match = /^\/race\/\?(mode=snow&)?claim=([\da-f-]+)$/i.exec(path);
  if (!match || !uuid.test(match[2])) return;
  // Для старых ссылок без mode допустим также зимний заезд.
  const allowed = match[1] ? editions(SNOW_CONTACT) : versions;
  await client.query(
    `UPDATE playne_race_runs SET owner_id=$1
      WHERE id=$2 AND version=ANY($3::int[]) AND browser_hash=$4 AND owner_id IS NULL
        AND completed_at IS NOT NULL AND started_at > now() - interval '24 hours'`,
    [userId, match[2], allowed, browserHash],
  );
}

export async function accountRaceBest(pool: Pool, owner: string) {
  const { rows } = await pool.query(
    `SELECT
       (SELECT elapsed_ms FROM playne_race_runs
        WHERE owner_id=$1 AND version=ANY($2::int[]) AND completed_at IS NOT NULL
        ORDER BY version DESC,elapsed_ms LIMIT 1) AS "raceBestMs",
       (SELECT elapsed_ms FROM playne_race_runs
        WHERE owner_id=$1 AND version=ANY($3::int[]) AND completed_at IS NOT NULL
        ORDER BY version DESC,elapsed_ms LIMIT 1) AS "cityBestMs"`,
    [owner, editions(SNOW_CONTACT), editions(CITY_CONTACT)],
  );
  return rows[0];
}

type Player = { id: string; nickname: string } | null;
const leaders = `
  WITH best AS (
    SELECT DISTINCT ON (owner_id) owner_id,id,elapsed_ms,completed_at,peak_kmh,vehicle
    FROM playne_race_runs
    WHERE version=$1 AND owner_id IS NOT NULL AND completed_at IS NOT NULL
    ORDER BY owner_id, ${bestOrder}
  ), ranked AS (
    SELECT id,owner_id,elapsed_ms AS ms,peak_kmh AS peak,vehicle,
           rank() OVER(ORDER BY elapsed_ms)::int AS rank,
           row_number() OVER(ORDER BY ${bestOrder}) AS pos
    FROM best
  )`;
type Leader = {
  id: string;
  ms: number;
  peak: number;
  vehicle: number;
  rank: number;
  nickname: string;
  mine: boolean;
};
async function standings(
  pool: Pool,
  player: Player,
  page: number,
  version: number,
) {
  const offset = (page - 1) * PAGE_SIZE;
  const { rows } = await pool.query<
    Leader & { visible: boolean; total: number }
  >(
    leaders +
      `
    SELECT r.id,r.ms,r.peak,r.rank,r.vehicle,u.nickname,
           coalesce(r.owner_id=$2,false) AS mine,
           r.pos > $3 AND r.pos <= $4 AS visible,
           (SELECT count(*)::int FROM ranked) AS total
    FROM ranked r JOIN playne_users u ON u.id=r.owner_id
    WHERE r.owner_id=$2 OR (r.pos > $3 AND r.pos <= $4)
    ORDER BY r.pos`,
    [version, player?.id ?? null, offset, offset + PAGE_SIZE],
  );
  const entry = ({ id, ms, peak, rank, vehicle, nickname, mine }: Leader) => ({
    id,
    ms,
    peak,
    vehicle,
    rank,
    nickname,
    mine,
  });
  const me = rows.find((row) => row.mine);
  return {
    items: rows.filter((row) => row.visible).map(entry),
    total: rows[0]?.total ?? 0,
    best: me ? entry(me) : null,
  };
}

export function registerRaceRoutes(
  app: FastifyInstance,
  pool: Pool,
  browser: (req: FastifyRequest, reply: FastifyReply) => string,
  user: (req: FastifyRequest) => Promise<Player>,
  failure: (message: string, status?: number) => never,
  origin: string,
  admin?: string,
) {
  // Не держим клиента БД или блокировку строки в течение проверки физики.
  const checking = new Set<string>();
  const missing = () => failure("Заезд не найден", 404);
  const oldVersion = () =>
    failure("Трасса обновилась. Перезагрузите игру.", 409);

  app.get("/api/race/leaderboard", async (req, reply) => {
    const hash = browser(req, reply);
    const player = await user(req);
    await entrySeen(
      pool,
      req.headers["x-playne-entry"],
      hash,
      player?.id,
      admin,
    );
    const query = req.query as {
      page?: string;
      mine?: string;
      version?: string;
    };
    const version = Number(query.version ?? VERSION);
    if (!versions.includes(version)) return oldVersion();
    const page = Number(query.page ?? 1);
    if (!Number.isInteger(page) || page < 1 || page > 1000000)
      failure("Некорректная страница");
    const common = {
      version,
      nickname: player?.nickname ?? null,
      page,
      pageSize: PAGE_SIZE,
    };
    if (query.mine === "1") {
      if (!player)
        return failure("Войдите в Playne, чтобы посмотреть свои заезды.", 401);
      const { rows } = await pool.query(
        `SELECT id,elapsed_ms AS ms,peak_kmh AS peak,place,vehicle,version,completed_at AS date,
                count(*) OVER()::int AS total
         FROM playne_race_runs
         WHERE owner_id=$1 AND version=ANY($2::int[]) AND completed_at IS NOT NULL
         ORDER BY completed_at DESC,id LIMIT $3 OFFSET $4`,
        [player.id, editions(version), PAGE_SIZE, (page - 1) * PAGE_SIZE],
      );
      return {
        ...common,
        total: rows[0]?.total ?? 0,
        items: rows.map(({ total, ...item }) => ({
          ...item,
          mine: true,
          nickname: player.nickname,
        })),
      };
    }
    return { ...common, ...(await standings(pool, player, page, version)) };
  });

  app.post("/api/race/start", limit(30), async (req, reply) => {
    const { version, vehicle = 0 } = (req.body ?? {}) as {
      version: number;
      vehicle?: number;
    };
    if (!versions.includes(version)) return oldVersion();
    if (!validSetup(version, vehicle))
      return failure("Выберите машину для этой трассы");
    const player = await user(req);
    const { rows } = await pool.query(
      "INSERT INTO playne_race_runs(version,browser_hash,owner_id,vehicle) VALUES($1,$2,$3,$4) RETURNING id",
      [version, browser(req, reply), player?.id ?? null, vehicle],
    );
    return {
      id: rows[0].id,
      nickname: player?.nickname ?? null,
      version,
      vehicle,
    };
  });

  app.post<{
    Params: { id: string };
    Body: { version: number; recording: string };
  }>(
    "/api/race/:id/finish",
    { ...limit(12), bodyLimit: MAX_TICKS + 256 },
    async (req, reply) => {
      const { id } = req.params;
      if (!uuid.test(id)) return missing();
      const version = req.body?.version;
      if (!versions.includes(version)) return oldVersion();
      const { recording } = req.body;
      if (!validRecording(recording))
        return failure("Некорректная запись заезда");
      const player = await user(req);
      const owner = player?.id ?? null;
      const hash = browser(req, reply);
      const { rows } = await pool.query(
        `SELECT elapsed_ms AS ms,place,peak_kmh AS peak,vehicle,
                extract(epoch FROM now()-started_at)::float8 AS age
           FROM playne_race_runs WHERE id=$1 AND version=$2 AND browser_hash=$3
           AND owner_id IS NOT DISTINCT FROM $4::uuid`,
        [id, version, hash, owner],
      );
      const row = rows[0];
      if (!row) return missing();
      let result = { ms: row.ms, place: row.place, peak: row.peak };
      if (!row.ms) {
        if (row.age > 86400)
          return failure("Срок сохранения заезда истёк", 410);
        if (row.age + 2 < recording.length / HZ)
          return failure("Заезд ещё не мог завершиться", 422);
        if (checking.size >= 4 || checking.has(id))
          return failure(
            "Идёт проверка. Повторите сохранение через несколько секунд.",
            429,
          );
        checking.add(id);
        try {
          const checked = await verifyRun(
            recording,
            () => giveTime(),
            version,
            row.vehicle,
          );
          if (!checked)
            return failure(
              "Не удалось подтвердить финиш по записи заезда.",
              422,
            );
          const { frames, ms, place, peak } = checked;
          const saved = await pool.query(
            `UPDATE playne_race_runs SET completed_at=now(),elapsed_ms=$5,place=$6,peak_kmh=$7,frames=$8
             WHERE id=$1 AND version=$2 AND browser_hash=$3 AND owner_id IS NOT DISTINCT FROM $4::uuid
             AND completed_at IS NULL`,
            [
              id,
              version,
              hash,
              owner,
              ms,
              place,
              peak,
              Buffer.from(frames.buffer, frames.byteOffset, frames.byteLength),
            ],
          );
          if (!saved.rowCount)
            return failure("Заезд уже проверен. Обновите результаты.", 409);
          await entryFinish(pool, hash, "race").catch(() =>
            console.error("Race metrics unavailable"),
          );
          result = { ms, place, peak };
        } finally {
          checking.delete(id);
        }
      }
      const best = player
        ? (await standings(pool, player, 1, version)).best
        : null;
      return {
        id,
        version,
        vehicle: row.vehicle,
        ...result,
        saved: !!player,
        best,
      };
    },
  );

  // Идентификаторы рекордов публичны. Отдельную ссылку может создать
  // только владелец заезда или тот браузер, который завершил его как гость.
  app.post<{ Params: { id: string } }>(
    "/api/race/:id/challenge",
    limit(24),
    async (req, reply) => {
      reply.header("Cache-Control", "private, no-store");
      const { id } = req.params;
      if (!uuid.test(id)) return missing();
      const player = await user(req);
      const { rows } = await pool.query(
        `UPDATE playne_race_runs SET challenge_id=coalesce(challenge_id,gen_random_uuid()),
              challenge_code=coalesce(challenge_code,$5)
         WHERE id=$1 AND completed_at IS NOT NULL AND version=ANY($2::int[])
           AND (owner_id=$3 OR (owner_id IS NULL AND browser_hash=$4
                AND started_at > now() - interval '24 hours'))
         RETURNING challenge_id AS token,challenge_code AS code,version,
           CASE WHEN owner_id IS NULL THEN started_at + interval '24 hours' END AS "expiresAt"`,
        [
          id,
          versions,
          player?.id ?? null,
          browser(req, reply),
          randomBytes(9).toString("base64url"),
        ],
      );
      if (!rows[0]) return missing();
      const { code, ...challenge } = rows[0];
      return { ...challenge, ...raceLink(origin, code) };
    },
  );

  // Запрашиваем состояние заново даже при попадании в кэш картинки.
  // В ответ для сервиса превью не попадают идентификаторы игрока и сам повтор.
  async function publicRun(code: string) {
    if (!/^[\w-]{12}$/.test(code)) return missing();
    const { rows } = await pool.query(
      `SELECT r.challenge_id AS token,coalesce(u.nickname,'Гость') AS nickname,
              r.elapsed_ms AS ms,r.version,r.vehicle
       FROM playne_race_runs r LEFT JOIN playne_users u ON u.id=r.owner_id
       WHERE r.challenge_code=$1 AND r.challenge_id IS NOT NULL
         AND r.completed_at IS NOT NULL AND r.version=ANY($2::int[])
         AND (r.owner_id IS NOT NULL OR r.started_at > now() - interval '24 hours')`,
      [code, versions],
    );
    if (!rows[0]) return missing();
    const { token, nickname, ms, version, vehicle } = rows[0];
    const card = {
      code,
      nickname,
      ms,
      vehicle,
      city: editions(CITY_CONTACT).includes(version),
    };
    return { token, card };
  }
  type ShortRace = { Params: { code: string } };
  app.get<ShortRace>(
    "/api/race/links/:code",
    limit(120),
    async (req, reply) => {
      const { token, card } = await publicRun(req.params.code);
      return reply
        .type("text/html; charset=utf-8")
        .header("Content-Security-Policy", racePagePolicy)
        .header("X-Robots-Tag", "noindex, nofollow, noarchive")
        .send(racePage(origin, token, card));
    },
  );
  app.get<ShortRace>(
    "/api/race/links/:code/card",
    limit(120),
    async (req) => (await publicRun(req.params.code)).card,
  );
  app.get<ShortRace>(
    "/api/race/links/:code/image.png",
    limit(60),
    async (req, reply) => {
      const { card } = await publicRun(req.params.code);
      return reply.type("image/png").send(await renderRacePng(card));
    },
  );

  app.get<{ Params: { token: string } }>(
    "/api/race/challenges/:token",
    limit(60),
    async (req, reply) => {
      reply.header("Cache-Control", "private, no-store");
      const { token } = req.params;
      if (!uuid.test(token)) return missing();
      const { rows } = await pool.query(
        `SELECT coalesce(u.nickname,'Гость') AS nickname,r.elapsed_ms AS ms,
                r.frames,r.version,r.vehicle
         FROM playne_race_runs r LEFT JOIN playne_users u ON u.id=r.owner_id
         WHERE r.challenge_id=$1 AND r.completed_at IS NOT NULL AND r.version=ANY($2::int[])
           AND (r.owner_id IS NOT NULL OR r.started_at > now() - interval '24 hours')`,
        [token, versions],
      );
      if (!rows[0]) return missing();
      const { nickname, ms, frames, version, vehicle } = rows[0];
      return {
        nickname,
        ms,
        version,
        vehicle,
        frames: frames.toString("base64"),
      };
    },
  );

  app.get<{ Params: { id: string } }>(
    "/api/race/:id/ghost",
    limit(60),
    async (req) => {
      const { id } = req.params;
      if (!uuid.test(id)) return missing();
      const player = await user(req);
      // По ID доступен только текущий рекорд или собственный заезд.
      const { rows } = await pool.query(
        `SELECT r.id,u.nickname,r.elapsed_ms AS ms,r.frames,r.version,r.vehicle
       FROM playne_race_runs r JOIN playne_users u ON r.owner_id=u.id
       WHERE r.id=$1 AND r.version=ANY($2::int[]) AND r.completed_at IS NOT NULL AND
       (r.owner_id=$3 OR r.id=(
          SELECT id FROM playne_race_runs WHERE owner_id=r.owner_id
          AND version=r.version AND completed_at IS NOT NULL ORDER BY ${bestOrder} LIMIT 1
       ))`,
        [id, versions, player?.id ?? null],
      );
      if (!rows[0]) return missing();
      const { nickname, ms, frames, version, vehicle } = rows[0];
      return {
        id,
        version,
        vehicle,
        nickname,
        ms,
        frames: frames.toString("base64"),
      };
    },
  );
}
