import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { randomBytes } from "node:crypto";
import { challengePublicOrigin } from "./challenge-links";
import { FLOW_VERSION, makeFlowPuzzle } from "../src/flow";
import { scoreVersion } from "./scoring";
import { lineMoscowDate } from "../src/line";
import {
  CHALLENGE_GAMES,
  type ChallengeGame,
  type ChallengeStart,
  type PublicChallenge,
} from "../src/challenges";
import {
  challengeAnalyticsCsp,
  challengeAnalyticsScript,
} from "./challenge-analytics";
import {
  renderChallengePng,
  challengeHtml,
  CHALLENGE_PREVIEW_VERSION,
} from "./challenge-preview";

type Queryable = Pick<Pool, "query">;
type Viewer = { browserHash: string; userId?: string };
type Dependencies = {
  origin: string;
  browser: (req: any, reply: any) => string;
  user: (req: any) => Promise<{ id: string } | null>;
};
const names: Record<ChallengeGame, string> = {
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
};
export const privateComparison = (run: any): boolean =>
  run.challenge?.comparison === true;
const validToken = (token: unknown): token is string =>
  typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token);
const validId = (id: unknown): id is string =>
  typeof id === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    id,
  );
function failure(message: string, statusCode = 404): never {
  throw Object.assign(new Error(message), { statusCode });
}

function supported(run: any) {
  const challenge = run.challenge;
  const day = challenge?.day;
  const brain = ["line", "flash", "rotate", "slide", "dispatch"].includes(
    run.game,
  );
  if (
    !(CHALLENGE_GAMES as readonly string[]).includes(run.game) ||
    (run.game === "geo" && run.mode === "daily") ||
    (run.game === "flow"
      ? ![2, 3, FLOW_VERSION].includes(run.version)
      : run.version !== scoreVersion(run.game)) ||
    !run.completed_at ||
    run.answer_count !==
      (["circle", "pressure", "flow"].includes(run.game) ? 1 : 5) ||
    !Number.isInteger(run.score_units) ||
    run.score_units < 0 ||
    run.score_units >
      (run.game === "pressure"
        ? 250000
        : run.game === "flow"
          ? 10000
          : run.game === "circle"
            ? 1000
            : 5000) ||
    ((brain || ["perception", "malokto"].includes(run.game)) && (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)))
  )
    failure("Для вызова нужна завершённая партия текущей версии игры.", 409);
  if (run.game === "malokto") {
    if (run.mode !== "daily" || challenge.tasks?.length !== 5) failure("Этот набор недоступен", 409);
    return;
  }
  if (run.game === "perception") {
    if (run.mode !== "daily" || !Array.isArray(challenge.tasks) || challenge.tasks.length !== 5 ||
      challenge.tasks.some((task: any, index: number) => task?.kind !== ["count", "track", "angle", "tempo", "split"][index]))
      failure("Эту версию заданий нельзя открыть.", 409);
    return;
  }
  if (run.game === "flow") {
    try {
      if (
        !["level", "daily"].includes(challenge?.kind) ||
        typeof challenge?.key !== "string"
      )
        throw Error();
      makeFlowPuzzle(
        challenge.kind,
        challenge.kind === "level" ? Number(challenge.key) : challenge.key,
        run.version,
      );
      if (
        challenge.kind === "level" &&
        String(Number(challenge.key)) !== challenge.key
      )
        throw Error();
      if (run.score_units < 1000) throw Error();
    } catch {
      failure("Эту версию задания нельзя повторить.", 409);
    }
  }
  if (!brain) {
    if (
      (run.game === "naglaz" && challenge?.pairIds?.length !== 5) ||
      (run.game === "colorfle" && (run.mode === "grid" ? challenge?.boards : challenge?.targets)?.length !== 5) ||
      (run.game === "geo" && challenge?.places?.length !== 5) ||
      (run.game === "pressure" &&
        (!Number.isInteger(challenge?.seed) ||
          !Array.isArray(challenge?.levels)))
    )
      failure("Эту версию задания нельзя повторить.", 409);
    return;
  }
  if (run.game === "line") {
    if (
      !Array.isArray(challenge.puzzles) ||
      challenge.puzzles.length !== 5 ||
      challenge.puzzles.some(
        (p: any) => !p || typeof p.id !== "string" || !p.numbers,
      )
    )
      failure("Эту версию задания нельзя повторить.", 409);
  } else if (
    !Array.isArray(challenge.rounds) ||
    challenge.rounds.length !== 5 ||
    challenge.rounds.some((r: any) => r?.kind !== run.game)
  ) {
    failure("Эту версию задания нельзя повторить.", 409);
  }
}

