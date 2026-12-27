export const ROUTE_TARGET = 385;
export type Arm = "A" | "B";
export type Offer = {
  arm: Arm;
  day: string;
  game: string;
  action: "control" | "start" | "continue" | "tomorrow";
};
export type EntryRow = {
  dimension: "channel" | "landing" | "first" | "all";
  key: string;
  total: number;
  new_visits: number;
  finished: number;
  signed: number;
  mature: number;
  returned: number;
};
export type ArmRow = {
  arm: Arm;
  assigned: number;
  results: number;
  views: number;
  clicks: number;
  route_eligible: number;
  route_start: number;
  route_finish: number;
  errors: number;
  follow_eligible: number;
  follow: number;
  guests: number;
  logins: number;
  suggestion_eligible: number;
  suggestion_finished: number;
  mature: number;
  returned: number;
  next_day: number;
};
export type TestSnapshot = {
  started: string;
  stopped: string | null;
  final: boolean;
  arms: ArmRow[];
};
export type SearchRow = {
  page: string; engine: string; visits: number; starts: number; finishes: number; follow: number; to_shade: number;
};
export type InviteRow = {
  game: string; links: number; copied: number; messages: number; shared: number;
  started: number; finished: number; first_finishes: number; daily: number; resumed: number;
  comparable: number; mature: number; finished_week: number;
};
export type ShadeRow = {
  mode: string; starts: number; finishes: number; scores: number | null;
  stages: { answers: number; hits: number; expired: number }[];
};
export type HomeFunnelStats = {
  clicks: number;
  opens: number;
  starts: number;
  finishes: number;
};
export type RaceHomeStats = HomeFunnelStats & {
  ready: number;
  verified: number;
  cityStarts: number;
  cityFinishes: number;
  snowStarts: number;
  snowFinishes: number;
};
export type RetentionData = {
  raceHome: RaceHomeStats;
  gridHome: HomeFunnelStats;
  search: SearchRow[];
  invites: InviteRow[];
  inviteBaseline: { links: number; finished: number; from: string; to: string } | null;
  shade: ShadeRow[];
  entries: EntryRow[];
  test: TestSnapshot;
  daily: {
    game: string;
    starts: number;
    finished: number;
    timeouts: number;
    rounds: number;
    stages: { opened: number; answered: number; timeouts: number }[];
  }[];
};

// Newcombe's interval for a difference of two independent binomial proportions.
export function returnDifference(a: ArmRow, b: ArmRow) {
  if (!a.mature || !b.mature) return null;
  function bounds({ returned: n, mature: m }: ArmRow) {
    const z = 1.959963984540054,
      p = n / m,
      d = 1 + (z * z) / m;
    const center = (p + (z * z) / (2 * m)) / d;
    const error = (z * Math.sqrt((p * (1 - p)) / m + (z * z) / (4 * m * m))) / d;
    return { p, lower: center - error, upper: center + error };
  }
  const x = bounds(a),
    y = bounds(b),
    delta = y.p - x.p;
  return {
    delta,
    lower: delta - Math.hypot(y.p - y.lower, x.upper - x.p),
    upper: delta + Math.hypot(y.upper - y.p, x.p - x.lower),
  };
}
