import { useContext, useEffect, useState, useRef, type MouseEvent, type ReactNode } from "react";
import type { GameId } from "./account";
import { playCatalog } from "./playSuggestions";
import { chooseResultTarget, type ResultSource, type ResultTarget } from "./resultTargets";
import { ResultHistory } from "./ResultHistory";
import { observeImpression } from "./observeImpression";
import RouteOffer from "./RouteOffer";
import {
  hasResultRecommendation,
  resultRecommendations,
  trackRecommendationClick,
  trackRecommendationShown,
  type ResultOffer,
} from "./resultRecommendation";
import "./game-results.css";

export function ResultRecommendationCard({
  offer,
  runId,
  href,
  variant,
  label,
  title,
  hint,
  art,
  onFollow,
  preview = false,
}: {
  offer: ResultOffer;
  runId?: string;
  href: string;
  variant: string;
  label: string;
  title: string;
  hint?: string;
  art: ReactNode;
  onFollow?: (event: MouseEvent<HTMLAnchorElement>) => void;
  preview?: boolean;
}) {
  const card = useRef<HTMLAnchorElement>(null);
  const { from, fromMode, target, scoreGroup, signed } = offer;
  useEffect(() => {
    const element = card.current;
    if (!element) return;
    return observeImpression(element, () => {
      element.dataset.visible = "";
      if (!preview && runId) trackRecommendationShown(offer, runId);
    });
  }, [from, fromMode, target, scoreGroup, signed, preview, runId]);

  return (
    <a
      ref={card}
      className={`result-next-card result-next-card--${variant}`}
      href={href}
      onClick={(event) => {
        if (preview) return;
        const sameTab = !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
        trackRecommendationClick(offer, runId, sameTab);
        if (sameTab) onFollow?.(event);
      }}
    >
      <span className="result-next-art" aria-hidden="true">{art}</span>
      <span className="result-next-copy">
        <span>{label}</span>
        <strong>{title}</strong>
        {hint && <span>{hint}</span>}
      </span>
      <svg
        className="result-next-arrow"
        viewBox="0 0 24 24"
        width="20"
        height="20"
        aria-hidden="true"
      >
        <path
          d="M5 12h14m-6-6 6 6-6 6"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </a>
  );
}

