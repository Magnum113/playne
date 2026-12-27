// The same rules select the card on the result page and freeze the suggested
// game on allocation to the route experiment. There is no dependency on arm.
export const resultRecommendations = {
  perception: "naglaz",
  geo: "naglaz",
  naglaz: "colorfle",
  colorfle: "circle",
  circle: "pressure",
  flow: "line",
  pressure: "naglaz",
  malokto: "perception",
  line: "flash",
} as const;

export type ResultSource = keyof typeof resultRecommendations;

// Try short games first. Even a regular guest with several spent trials can
// play a fresh game without having to sign in on the destination page.
const alternatives = [
  "naglaz",
  "colorfle",
  "circle",
  "pressure",
  "flash",
  "geo",
  "line",
  "perception",
  "rotate",
  "slide",
  "dispatch",
  "malokto",
  "flow",
] as const;
export type ResultTarget = (typeof alternatives)[number];

export function isResultTarget(value: unknown): value is ResultTarget {
  return alternatives.some((game) => value === game);
}

export function chooseResultTarget(game: ResultSource, completed: readonly string[], signed: boolean) {
  const preferred = resultRecommendations[game];
  if (!completed.includes(preferred)) return preferred;
  // Only a signed-in player can freely replay a completed game. Keep established
  // pairs for repeat players, except for Pressure and once-a-day destinations.
  if (signed && game !== "pressure" && preferred !== "line" && preferred !== "perception") return preferred;
  return (
    alternatives.find((id) => id !== game && !completed.includes(id)) ??
    (signed ? (preferred === "perception" || preferred === "line" ? "naglaz" : preferred) : null)
  );
}

// A page of 12 levels is a chapter. The next level remains the primary action.
export function isFlowMilestone(kind?: string, key?: string | number) {
  return kind === "daily" || (kind === "level" && Number(key) > 0 && Number(key) % 12 === 0);
}