function metadata(
  run: any,
  origin: string,
  today = lineMoscowDate(),
): PublicChallenge {
  supported(run);
  const base = new URL(origin).origin;
  const publicBase = challengePublicOrigin(origin);
  return {
    token: run.token,
    url: run.short_code
      ? `${publicBase}/c/${run.short_code}`
      : `${publicBase}/challenge/${run.token}`,
    imageUrl: `${base}/api/challenges/${run.token}/image.png?v=${CHALLENGE_PREVIEW_VERSION}`,
    game: run.game,
    gameName: names[run.game as ChallengeGame],
    nickname: run.nickname || "Гость",
    score: run.score_units / 10,
    maxScore:
      run.game === "flow"
        ? 1000
        : run.game === "circle"
          ? 100
          : run.game === "pressure"
            ? 0
            : 500,
    ...(run.game === "flow"
      ? {
          flow: {
            version: run.version,
            kind: run.challenge.kind,
            key: run.challenge.key,
            stars:
              run.score_units >= 9600 ? 3 : run.score_units >= 8000 ? 2 : 1,
          },
        }
      : {}),
    day:
      run.challenge.day ??
      new Intl.DateTimeFormat("en-CA", {
        timeZone: "Europe/Moscow",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date(run.completed_at)),
    mode: run.mode,
    isTodayDaily:
      ((["line", "flash", "rotate", "slide", "dispatch"].includes(run.game) && run.mode === "classic") ||
        (["perception", "malokto"].includes(run.game) && run.mode === "daily")) &&
      run.challenge.day === today &&
      !privateComparison(run),
  };
}

async function canManage(client: Queryable, run: any, viewer: Viewer) {
  if (run.owner_id) return run.owner_id === viewer.userId;
  if (
    (run.game === "flow" || privateComparison(run)) &&
    run.browser_hash === viewer.browserHash
  )
    return true;
  return (
    (
      await client.query(
        "SELECT 1 FROM playne_guest_trials WHERE browser_hash=$1 AND run_id=$2",
        [viewer.browserHash, run.id],
      )
    ).rows.length > 0
  );
}

const sourceColumns = `g.id,g.browser_hash,g.game,g.version,g.mode,g.challenge,g.score_units,g.completed_at,g.owner_id,
  jsonb_array_length(g.answers) AS answer_count,u.nickname`;

async function tokenForCode(client: Queryable, code: string) {
  if (!/^[A-Za-z0-9_-]{16}$/.test(code)) failure("Вызов не найден.");
  const { rows } = await client.query(
    "SELECT token FROM playne_challenges WHERE short_code=$1 AND revoked_at IS NULL",
    [code],
  );
  if (!rows[0]) failure("Вызов не найден.");
  return rows[0].token;
}

async function sharedSource(
  client: Queryable,
  token: unknown,
  lock = false,
  allowRevoked = false,
) {
  if (!validToken(token)) failure("Вызов не найден.");
  const { rows } = await client.query(
    `SELECT ${sourceColumns},c.token,c.short_code,c.revoked_at FROM playne_challenges c
    JOIN playne_games g ON g.id=c.run_id LEFT JOIN playne_users u ON u.id=g.owner_id
    WHERE c.token=$1 ${allowRevoked ? "" : "AND c.revoked_at IS NULL"}${lock ? " FOR SHARE OF c,g" : ""}`,
    [token],
  );
  if (!rows[0]) failure("Вызов не найден.");
  return rows[0];
}

// Daily invitations reuse the official attempt. Never mutate its tasks, timer,
// owner, or publication status. The first accepted link wins, even across tabs.
export async function attributeDailyInvite(
  client: Queryable, token: string, runId: string, resumed: boolean,
  browserHash: string, userId?: string,
): Promise<"fresh" | "resumed" | "ignored"> {
  const values = [token, runId, resumed, browserHash, userId ?? null];
  const result = await client.query(
    `WITH eligible AS (
      SELECT c.run_id AS source, c.created_at AS issued
      FROM playne_challenges c
      JOIN playne_games s ON s.id=c.run_id
      JOIN playne_games r ON r.id=$2
      WHERE c.token=$1 AND c.revoked_at IS NULL
        AND s.game=r.game AND s.mode=r.mode AND s.challenge->>'day'=r.challenge->>'day'
        AND r.completed_at IS NULL AND s.id<>r.id
        AND s.browser_hash NOT IN ($4,r.browser_hash) AND c.browser_hash NOT IN ($4,r.browser_hash)
        AND (s.owner_id IS NULL OR (s.owner_id IS DISTINCT FROM $5::uuid AND s.owner_id IS DISTINCT FROM r.owner_id))
        AND (c.created_by IS NULL OR (c.created_by IS DISTINCT FROM $5::uuid AND c.created_by IS DISTINCT FROM r.owner_id))
    ), added AS (
      INSERT INTO playne_daily_invites(run_id,source_run_id,issued_at,resumed)
      SELECT $2,source,issued,$3 FROM eligible ON CONFLICT(run_id) DO NOTHING RETURNING resumed
    )
    SELECT resumed FROM added
    UNION ALL SELECT d.resumed FROM playne_daily_invites d JOIN eligible e
      ON d.source_run_id=e.source AND d.issued_at=e.issued WHERE d.run_id=$2`,
    values,
  );
  return !result.rows.length ? "ignored" : result.rows[0].resumed ? "resumed" : "fresh";
}

/** Call inside the existing /games transaction, before its ordinary access/day gates.
 * Today's classic uses those original gates and never inserts a copied daily attempt.
 */
export async function resolveChallengeStart(
  client: Queryable,
  token: unknown,
  game: string,
  origin: string,
  today = lineMoscowDate(),
  forceComparison = false,
): Promise<ChallengeStart> {
  // A successful read authorizes this start. Holding the source run lock here
  // would invert the application's publication/day lock order.
  const source = await sharedSource(client, token);
  const reference = metadata(source, origin, today);
  if (reference.game !== game) failure("Вызов относится к другой игре.", 400);
  if (["perception", "malokto"].includes(source.game)) {
    if (forceComparison || !reference.isTodayDaily)
      failure("Этот день завершён. Открой сегодняшние пять заданий без старого вызова.", 409);
    return { kind: "daily", mode: "daily", reference };
  }
  if (reference.isTodayDaily && !forceComparison)
    return { kind: "daily", mode: "classic", reference };
  if (!["line", "flash", "rotate", "slide", "dispatch"].includes(source.game)) {
    const challenge = structuredClone(source.challenge);
    delete challenge.timers;
    if (source.game === "colorfle") challenge.timers = {};
    if (source.game === "geo") {
      challenge.panoramas = Object.fromEntries(
        Object.entries(challenge.panoramas ?? {}).map(([k, v]: any) => [
          k,
          { pano: v.pano, actual: v.actual },
        ]),
      );
    }
    return {
      kind: "comparison",
      mode: source.mode,
      version: source.version,
      reference,
      challenge: {
        ...challenge,
        comparison: true,
        comparisonToken: source.token,
      },
    };
  }
  const challenge =
    source.game === "line"
      ? {
          puzzles: structuredClone(source.challenge.puzzles),
          day: source.challenge.day,
          mode: "practice",
          rounds: {},
        }
      : {
          game: source.game,
          version: 1,
          day: source.challenge.day,
          mode: "practice",
          difficulty: source.challenge.difficulty,
          rounds: structuredClone(source.challenge.rounds),
          states: {},
        };
  return {
    kind: "comparison",
    mode: "practice",
    version: 1,
    reference,
    challenge: {
      ...challenge,
      comparison: true,
      comparisonToken: source.token,
    },
  };
}

export async function registerChallengeRoutes(
  app: FastifyInstance,
  pool: Pool,
  deps: Dependencies,
) {
  const viewer = async (req: any, reply: any): Promise<Viewer> => ({
    browserHash: deps.browser(req, reply),
    userId: (await deps.user(req))?.id,
  });
  app.post(
    "/api/challenges",
    { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const id = (req.body as any)?.runId;
      if (!validId(id)) failure("Некорректная партия.", 400);
      const who = await viewer(req, reply);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const source = (
          await client.query(
            `SELECT ${sourceColumns} FROM playne_games g LEFT JOIN playne_users u ON u.id=g.owner_id WHERE g.id=$1 FOR SHARE OF g`,
            [id],
          )
        ).rows[0];
        if (!source || !(await canManage(client, source, who)))
          failure("Партия не найдена.");
        supported(source);
        const token = randomBytes(32).toString("base64url");
        const shortCode = randomBytes(12).toString("base64url");
        const scoreMessage = (req.body as any)?.format === "score_v2";
        const shared = await client.query(
          `INSERT INTO playne_challenges(token,run_id,created_by,browser_hash,short_code,share_v2_at)
        VALUES($1,$2,$3,$4,$5,CASE WHEN $6 THEN now() END)
        ON CONFLICT(run_id) DO UPDATE SET
          short_code=CASE WHEN playne_challenges.revoked_at IS NULL THEN coalesce(playne_challenges.short_code,EXCLUDED.short_code) ELSE EXCLUDED.short_code END,
          token=CASE WHEN playne_challenges.revoked_at IS NULL THEN playne_challenges.token ELSE EXCLUDED.token END,
          created_at=CASE WHEN playne_challenges.revoked_at IS NULL THEN playne_challenges.created_at ELSE now() END,
          share_v2_at=CASE WHEN playne_challenges.revoked_at IS NULL THEN coalesce(playne_challenges.share_v2_at,EXCLUDED.share_v2_at) ELSE EXCLUDED.share_v2_at END,
          message_copy_at=CASE WHEN playne_challenges.revoked_at IS NULL THEN playne_challenges.message_copy_at END,
          link_copy_at=CASE WHEN playne_challenges.revoked_at IS NULL THEN playne_challenges.link_copy_at END,
          native_share_at=CASE WHEN playne_challenges.revoked_at IS NULL THEN playne_challenges.native_share_at END,
          revoked_at=NULL,created_by=EXCLUDED.created_by,browser_hash=EXCLUDED.browser_hash RETURNING token,short_code`,
          [token, id, who.userId ?? null, who.browserHash, shortCode, scoreMessage],
        );
        await client.query("COMMIT");
        const data = metadata({ ...source, ...shared.rows[0] }, deps.origin);
        return scoreMessage ? { ...data, fresh: shared.rows[0].token === token } : data;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
  );
  app.post("/api/challenges/action",
    { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const { token, action } = (req.body ?? {}) as { token?: string; action?: string };
      if (!validToken(token) || !["message", "link", "native"].includes(action ?? ""))
        failure("Некорректное действие.", 400);
      const who = await viewer(req, reply);
      const source = await sharedSource(pool, token);
      if (!(await canManage(pool, source, who))) failure("Вызов не найден.");
      await pool.query(
        `UPDATE playne_challenges SET
           message_copy_at=CASE WHEN $2='message' THEN coalesce(message_copy_at,now()) ELSE message_copy_at END,
           link_copy_at=CASE WHEN $2='link' THEN coalesce(link_copy_at,now()) ELSE link_copy_at END,
           native_share_at=CASE WHEN $2='native' THEN coalesce(native_share_at,now()) ELSE native_share_at END
         WHERE token=$1 AND revoked_at IS NULL AND share_v2_at IS NOT NULL`,
        [token, action],
      );
      return { ok: true };
    },
  );
  app.get("/api/challenges/:token", async (req) =>
    metadata(await sharedSource(pool, (req.params as any).token), deps.origin),
  );
  app.delete("/api/challenges/:token", async (req, reply) => {
    const who = await viewer(req, reply);
    const source = await sharedSource(
      pool,
      (req.params as any).token,
      false,
      true,
    );
    if (!(await canManage(pool, source, who))) failure("Вызов не найден.");
    await pool.query(
      "UPDATE playne_challenges SET revoked_at=coalesce(revoked_at,now()) WHERE token=$1",
      [source.token],
    );
    return { ok: true };
  });
  app.get(
    "/api/challenges/:token/image.png",
    { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const data = metadata(
        await sharedSource(pool, (req.params as any).token),
        deps.origin,
      );
      reply.header("Cache-Control", "no-store").type("image/png");
      return reply.send(await renderChallengePng(data));
    },
  );
  app.get("/api/challenges/analytics.js", async (_req, reply) => {
    return reply
      .header("Cache-Control", "public, max-age=300")
      .type("application/javascript; charset=utf-8")
      .send(challengeAnalyticsScript);
  });
  const landing = async (req: any, reply: any) => {
    const data = metadata(
      await sharedSource(
        pool,
        req.params.code
          ? await tokenForCode(pool, req.params.code)
          : req.params.token,
      ),
      deps.origin,
    );
    reply
      .header("Cache-Control", "no-store")
      .header("X-Robots-Tag", "noindex, nofollow, noarchive")
      .header("Content-Security-Policy", challengeAnalyticsCsp)
      .type("text/html; charset=utf-8");
    return reply.send(challengeHtml(data));
  };
  app.get("/challenge/:token", landing);
  app.get("/c/:code", landing);
}
