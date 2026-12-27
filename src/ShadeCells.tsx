import { useState, type KeyboardEvent } from "react";
import "./shade-grid.css";

function moveFocus(event: KeyboardEvent<HTMLButtonElement>, side: number, position: number) {
  const key = event.key;
  if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(key)) return;
  event.preventDefault();
  const col = position % side;
  const next =
    key === "Home"
      ? 0
      : key === "End"
        ? side * side - 1
        : key === "ArrowLeft"
          ? position - (col === 0 ? 0 : 1)
          : key === "ArrowRight"
            ? position + (col === side - 1 ? 0 : 1)
            : position + (key === "ArrowUp" ? -side : side);
  const target = event.currentTarget.parentElement?.children[next] as HTMLButtonElement | undefined;
  target?.focus({ preventScroll: true });
}

export function ShadeCells({
  cells,
  side,
  locked,
  correctIndex,
  choice,
  onPick,
}: {
  cells?: string[];
  side: number;
  locked: boolean;
  correctIndex?: number;
  choice?: number | null;
  onPick: (index: number, input: "pointer" | "keyboard") => void;
}) {
  return (
    <>
      {cells?.map((color, i) => {
        const correct = correctIndex === i;
        const picked = i === choice;
        const mark = correct ? "✓" : picked && correctIndex !== undefined ? "×" : "";
        return (
          <button
            key={i}
            type="button"
            aria-label={`Ряд ${Math.floor(i / side) + 1}, столбец ${(i % side) + 1}${correct ? ", верный оттенок" : picked ? ", твой выбор" : ""}`}
            aria-disabled={locked}
            className={"shade-grid-cell" + (picked ? " picked" : "") + (correct ? " right" : "")}
            style={{ backgroundColor: color }}
            onKeyDown={(e) => moveFocus(e, side, i)}
            onClick={(e) => !locked && onPick(i, e.detail ? "pointer" : "keyboard")}
          >
            {mark && <span aria-hidden="true">{mark}</span>}
          </button>
        );
      })}
    </>
  );
}

// Deterministic examples for server-rendered guides and the design system.
// No clock, session, goal or request to the game API.
const samples = [
  ["#735ac3", "#9d83eb", 5],
  ["#429688", "#307969", 1],
  ["#cd7943", "#e38a4a", 6],
] as const;

export function ShadeGridExample() {
  const [sample, setSample] = useState(0);
  const [choice, setChoice] = useState<number>();
  const [base, different, target] = samples[sample];
  const answered = choice !== undefined;
  return (
    <div className="shade-grid-example">
      <div className="shade-grid-board" role="group" aria-label="Пример поля, три на три">
        <ShadeCells
          side={3}
          cells={Array.from({ length: 9 }, (_, i) => (i === target ? different : base))}
          locked={answered}
          choice={choice}
          correctIndex={answered ? target : undefined}
          onPick={setChoice}
        />
      </div>
      <div>
        <strong role="status">
          {!answered
            ? "Какая клетка отличается?"
            : choice === target
              ? "Верно! Это другой оттенок."
              : "Верную клетку отмечает галочка."}
        </strong>
        <button
          type="button"
          className="text-button"
          onClick={() => {
            setChoice(undefined);
            setSample((i) => (i + 1) % samples.length);
          }}
        >
          Другой пример
        </button>
      </div>
    </div>
  );
}
