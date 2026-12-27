// Used by the result UI and the retention report. Only ordinary suggestions
// belong here, so changing experiment arm cannot change the denominator.
export const resultRecommendations = {
  perception: "naglaz",
  geo: "naglaz",
  naglaz: "colorfle",
  colorfle: "circle",
  circle: "pressure",
  flow: "line",
} as const;

export const resultLinks = {
  pressure: "line",
  malokto: "perception",
  line: "flash",
} as const;
