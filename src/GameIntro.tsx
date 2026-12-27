import {
  useGuestTrial,
  loginToPlay,
  type GameId,
} from "./account";
import { pressScoreWord } from "./pressure";
import { useAccountBest } from "./useAccountBest";
import type { ReactNode } from "react";

export type GameRecordData = {
  value: number;
  max?: number;
  unit?: string;
  modeLabel?: string;
  hint?: string;
  game?: GameId;
  mode?: string;
};
export function GameRecord({
  value,
  max,
  unit,
  modeLabel,
  hint,
  game,
  mode = "classic",
}: GameRecordData) {
  const account = useAccountBest(game, mode);
  const source = account.ready ? "В аккаунте" : "На устройстве";
  const shown = account.ready ? account.value : value;
  const hasRecord = account.ready ? account.exists : value > 0;
  const number = shown.toLocaleString("ru-RU", { maximumFractionDigits: 1 });
  const suffix = max ? `/ ${max}` : game === "pressure" ? pressScoreWord(shown) : unit;
  return (
    <div
      className="game-record"
      title={`${hint ?? "Лучший результат"}. ${source}. ${modeLabel ?? ""}`}
    >
      <span className="game-record-label">Твой рекорд</span>
      <div
        className="game-record-value"
        aria-label={
          hasRecord ? `${number} ${suffix ?? ""}` : "Пока нет рекорда"
        }
      >
        <strong>{hasRecord ? number : "—"}</strong>
        {hasRecord && suffix && <span>{suffix}</span>}
      </div>
      <small>{modeLabel ? `${source} · ${modeLabel}` : source}</small>
    </div>
  );
}
export function GameIntro({
  title,
  eyebrow,
  description,
  descriptionId,
  record,
  onRules,
  punctuation = ".",
  headingLevel = 1,
}: {
  title: string;
  eyebrow: string;
  description?: ReactNode;
  descriptionId?: string;
  record?: GameRecordData;
  onRules?: () => void;
  punctuation?: "." | "?";
  headingLevel?: 1 | 2 | 3 | 4;
}) {
  const Heading = `h${headingLevel}` as "h1" | "h2" | "h3" | "h4";
  return (
    <div className={`game-intro${record ? "" : " game-intro-no-record"}`}>
      <div className="game-intro-title">
        <p className="eyebrow">{eyebrow}</p>
        <Heading className="game-intro-heading">
          {title}
          <span className="brand-dot">{punctuation}</span>
        </Heading>
      </div>
      {record && <GameRecord {...record} />}
      {description && (
        <p id={descriptionId} className="game-intro-description">
          {description}
        </p>
      )}
      {onRules && (
        <button
          className="help-button game-intro-help"
          onClick={onRules}
          aria-label="Как играть"
        >
          <span className="game-intro-help-label">Как играть</span>
          <span className="question" aria-hidden="true">
            ?
          </span>
        </button>
      )}
    </div>
  );
}
export function GameStartAction({
  onStart,
  game,
  loading = false,
  loadingLabel = "Загружаем…",
  loginMode,
  continuing = false,
  caption,
  error,
}: {
  onStart: () => void;
  game?: GameId;
  loading?: boolean;
  loadingLabel?: string;
  loginMode?: import("./account").GameMode;
  continuing?: boolean;
  caption?: string;
  error?: string;
}) {
  const access = useGuestTrial(game);
  const checking = !!game && !access.user && access.loading;
  const checkFailed =
    !!game && !access.user && !access.ready && !access.loading;
  const blocked = !!game && access.blocked;
  return (
    <div className="game-start-action">
      <button
        className="primary"
        disabled={loading || checking}
        aria-busy={loading || checking}
        onClick={
          checkFailed
            ? () => void access.refresh()
            : blocked && game
              ? () => loginToPlay(game, access.trial?.id, loginMode ?? access.trial?.mode)
              : onStart
        }
      >
        {loading
          ? loadingLabel
          : checking
            ? "Проверяем доступ…"
            : checkFailed
              ? "Повторить проверку"
              : blocked
                ? "Войти и продолжить"
                : continuing || (game && access.resume)
                  ? "Продолжить партию"
                  : "Начать игру"}
        <span aria-hidden="true">→</span>
      </button>
      {error && (
        <p className="error" role="status">
          {error}
        </p>
      )}
      {game && !access.user && (blocked || access.resume) && (
        <p className="game-start-caption">
          {blocked
            ? "Первая партия уже сыграна."
            : "Продолжишь незавершённую партию. Режим сохранён."}
        </p>
      )}
      {game && !access.ready && !access.loading && (
        <p role="status">
          Не удалось проверить доступ. Проверь соединение и повтори.
        </p>
      )}
      {caption && <p className="game-start-caption">{caption}</p>}
    </div>
  );
}
