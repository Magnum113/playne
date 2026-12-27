import type { ShadeSession } from "./colorfle";
import { ColorPreview } from "./GamePreviews";

function FindShadePreview() {
  return (
    <svg className="size-preview" viewBox="0 0 420 190" aria-hidden="true">
      <g transform="rotate(-6 210 95)">
        {Array.from({ length: 9 }, (_, i) => (
          <rect
            key={i}
            x={132 + (i % 3) * 54}
            y={17 + Math.floor(i / 3) * 54}
            width="48"
            height="48"
            rx="11"
            fill={i === 5 ? "#80e1c4" : "#1d9e89"}
            className={i === 5 ? "preview-grid-target" : undefined}
          />
        ))}
        <path
          className="preview-grid-check"
          d="m252 95 8 8 16-17"
          fill="none"
          stroke="#084d42"
          strokeWidth="5"
          strokeLinecap="round"
          strokeLinejoin="round"
          pathLength="1"
        />
      </g>
      <g className="preview-grid-sparks" fill="var(--purple-soft)">
        <path d="M92 37q2 16 16 17-14 2-16 17-2-15-16-17 14-1 16-17Z" />
        <path d="M110 22q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9Z" />
        <path d="M318 48q2 13 14 15-12 1-14 15-2-14-14-15 12-2 14-15Z" />
      </g>
      <g transform="translate(304 124)">
        <path
          className="preview-grid-cursor"
          d="M0 0 5 41l10-11 10 16 8-5-10-16 15-4Z"
          stroke="#272439"
          strokeWidth="3.5"
          strokeLinejoin="round"
          fill="#fffdf8"
        />
      </g>
    </svg>
  );
}

// The generic game remembers the last mode. The two catalog links must always
// open different boards, even immediately after a grid game.
export function shadeCards(saved?: ShadeSession | null) {
  const gridBest = (saved?.mode === "grid" ? saved.stats : saved?.modeStats?.grid)?.best;
  return [
    {
      name: "Оттенок",
      label: "ЧУВСТВО ЦВЕТА",
      kind: "color",
      path: saved?.mode === "timed" ? "/colorfle/?mode=timed" : "/colorfle/?mode=classic",
      description: <>Подбери цвет по образцу.<br /> С таймером или без него.</>,
      Preview: ColorPreview,
      detail: "5 раундов · 500 очков",
    },
    {
      name: "Найди лишний",
      label: "ОТТЕНОК · НОВЫЙ РЕЖИМ",
      kind: "shade-grid",
      path: "/colorfle/?mode=grid",
      description: <>Одна клетка другого оттенка.<br /> Найдёшь её за 10 секунд?</>,
      Preview: FindShadePreview,
      detail: gridBest ? `Твой рекорд: ${gridBest} / 500` : "5 раундов · 500 очков",
    },
  ] as const;
}
