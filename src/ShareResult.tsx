import { IconButton } from "./ui";
import { useEffect, useId, useRef, useState } from "react";
import { api, useAuth } from "./account";
import {
  CHALLENGE_GAMES,
  challengeInvitation,
  challengeScore,
  challengeTask,
  type PublicChallenge,
} from "./challenges";
import { reachGoal, SHARE_GOALS } from "./analytics";
import { trackFlowShareCreated } from "./flowAnalytics";
import ChallengeButton from "./ChallengeButton";
import "./challenge.css";

export default function ShareResult({
  runId,
  beforeCreate,
}: {
  runId?: string;
  beforeCreate?: () => Promise<void>;
}) {
  const { user, loading } = useAuth();
  const scope = `${user?.id ?? "guest"}:${runId}`;
  const [snapshot, setSnapshot] = useState<{
    scope: string;
    data: PublicChallenge;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [previewState, setPreviewState] = useState<
    "loading" | "ready" | "error"
  >("loading");
  const [message, setMessage] = useState("");
  const [manual, setManual] = useState<"message" | "link" | null>(null);
  const invitation = useRef<HTMLTextAreaElement>(null);
  const request = useRef(0),
    dialog = useRef<HTMLDialogElement>(null),
    link = useRef<HTMLInputElement>(null);
  const heading = useId();
  const data = !loading && snapshot?.scope === scope ? snapshot.data : null;
  useEffect(() => {
    request.current++;
    setSnapshot(null);
    setManual(null);
    setPreviewState("loading");
    setBusy(false);
    setMessage("");
    dialog.current?.close();
  }, [scope]);
  useEffect(
    () => () => {
      request.current++;
    },
    [],
  );
  useEffect(() => {
    if (!manual || !data || !dialog.current?.open) return;
    const field = manual === "link" ? link.current : invitation.current;
    field?.focus();
    field?.select();
  }, [manual, data, message]);
  if (!runId) return null;
  const slug =
    typeof window === "undefined"
      ? undefined
      : window.location.pathname.split("/").filter(Boolean).at(-1);
  const game =
    slug === "one-line"
      ? "line"
      : slug === "swarm"
        ? "flow"
        : (CHALLENGE_GAMES.find(code => code === slug) ?? "unknown");
  const native = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const entry = native ? "native" : "copy";
  const canCopy = typeof navigator !== "undefined" && typeof navigator.clipboard?.writeText === "function";
  const extra = { version: "score_v2", entry };
  function show() {
    if (!dialog.current?.open) dialog.current?.showModal();
  }
  function acknowledge(value: PublicChallenge, action: "link" | "message" | "native") {
    // No recipient, text or clipboard content is sent to the server.
    void api("/challenges/action", "POST", { token: value.token, action }).catch(() => undefined);
  }
  function copied(value: PublicChallenge, payload: "link" | "message", method: "manual" | "clipboard") {
    setMessage(payload === "link" ? "Ссылка скопирована" : "Приглашение скопировано. Вставь его в чат.");
    reachGoal(SHARE_GOALS.copied, { ...extra, game: value.game, mode: value.mode, method, payload });
    acknowledge(value, payload);
  }
  async function copy(value: PublicChallenge, payload: "link" | "message", current: number) {
    const urlOnly = payload === "link";
    try {
      await navigator.clipboard.writeText(urlOnly ? value.url : challengeInvitation(value) + "\n" + value.url);
      if (current === request.current) copied(value, payload, "clipboard");
    } catch {
      if (current !== request.current) return;
      reachGoal(SHARE_GOALS.error, { ...extra, game: value.game, stage: "copy", payload });
      setManual(payload);
      setMessage(urlOnly ? "Выделили ссылку — скопируй её вручную." : "Выделили приглашение. Скопируй его вручную.");
      show();
    }
  }
  async function share(value: PublicChallenge, current: number) {
    const payload = {
      title: `${value.gameName} · ${value.flow ? challengeTask(value) + " · " : ""}${challengeScore(value)}`,
      text: challengeInvitation(value),
      url: value.url,
    };
    const params = { ...extra, game: value.game, mode: value.mode, payload: "message" };
    try {
      if (navigator.canShare && !navigator.canShare(payload)) throw Error();
      await navigator.share(payload);
      if (current !== request.current) return;
      reachGoal(SHARE_GOALS.sent, params);
      acknowledge(value, "native");
      dialog.current?.close();
    } catch (e) {
      if (current !== request.current) return;
      if ((e as Error)?.name === "AbortError") {
        reachGoal(SHARE_GOALS.cancelled, params);
      } else {
        // If a slow request outlived the browser's user activation, the
        // dialog retries synchronously with a fresh gesture and the same URL.
        reachGoal(SHARE_GOALS.error, { ...params, stage: "share" });
        setMessage("Поделиться не получилось. Можно скопировать ссылку.");
        show();
      }
    }
  }
  async function create() {
    if (busy) return;
    const current = ++request.current;
    setBusy(true);
    setMessage("");
    setManual(null);
    if (!native) show();
    try {
      let value = data;
      if (!value) {
        if (beforeCreate) await beforeCreate();
        if (current !== request.current || (!native && !dialog.current?.open)) return;
        const prepared = await api<PublicChallenge & { fresh?: boolean }>("/challenges", "POST", {
          runId, format: "score_v2",
        });
        if (current !== request.current) return;
        setSnapshot({ scope, data: prepared });
        value = prepared;
        if (prepared.fresh !== false) {
          reachGoal(SHARE_GOALS.created, { ...extra, game: value.game, mode: value.mode });
          if (value.game === "flow")
            trackFlowShareCreated(runId!, value, {
              source: new URLSearchParams(window.location.search).has("challenge")
                ? "challenge"
                : value.flow?.kind === "daily" ? "daily" : "campaign",
              signed: !!user,
            });
        }
      }
      if (native) await share(value, current);
      else if (canCopy && dialog.current?.open) await copy(value, "message", current);
      else if (!canCopy) setManual("message");
    } catch {
      if (current === request.current && (native || dialog.current?.open)) {
        reachGoal(SHARE_GOALS.error, { ...extra, game, stage: "create" });
        setMessage("Не удалось подготовить ссылку. Попробуй ещё раз.");
        show();
      }
    } finally {
      if (current === request.current) setBusy(false);
    }
  }
  return (
    <>
      <div className="result-share">
        <ChallengeButton
          onClick={() => {
            if (busy) return;
            reachGoal(SHARE_GOALS.opened, { ...extra, game });
            void create();
          }}
          disabled={loading}
          aria-busy={busy}
          aria-describedby={heading + "-hint"}
        >
          Бросить вызов другу
        </ChallengeButton>
        {native && data && !busy ? (
          <button type="button" className="text-button share-more" id={heading + "-hint"}
            onClick={() => { setMessage(""); setManual(null); show(); }}>
            Ссылка и превью
          </button>
        ) : (
          <small className="share-hint" id={heading + "-hint"} aria-live="polite">
            {busy ? "Готовим приглашение…" : native || !canCopy ? "Друг увидит ник и результат" : "Скопируем текст и ссылку"}
          </small>
        )}
      </div>
      <dialog
        className="share-dialog ym-hide-content"
        ref={dialog}
        aria-labelledby={heading}
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
      >
        <div className="share-dialog-content">
          <div className="share-dialog-heading">
            <h2 id={heading}>
              {data?.flow ? challengeTask(data) + " · вызов другу" : "Вызов другу"}
            </h2>
            <IconButton
              className="share-close"
              aria-label="Закрыть приглашение"
              onClick={() => dialog.current?.close()}
            >
              ×
            </IconButton>
          </div>
          {data ? (
            <>
              <div
                className="share-preview-frame"
                aria-busy={previewState === "loading"}
              >
                {previewState !== "ready" && (
                  <p role="status">
                    {previewState === "error"
                      ? "Превью недоступно. Ссылкой всё равно можно поделиться."
                      : "Готовим превью…"}
                  </p>
                )}
                <img
                  onLoad={() => setPreviewState("ready")}
                  onError={() => setPreviewState("error")}
                  style={{ opacity: previewState === "ready" ? 1 : 0 }}
                  className="share-preview"
                  src={data.imageUrl}
                  width="1200"
                  height="630"
                  alt={`${data.gameName}: ${data.flow ? challengeTask(data) + ", " + data.flow.stars + " из 3 звёзд. " : ""}${challengeScore(data)}. Вызов другу.`}
                />
              </div>
              {manual === "message" ? (
                <textarea className="ui-input share-invite-text" aria-label="Приглашение для друга" rows={4}
                  ref={invitation} readOnly value={challengeInvitation(data) + "\n" + data.url}
                  onFocus={e => e.currentTarget.select()}
                  onCopy={e => {
                    const el = e.currentTarget;
                    if (el.selectionStart === 0 && el.selectionEnd === el.value.length) copied(data, "message", "manual");
                  }} />
              ) : <p className="share-invite-copy">{challengeInvitation(data)}</p>}
              <label className="sr-only" htmlFor={heading + "-url"}>Ссылка для друга</label>
              <input
                className="ui-input share-invite-link"
                id={heading + "-url"}
                ref={link}
                readOnly
                value={data.url}
                onFocus={e => e.currentTarget.select()}
                onCopy={e => {
                  const el = e.currentTarget;
                  if (el.selectionStart === 0 && el.selectionEnd === el.value.length) copied(data, "link", "manual");
                }}
              />
              <div className="share-actions">
                {native && (
                  <button type="button" className="primary" onClick={() => void share(data, request.current)} disabled={busy}>
                    Поделиться
                  </button>
                )}
                <button type="button" className={native ? "secondary-button" : "primary"}
                  onClick={() => void copy(data, "message", request.current)} disabled={busy}>
                  Скопировать с результатом
                </button>
                <button type="button" className="text-button" onClick={() => void copy(data, "link", request.current)} disabled={busy}>
                  Скопировать ссылку
                </button>
              </div>
              {message && <p className="share-status" role="status">{message}</p>}
              <p className="share-caption">
                {data.flow
                  ? "То же поле, отдельно от кампании и рейтинга. "
                  : data.isTodayDaily ? "У друга одна зачётная попытка за день. " : ""}
                По ссылке видны ник и результат.
              </p>
            </>
          ) : (
            <>
              {busy ? (
                <div className="share-preview-frame" aria-busy="true">
                  <p role="status">Готовим превью…</p>
                </div>
              ) : (
                <p>{message || "В приглашении будут твой ник и результат."}</p>
              )}
              {!busy && (
                <button
                  className="secondary-button"
                  onClick={() => void create()}
                >
                  Подготовить ссылку
                </button>
              )}
            </>
          )}
        </div>
      </dialog>
    </>
  );
}
