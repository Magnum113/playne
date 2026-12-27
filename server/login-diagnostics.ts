import type { Pool } from "pg";
import type { FastifyInstance, FastifyRequest } from "fastify";

export function loginTarget(path: string) {
  // The caller must pass the validated return path. Never persist its query.
  const { pathname, searchParams } = new URL(path, "https://playne.invalid");
  const page = pathname.split("/").filter(Boolean).pop();
  const game =
    page === "one-line" ? "line" : page === "swarm" ? "flow" : page || "home";
  return { game, run: searchParams.get("saved") || searchParams.get("claim") };
}

// Analytics is best effort. Never log queries, provider responses or OAuth URLs.
export function loginEvents(pool: Pool) {
  async function write(sql: string, values: unknown[]) {
    try {
      return (await pool.query(sql, values)).rows[0];
    } catch {
      console.warn("Login diagnostics unavailable");
    }
  }
  return {
    start(id: string, path: string, input: any, optIn: boolean) {
      const { game, run } = loginTarget(path);
      const surface = [
        "game_entry",
        "game_result",
        "footer",
        "account_login",
        "mode_card",
        "race",
      ].includes(input?.surface)
        ? input.surface
        : "legacy";
      const viewport = ["compact", "wide"].includes(input?.viewport)
        ? input.viewport
        : "unknown";
      return write(
        `INSERT INTO playne_login_attempts(id,surface,game,viewport,opt_in,requested)
        VALUES($1,$2,$3,$4,$5,$6)`,
        [id, surface, game, viewport, optIn, !!run],
      );
    },
    unmatched(reason: string) {
      return write(
        `INSERT INTO playne_login_unmatched(reason) VALUES($1)
        ON CONFLICT(day,reason) DO UPDATE SET n=playne_login_unmatched.n+1`,
        [reason],
      );
    },
    returned(id: string, issue: string | null) {
      if (id)
        return write(
          "UPDATE playne_login_attempts SET returned_at=now(),issue=$2 WHERE id=$1",
          [id, issue],
        );
    },
    failed(id: string, issue: string) {
      if (id)
        return write("UPDATE playne_login_attempts SET issue=$2 WHERE id=$1", [
          id,
          issue,
        ]);
    },
    signed(id: string, path: string, user: string, newAccount: boolean) {
      if (!id) return;
      const { game, run } = loginTarget(path);
      const result =
        game === "race"
          ? "SELECT 'published' FROM playne_race_runs WHERE id=$2 AND owner_id=$3 AND completed_at IS NOT NULL"
          : `SELECT CASE WHEN published_at IS NOT NULL THEN 'published' ELSE 'private' END
           FROM playne_games WHERE id=$2 AND owner_id=$3 AND completed_at IS NOT NULL`;
      return write(
        `UPDATE playne_login_attempts SET signed_at=now(),new_account=$4,
        result=CASE WHEN requested THEN coalesce((${result}),'missing') END WHERE id=$1`,
        [id, run, user, newAccount],
      );
    },
    async confirm(sessionHash: string) {
      // Only a live session returning from OAuth can confirm its own attempt, once.
      const row = await write(
        `UPDATE playne_login_attempts a SET confirmed_at=now()
        FROM playne_auth_sessions s WHERE s.token_hash=$1 AND s.expires_at>now() AND a.id=s.attempt_id
        AND a.confirmed_at IS NULL AND a.signed_at > now()-interval '10 minutes'
        RETURNING a.game,a.surface,a.viewport,a.result,a.new_account`,
        [sessionHash],
      );
      return row ?? null;
    },
  };
}

export function registerLoginReport(
  app: FastifyInstance,
  pool: Pool,
  admin: string | undefined,
  requireUser: (req: FastifyRequest) => Promise<{ id: string }>,
) {
  app.get("/api/auth/report", async (req, reply) => {
    const viewer = await requireUser(req);
    if (!admin || admin !== viewer.id)
      return reply.code(403).send({ error: "Недостаточно прав." });
    const {
      days = "7",
      viewport = "all",
      optIn = "all",
    } = req.query as Record<string, string>;
    if (
      !["1", "7", "28"].includes(days) ||
      !["all", "compact", "wide", "unknown"].includes(viewport) ||
      !["all", "yes", "no"].includes(optIn)
    )
      return reply.code(400).send({ error: "Проверь фильтры" });
    const groups = await pool.query(
      `SELECT surface,game,issue,
      count(*)::int AS starts, count(returned_at)::int AS returns,
      count(*) FILTER(WHERE returned_at IS NULL AND created_at<=now()-interval '10 minutes')::int AS absent,
      count(signed_at)::int AS signed, count(confirmed_at)::int AS confirmed,
      count(*) FILTER(WHERE new_account)::int AS created,
      count(*) FILTER(WHERE result='published')::int AS published,
      count(*) FILTER(WHERE result='private')::int AS private,
      count(*) FILTER(WHERE result='missing')::int AS missing,
      count(*) FILTER(WHERE requested)::int AS requested
      FROM playne_login_attempts WHERE created_at>=now()-$1::int*interval '1 day'
      AND ($2='all' OR viewport=$2) AND ($3='all' OR opt_in=($3='yes'))
      GROUP BY surface,game,issue ORDER BY starts DESC`,
      [days, viewport, optIn],
    );
    const unmatched = await pool.query(
      `SELECT reason,sum(n)::int AS n FROM playne_login_unmatched
      WHERE day>CURRENT_DATE-$1::int GROUP BY reason`,
      [days],
    );
    return { groups: groups.rows, unmatched: unmatched.rows };
  });
}
