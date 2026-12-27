import { useEffect, useRef, useState } from "react";
import { api } from "./account";
import { reachGoalOnce, ROUTE_TEST_GOALS } from "./analytics";
import { observeImpression } from "./observeImpression";
import { GEO_DAILY_URL } from "./geoDaily";
import type { Offer } from "./retentionData";
import "./route-offer.css";

function record(id: string, offer: Offer, step: keyof typeof ROUTE_TEST_GOALS) {
  const params = {
    experiment: "route_v1",
    variant: offer.arm,
    from_game: offer.game,
    action: offer.action,
    viewport: window.innerWidth <= 760 ? "compact" : "wide",
  };
  if (step === "click") reachGoalOnce(ROUTE_TEST_GOALS.view, id, params);
  reachGoalOnce(ROUTE_TEST_GOALS[step], id, params);
  // No query parameters on the destination. The server verifies both variant
  // and run, and coalesces repeated or out-of-order events.
  void fetch("/api/games/" + id + "/route-offer", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    keepalive: true,
    body: JSON.stringify({ step }),
  }).catch(() => {});
}

function RouteArt() {
  return (
    <svg className="route-offer-art" width="56" height="42" viewBox="0 0 56 42" aria-hidden="true">
      <rect width="56" height="42" rx="11" fill="var(--mint-tint)" />
      <circle cx="41" cy="12" r="6" fill="var(--purple)" opacity=".32" />
      <path d="M5 32 19 13 25 21 32 9 51 32Z" fill="var(--mint)" opacity=".24" />
      <path d="m25 21 7-12 9 12-6-3-3 3-3-3Z" fill="var(--panel)" />
      <path
        d="M10 31C10 22 31 32 31 24S17 24 17 16"
        stroke="var(--mint)"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
        strokeDasharray="3 4"
      />
      <circle cx="10" cy="31" r="3.5" fill="var(--mint)" stroke="var(--panel)" strokeWidth="1.5" />
      <path
        d="M17 5a6.5 6.5 0 0 0-6.5 6.5C10.5 16 17 21 17 21s6.5-5 6.5-9.5A6.5 6.5 0 0 0 17 5"
        fill="var(--purple)"
      />
      <circle cx="17" cy="11.5" r="2.6" fill="var(--panel)" />
    </svg>
  );
}

export default function RouteOffer({ runId }: { runId?: string }) {
  const [data, setData] = useState<{ id: string; offer: Offer }>();
  const card = useRef<HTMLDivElement>(null);
  const current = data && data.id === runId ? data : null;

  useEffect(() => {
    if (!runId) return;
    let active = true;
    let timer: number | undefined;
    const frame = requestAnimationFrame(() => {
      if (!active) return;
      void api<{ offer: Offer | null }>("/games/" + runId + "/route-offer")
        .then(({ offer }) => {
          if (!active || !offer) return;
          record(runId, offer, "result");
          if (offer.arm !== "B" || offer.action === "control") return;
          setData({ id: runId, offer });
          const remaining = Date.parse(offer.day + "T00:00:00+03:00") + 86400000 - Date.now();
          if (remaining > 0 && remaining <= 86400000)
            timer = window.setTimeout(() => setData(undefined), remaining);
        })
        .catch(() => {});
    });
    return () => {
      active = false;
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [runId]);

  useEffect(() => {
    if (!card.current || !current) return;
    return observeImpression(card.current, () => record(current.id, current.offer, "view"));
  }, [current]);

  if (!current) return null;
  const { offer, id } = current;
  if (offer.action === "control") return null;
  return (
    <div ref={card} className="route-offer">
      <RouteCard action={offer.action} onFollow={() => record(id, offer, "click")} />
    </div>
  );
}

export function RouteCard({
  action,
  onFollow,
}: {
  action: Exclude<Offer["action"], "control">;
  onFollow?: () => void;
}) {
  const done = action === "tomorrow";
  const content = (
    <>
      <RouteArt />
      <span className="route-offer-copy">
        <strong>
          {done ? "Маршрут пройден" : action === "continue" ? "Продолжить маршрут" : "Маршрут дня"}
        </strong>
        <span>
          {done
            ? "Завтра — пять новых мест"
            : action === "continue"
              ? "Твой прогресс сохранён"
              : "Узнаешь все пять мест?"}
        </span>
      </span>
      {!done && (
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path
            d="M3 10h13m-5-5 5 5-5 5"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </>
  );
  return done ? (
    <div className="route-offer-body">{content}</div>
  ) : (
    <a className="route-offer-body" href={GEO_DAILY_URL} onClick={onFollow}>
      {content}
    </a>
  );
}
