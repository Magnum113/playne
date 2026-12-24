import type { Pool, PoolClient } from "pg";
import { chooseGeoRounds } from "../src/geo";
import type { GeoLocation } from "../src/geoLocations";

export function chooseDailyGeoPlaces(day: string, recent: readonly string[] = []) {
  let seed = 2166136261;
  for (const char of `playne-route-v1:${day}`)
    seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
  return chooseGeoRounds(recent, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return (seed >>> 0) / 4294967296;
  }, "daily");
}

type DailyPack = { places: GeoLocation[]; speed_scoring: boolean };

// Called under the publication lock. Read the issued packs even across catalog changes.
export async function geoDailyChallenge(client: PoolClient, day: string) {
  const saved = () => client.query<DailyPack>(
    "SELECT places,speed_scoring FROM playne_geo_daily_packs WHERE day=$1",
    [day],
  );
  let [pack] = (await saved()).rows;
  if (!pack) {
    const history = await client.query<{ id: string }>(
      `SELECT place->>'id' AS id
       FROM playne_geo_daily_packs, jsonb_array_elements(places) AS place
       WHERE day >= $1::date - 7 AND day < $1::date`,
      [day],
    );
    const places = chooseDailyGeoPlaces(day, history.rows.map((row) => row.id));
    const inserted = await client.query<DailyPack>(
      `INSERT INTO playne_geo_daily_packs(day,places,speed_scoring)
       VALUES($1,$2,true) ON CONFLICT(day) DO NOTHING RETURNING places,speed_scoring`,
      [day, JSON.stringify(places)],
    );
    pack = inserted.rows[0] ?? (await saved()).rows[0];
  }
  return {
    day,
    places: pack.places,
    mode: "daily",
    speedScoring: pack.speed_scoring,
    panoramas: {},
  };
}

export async function findDailyGeoRun(
  client: Pick<Pool | PoolClient, "query">,
  day: string,
  browserHash: string,
  ownerId?: string,
) {
  const { rows } = await client.query(
    `SELECT * FROM playne_games
     WHERE game='geo' AND mode='daily' AND challenge->>'day'=$1
       AND (owner_id=$3 OR (owner_id IS NULL AND browser_hash=$2))
     ORDER BY (owner_id IS NOT NULL) DESC LIMIT 1`,
    [day, browserHash, ownerId ?? null],
  );
  return rows[0];
}

// Call under the publication lock, which also serializes daily starts and claims.
export async function canClaimDailyGeo(
  client: PoolClient,
  run: { game: string; mode: string; id: string; challenge: { day?: string } },
  ownerId: string,
) {
  if (run.game !== "geo" || run.mode !== "daily") return true;
  const prior = await client.query(
    `SELECT 1 FROM playne_games
     WHERE game='geo' AND mode='daily' AND challenge->>'day'=$1
       AND owner_id=$2 AND id<>$3`,
    [run.challenge.day, ownerId, run.id],
  );
  return !prior.rows.length;
}
