import type { Pool, PoolClient } from "pg";

type DB = Pick<PoolClient, "query">;

// The keepalive click and the game landing request may arrive in either order.
// Neither a duplicate nor a new account can take over an existing visit.
export async function homeVisit(
  db: DB,
  card: "grid" | "race",
  id: string,
  viewport: string,
  browser: string,
  user: string | undefined,
  opened: boolean,
) {
  const table = card === "grid" ? "playne_grid_home" : "playne_race_home";
  try {
    await db.query(
      `INSERT INTO ${table} AS h(visit_id,browser_hash,owner_id,viewport,opened_at)
       VALUES($1,$2,$3,$4,CASE WHEN $5 THEN now() END)
       ON CONFLICT(visit_id) DO UPDATE SET
         opened_at=coalesce(h.opened_at,excluded.opened_at),
         owner_id=coalesce(h.owner_id,excluded.owner_id)
       WHERE h.browser_hash=excluded.browser_hash
         AND (h.owner_id IS NULL OR h.owner_id=excluded.owner_id)
         AND excluded.opened_at IS NOT NULL
         AND h.clicked_at>=now()-interval '30 minutes'`,
      [id, browser, user ?? null, viewport, opened],
    );
  } catch {
    console.error("Playne card visit metrics unavailable");
  }
}