function RecommendationArt({ game }: { game: ResultTarget }) {
  return (
    <svg viewBox="0 0 36 36" width="32" height="32" fill="none">
      {game === "naglaz" && (
        <>
          <rect x="7" y="17" width="9" height="12" rx="2" fill="var(--mint)" />
          <rect x="20" y="7" width="9" height="22" rx="2" fill="var(--purple)" />
        </>
      )}
      {game === "colorfle" && (
        <>
          <rect
            x="5" y="11" width="14" height="17" rx="4"
            fill="var(--mint)" transform="rotate(-13 12 19)"
          />
          <rect
            x="17" y="9" width="14" height="17" rx="4"
            fill="var(--purple)" transform="rotate(13 24 17)"
          />
        </>
      )}
      {game === "circle" && (
        <>
          <circle cx="18" cy="18" r="12" stroke="var(--purple)" strokeWidth="3" />
          <circle cx="18" cy="18" r="2.5" fill="var(--mint)" />
        </>
      )}
      {game === "pressure" && (
        <>
          <rect x="6" y="9" width="24" height="21" rx="6" fill="var(--purple)" opacity=".25" />
          <rect x="6" y="6" width="24" height="21" rx="6" fill="var(--purple)" />
          <path
            d="M18 10l-5 7h5l-1 6 6-8h-5z"
            fill="var(--panel)"
          />
        </>
      )}
      {game === "geo" && (
        <>
          <path d="M18 32S7 21 7 14a11 11 0 0 1 22 0c0 7-11 18-11 18Z" fill="var(--mint)" />
          <circle cx="18" cy="14" r="4" fill="var(--panel)" />
        </>
      )}
      {game === "rotate" && (
        <>
          <path d="M5 18a13 13 0 1 1 15 13M5 18l-3-6m3 6 6-3" stroke="var(--mint)" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M14 13h5v6h6v5H14Z" fill="var(--purple)" />
        </>
      )}
      {game === "slide" && (
        <>
          <rect x="4" y="5" width="17" height="7" rx="2" fill="var(--mint)" />
          <rect x="4" y="15" width="20" height="7" rx="2" fill="var(--purple)" />
          <rect x="12" y="25" width="17" height="7" rx="2" fill="var(--mint)" />
          <path d="m28 15 4 3.5-4 3.5" stroke="var(--purple)" strokeWidth="2" />
        </>
      )}
      {game === "dispatch" && (
        <>
          <path d="M6 28V18h24V7m-12 11V7" stroke="var(--purple)" strokeWidth="3" strokeLinejoin="round" />
          <circle cx="6" cy="28" r="4" fill="var(--mint)" />
          <circle cx="18" cy="7" r="4" fill="var(--purple)" />
          <circle cx="30" cy="7" r="4" fill="var(--mint)" />
        </>
      )}
      {game === "malokto" && (
        <>
          <path d="M4 23q5-4 9 0t10 0 9 0M4 29q5-4 9 0t10 0 9 0" stroke="var(--mint)" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M13 9a5 5 0 1 1 8 4q-3 1-3 4" stroke="var(--purple)" strokeWidth="3" strokeLinecap="round" />
          <circle cx="18" cy="21" r="1.5" fill="var(--purple)" />
        </>
      )}
      {game === "flow" && (
        <>
          <path d="m15 19-9-5m9 10-10 3m17-11 1-10m1 14 8-2M19 26l4 6" stroke="var(--mint)" strokeWidth="2" strokeLinecap="round" />
          <circle cx="11" cy="25" r="6" fill="var(--purple)" />
          <circle cx="18" cy="18" r="4" fill="var(--mint)" />
          <circle cx="25" cy="11" r="6" fill="var(--purple)" />
        </>
      )}
      {game === "flash" && (
        <>
          {[0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => (
            <rect key={i} x={5 + 9 * (i % 3)} y={5 + 9 * Math.floor(i / 3)} width="7" height="7" rx="2"
              opacity={[1, 3, 4, 8].includes(i) ? 1 : .22} fill={i === 4 ? "var(--mint)" : "var(--purple)"} />
          ))}
        </>
      )}
      {game === "perception" && (
        <>
          <circle cx="18" cy="18" r="13" stroke="var(--mint)" strokeWidth="2" />
          <circle cx="18" cy="18" r="7" stroke="var(--mint)" strokeWidth="2" />
          <path d="M18 18 29 7" stroke="var(--purple)" strokeWidth="3" strokeLinecap="round" />
          <circle cx="18" cy="18" r="3" fill="var(--purple)" />
        </>
      )}
      {game === "line" && (
        <>
          <path
            d="M9 25V11h18v14"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <circle cx="9" cy="25" r="3.5" fill="currentColor" />
          <circle cx="9" cy="11" r="3.5" fill="currentColor" />
          <circle cx="27" cy="11" r="3.5" fill="currentColor" />
          <circle cx="27" cy="25" r="3.5" fill="currentColor" />
        </>
      )}
    </svg>
  );
}

type NextProps = {
  game: GameId;
  runId?: string;
  confirmed?: boolean;
  preview?: boolean;
  compact?: boolean;
  scoreGroup?: "zero" | "positive";
};

export default function NextGame(props: NextProps) {
  if (!hasResultRecommendation(props.game)) return null;
  return <Suggestion key={props.game + ":" + props.runId} {...props} game={props.game} />;
}

function Suggestion({
  game, runId, confirmed = true, preview = false, compact = false, scoreGroup,
}: NextProps & { game: ResultSource }) {
  const history = useContext(ResultHistory);
  // Do not swap an already visible card during a save, auth refresh or retry.
  const [offer] = useState<ResultOffer | null>(() => {
    const target = preview ? resultRecommendations[game] : chooseResultTarget(game, history.completed, history.signed);
    return target ? { from: game, target, scoreGroup, signed: history.signed } : null;
  });
  const route = !preview && confirmed && <RouteOffer runId={runId} />;
  if (!offer?.target) return route || null;
  const item = playCatalog[offer.target];
  return (
    <aside className="result-recommendation" aria-label="Следующая игра">
      <ResultRecommendationCard
        offer={offer}
        runId={runId}
        href={item.path}
        variant={offer.target}
        label="Следующая игра"
        title={item.name}
        hint={compact ? undefined : item.hint}
        art={<RecommendationArt game={offer.target} />}
        preview={preview}
      />
      {route}
    </aside>
  );
}
