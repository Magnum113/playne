import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import type { Pool, PoolClient } from "pg";
import { setImmediate as giveTime } from "node:timers/promises";
import {
  VERSION,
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
  const prefix = "/race/?claim=";
  if (!path.startsWith(prefix)) return;
  const id = path.slice(prefix.length);
  if (!uuid.test(id)) return;
  await client.query(
    `UPDATE playne_race_runs SET owner_id=$1
      WHERE id=$2 AND version=$3 AND browser_hash=$4 AND owner_id IS NULL
        AND completed_at IS NOT NULL AND started_at > now() - interval '24 hours'`,
    [userId, id, VERSION, browserHash],
  );
}

export async function accountRaceBest(pool: Pool, owner: string) {
  const { rows } = await pool.query(
    `SELECT elapsed_ms AS ms FROM playne_race_runs WHERE owner_id=$1 AND version=$2
     AND completed_at IS NOT NULL ORDER BY ${bestOrder} LIMIT 1`,
    [owner, VERSION],
  );
  return rows[0]?.ms ?? null;
}

type Player = { id: string; nickname: string } | null;
const leaders = `
  WITH best AS (
    SELECT DISTINCT ON (owner_id) owner_id,id,elapsed_ms,completed_at,peak_kmh
    FROM playne_race_runs
    WHERE version=$1 AND owner_id IS NOT NULL AND completed_at IS NOT NULL
    ORDER BY owner_id, ${bestOrder}
  ), ranked AS (
    SELECT id,owner_id,elapsed_ms AS ms,peak_kmh AS peak,
           rank() OVER(ORDER BY elapsed_ms)::int AS rank,
           row_number() OVER(ORDER BY ${bestOrder}) AS pos
    FROM best
  )`;
type Leader = {
  id: string;
  ms: number;
  peak: number;
  rank: number;
  nickname: string;
  mine: boolean;
};
async function standings(pool: Pool, player: Player, page: number) {
  const offset = (page - 1) * PAGE_SIZE;
  const { rows } = await pool.query<
    Leader & { visible: boolean; total: number }
  >(
    leaders +
      `
    SELECT r.id,r.ms,r.peak,r.rank,u.nickname,
           coalesce(r.owner_id=$2,false) AS mine,
           r.pos > $3 AND r.pos <= $4 AS visible,
           (SELECT count(*)::int FROM ranked) AS total
    FROM ranked r JOIN playne_users u ON u.id=r.owner_id
    WHERE r.owner_id=$2 OR (r.pos > $3 AND r.pos <= $4)
    ORDER BY r.pos`,
    [VERSION, player?.id ?? null, offset, offset + PAGE_SIZE],
  );
  const entry = ({ id, ms, peak, rank, nickname, mine }: Leader) => ({
    id,
    ms,
    peak,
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
) {
  // Не держим клиента БД или блокировку строки в течение проверки физики.
  const checking = new Set<string>();
  const missing = () => failure("Заезд не найден", 404);
  const oldVersion = () =>
    failure("Трасса обновилась. Перезагрузите игру.", 409);

  app.get("/api/race/leaderboard", async (req, reply) => {
    browser(req, reply);
    const player = await user(req);
    const query = req.query as { page?: string; mine?: string };
    const page = Number(query.page ?? 1);
    if (!Number.isInteger(page) || page < 1 || page > 1000000)
      failure("Некорректная страница");
    const common = {
      version: VERSION,
      nickname: player?.nickname ?? null,
      page,
      pageSize: PAGE_SIZE,
    };
    if (query.mine === "1") {
      if (!player)
        return failure("Войдите в Playne, чтобы посмотреть свои заезды.", 401);
      const { rows } = await pool.query(
        `SELECT id,elapsed_ms AS ms,peak_kmh AS peak,place,completed_at AS date,
                count(*) OVER()::int AS total
         FROM playne_race_runs
         WHERE owner_id=$1 AND version=$2 AND completed_at IS NOT NULL
         ORDER BY completed_at DESC,id LIMIT $3 OFFSET $4`,
        [player.id, VERSION, PAGE_SIZE, (page - 1) * PAGE_SIZE],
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
    return { ...common, ...(await standings(pool, player, page)) };
  });

  app.post("/api/race/start", limit(30), async (req, reply) => {
    if ((req.body as { version?: number })?.version !== VERSION)
      return oldVersion();
    const player = await user(req);
    const { rows } = await pool.query(
      "INSERT INTO playne_race_runs(version,browser_hash,owner_id) VALUES($1,$2,$3) RETURNING id",
      [VERSION, browser(req, reply), player?.id ?? null],
    );
    return {
      id: rows[0].id,
      nickname: player?.nickname ?? null,
      version: VERSION,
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
      if (req.body?.version !== VERSION) return oldVersion();
      const { recording } = req.body;
      if (!validRecording(recording))
        return failure("Некорректная запись заезда");
      const player = await user(req);
      const owner = player?.id ?? null;
      const hash = browser(req, reply);
      const { rows } = await pool.query(
        `SELECT elapsed_ms AS ms,place,peak_kmh AS peak,
                extract(epoch FROM now()-started_at)::float8 AS age
           FROM playne_race_runs WHERE id=$1 AND version=$2 AND browser_hash=$3
           AND owner_id IS NOT DISTINCT FROM $4::uuid`,
        [id, VERSION, hash, owner],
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
          const checked = await verifyRun(recording, () => giveTime());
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
              VERSION,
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
          result = { ms, place, peak };
        } finally {
          checking.delete(id);
        }
      }
      const best = player ? (await standings(pool, player, 1)).best : null;
      return { id, ...result, saved: !!player, best };
    },
  );

  app.get<{ Params: { id: string } }>(
    "/api/race/:id/ghost",
    limit(60),
    async (req) => {
      const { id } = req.params;
      if (!uuid.test(id)) return missing();
      const player = await user(req);
      // Публично доступен только текущий рекорд. История доступна владельцу.
      const { rows } = await pool.query(
        `SELECT r.id,u.nickname,r.elapsed_ms AS ms,r.frames
       FROM playne_race_runs r JOIN playne_users u ON r.owner_id=u.id
       WHERE r.id=$1 AND r.version=$2 AND r.completed_at IS NOT NULL AND
       (r.owner_id=$3 OR r.id=(
          SELECT id FROM playne_race_runs WHERE owner_id=r.owner_id
          AND version=$2 AND completed_at IS NOT NULL ORDER BY ${bestOrder} LIMIT 1
       ))`,
        [id, VERSION, player?.id ?? null],
      );
      if (!rows[0]) return missing();
      const { nickname, ms, frames } = rows[0];
      return {
        id,
        version: VERSION,
        nickname,
        ms,
        frames: frames.toString("base64"),
      };
    },
  );
}
