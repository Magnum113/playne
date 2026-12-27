import type { MouseEvent } from "react";
import { GRID_HOME_GOALS, RACE_HOME_GOALS, reachGoal } from "./analytics";

export const HOME_WINDOW = 30 * 60 * 1000;
export const HOME_UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export const homeViewport = () => window.innerWidth <= 760 ? "compact" : "wide";
export type HomeVisit = { id: string; at: number; viewport: "compact" | "wide" };

export function validVisit(v?: HomeVisit): v is HomeVisit {
  return !!v && HOME_UUID.test(v.id) && ["compact", "wide"].includes(v.viewport) &&
    Number.isFinite(v.at) && v.at <= Date.now() && Date.now() - v.at < HOME_WINDOW;
}

// Leave the canonical URL intact for crawlers, copy-link and Back. Only a
// real activation carries the temporary fragment, including in a new tab.
export function markLink(link: HTMLAnchorElement, hash: string) {
  const original = link.getAttribute("href") ?? link.href;
  link.hash = hash;
  window.setTimeout(() => {
    if (link.hash === hash) link.setAttribute("href", original);
  }, 0);
}

function click(event: MouseEvent<HTMLAnchorElement>, game: "grid" | "race") {
  if (event.defaultPrevented || (event.type === "auxclick" ? event.button !== 1 : event.button !== 0)) return;
  const viewport = homeViewport();
  if (game === "grid") reachGoal(GRID_HOME_GOALS.click, { mode: "grid", source: "home_card", viewport });
  else reachGoal(RACE_HOME_GOALS.click, { source: "home_card", viewport });
  try {
    const id = crypto.randomUUID();
    markLink(event.currentTarget, "#" + game + "-home-" + id);
    // Never hold navigation for analytics. Landing can confirm a dropped click.
    void fetch("/api/retention/" + game + "-home", {
      method: "POST",
      credentials: "same-origin",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, viewport }),
    }).catch(() => {});
  } catch { /* The original link still works without analytics. */ }
}

export const clickGridCard = (event: MouseEvent<HTMLAnchorElement>) => click(event, "grid");
export const clickRaceCard = (event: MouseEvent<HTMLAnchorElement>) => click(event, "race");
