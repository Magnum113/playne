import type { Pool } from "pg";
import {
  chooseResultTarget,
  isFlowMilestone,
  resultRecommendations,
  type ResultSource,
} from "../src/resultTargets";

type DB = Pick<Pool, "query">;

export async function accountGames(db: DB, owner: string) {
  const result = await db.query<{ game: string }>(
    `SELECT DISTINCT game FROM playne_games WHERE owner_id=$1 AND completed_at IS NOT NULL
       AND (challenge->>'comparison') IS DISTINCT FROM 'true'`,
    [owner],
  );
  return result.rows.map((row) => row.game);
}

export function completedTrials(
  trials: { game: string; consumed_at: unknown; completed_at: unknown; id: unknown }[],
) {
  return trials.filter((t) => t.consumed_at || t.completed_at || !t.id).map((t) => t.game);
}

export const trialsSql = `SELECT t.game,t.run_id AS id,t.consumed_at,g.mode,g.score_units,g.completed_at,g.published_at,g.owner_id
  FROM playne_guest_trials t LEFT JOIN playne_games g ON g.id=t.run_id WHERE t.browser_hash=$1`;

export async function suggestedAtFinish(
  db: DB,
  run: {
    game: string;
    kind: string;
    key: string;
    owner_id: string | null;
    browser_hash: string;
  },
) {
  if (!Object.hasOwn(resultRecommendations, run.game)) return "none";
  if (run.game === "flow" && !isFlowMilestone(run.kind, run.key)) return "none";
  const completed = run.owner_id
    ? await accountGames(db, run.owner_id)
    : completedTrials((await db.query(trialsSql, [run.browser_hash])).rows);
  return chooseResultTarget(run.game as ResultSource, completed, !!run.owner_id) ?? "none";
}
