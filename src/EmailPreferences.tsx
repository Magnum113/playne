import EmailReport from "./EmailReport";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { TextField, FieldFeedback } from "./FormField";
import { api, useAuth } from "./account";
import { loginContext, loginHref, loginProblem, startLogin } from "./loginAnalytics";
import { getEmailAction } from "./emailNavigation";
import { emailSignupOrigin } from "./emailSignup";
import { trackEmailSignup } from "./emailSignupAnalytics";
import {
  EMAIL_CONSENT_VERSION,
  EMAIL_LABEL,
  EMAIL_DESCRIPTION,
  EMAIL_SETTINGS_UPDATED,
} from "./emailConsent";
export function EmailConsent({
  checked,
  onChange,
  dataConsent,
  onDataChange,
  brief = false,
}: {
  brief?: boolean;
  checked: boolean;
  onChange: (value: boolean) => void;
  dataConsent: boolean;
  onDataChange: (value: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="email-consent">
      <label htmlFor={id}>
        <input
          id={id}
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span>
          {brief ? "Получать письма" : EMAIL_LABEL}{" "}
          {!brief && <small>{EMAIL_DESCRIPTION}. </small>}
          <a
            href="/terms/#email-notifications"
            target="_blank"
            rel="noreferrer"
          >
            Условия
          </a>
        </span>
      </label>
      {checked && (
        <label htmlFor={id + "-data"}>
          <input
            id={id + "-data"}
            type="checkbox"
            checked={dataConsent}
            onChange={(e) => onDataChange(e.target.checked)}
          />
          <span>
            Согласен на{" "}
            <a href="/privacy/#email-consent" target="_blank" rel="noreferrer">
              обработку email
            </a>
            .
          </span>
        </label>
      )}
    </div>
  );
}
export function YandexLogin({
  returnPath,
  source = "account",
  game,
  children,
  disabled = false,
  showEmailConsent = true,
  briefConsent = false,
  onNavigate,
  signupSurface = "account_login",
}: {
  returnPath: string;
  source?: string;
  game?: string;
  children?: ReactNode;
  disabled?: boolean;
  showEmailConsent?: boolean;
  briefConsent?: boolean;
  onNavigate?: () => void;
  signupSurface?: "account_login" | "game_result" | "game_entry";
}) {
  const { emailSignupAvailable } = useAuth();
  const [checked, setChecked] = useState(false),
    [data, setData] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const locked = useRef(false);
  useEffect(() => {
    const restore = () => {
      locked.current = false;
      setBusy(false);
    };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);
  async function login() {
    if (locked.current || disabled) return;
    const optIn = showEmailConsent && checked && emailSignupAvailable;
    const surface = source === "footer" ? "footer" : signupSurface;
    const context = loginContext(surface,game);
    if (optIn && !data) {
      loginProblem("consent",context);
      setError("Подтверди обработку email или убери подписку.");
      return;
    }
    if (navigator.onLine === false) {
      loginProblem("offline",context);
      setError("Нет соединения. Проверь интернет и повтори вход.");
      return;
    }
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      if (optIn) {
        const signupOrigin = emailSignupOrigin(signupSurface);
        trackEmailSignup("requested", signupOrigin);
        const result = await api("/auth/yandex/start", "POST", {
          return: returnPath, ...context, emailOptIn: true,
          consentVersion: EMAIL_CONSENT_VERSION, dataConsent: true, signupOrigin,
        });
        startLogin(surface,game,true);
        onNavigate?.();
        window.location.assign(result.url);
      } else {
        const href = loginHref(returnPath, startLogin(surface,game));
        onNavigate?.();
        window.location.assign(href);
      }
    } catch (e) {
      const limited = (e as {status?:number})?.status === 429;
      loginProblem(limited ? "limited" : "start_failed",context);
      setError(limited ? "Слишком много попыток. Попробуй через минуту."
        : "Не удалось открыть Яндекс. Попробуй ещё раз." + (optIn ? " Можно войти без подписки." : ""));
      locked.current = false;
      setBusy(false);
    }
  }
  const consent = showEmailConsent && emailSignupAvailable && (
    <EmailConsent
      brief={briefConsent}
      checked={checked}
      onChange={value => { setError(""); setChecked(value); }}
      dataConsent={data}
      onDataChange={value => { setError(""); setData(value); }}
    />
  );
  return (
    <div className="email-login">
      {!briefConsent && consent}
      <button
        type="button"
        className="primary yandex-login"
        disabled={disabled || busy}
        aria-busy={busy}
        onClick={() => void login()}
      >
        {busy
          ? "Открываем Яндекс…"
          : (children ?? (
              <>
                <span className="yandex-letter" aria-hidden="true">
                  Я
                </span>{" "}
                Войти через Яндекс
              </>
            ))}
      </button>
      {briefConsent && consent}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
export function EmailAction() {
  const action = getEmailAction();
  const kind =
    action?.kind ??
    (typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("mail")
      : null);
  const [busy, setBusy] = useState(false),
    [done, setDone] = useState(false),
    [error, setError] = useState("");
  if (kind !== "confirm" && kind !== "unsubscribe") return null;
  async function submit() {
    if (!action) return;
    setBusy(true);
    setError("");
    try {
      const result = await api("/email/" + action.kind, "POST", { token: action.token });
      if (action.kind === "confirm") trackEmailSignup("activated", result.emailSignup);
      setDone(true);
      window.dispatchEvent(new Event(EMAIL_SETTINGS_UPDATED));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="community-panel email-action"
      aria-labelledby="email-action-title"
    >
      <h2 id="email-action-title">
        {done
          ? kind === "confirm"
            ? "Письма подключены"
            : "Письма отключены"
          : kind === "confirm"
            ? "Подтвердить подписку?"
            : "Отключить письма?"}
      </h2>
      <p>
        {done
          ? kind === "confirm"
            ? "Новые игры, напоминания и результаты."
            : "Письма Playne больше не будут приходить."
          : kind === "confirm"
            ? "Письма Playne. Не чаще одного письма за 24 часа и трёх за 7 дней."
            : "Ты больше не будешь получать письма Playne."}
      </p>
      {!done &&
        (action ? (
          <button
            type="button"
            className="primary"
            disabled={busy}
            aria-busy={busy}
            onClick={() => void submit()}
          >
            {busy
              ? "Сохраняем…"
              : kind === "confirm"
                ? "Подтвердить подписку"
                : "Отключить письма"}
          </button>
        ) : (
          <p role="status">
            Ссылка устарела. Открой письмо ещё раз или измени подписку в
            кабинете.
          </p>
        ))}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {done && <a href="/">Выбрать игру →</a>}
    </section>
  );
}
type ReminderSettings = {
  enabled: boolean;
  days: number[];
  time: string;
  timezone: string;
};
type Settings = {
  reportAvailable?: boolean;
  available: boolean;
  yandexAvailable: boolean;
  yandexEmail?: string;
  email: string;
  enabled: boolean;
  pending: boolean;
  verified: boolean;
  purpose?: "rank" | "general" | null;
  reminders?: ReminderSettings;
};
const defaultReminders: ReminderSettings = {
  enabled: true,
  days: [1, 3, 5],
  time: "19:00",
  timezone: "Europe/Moscow",
};
export function EmailPreferences({ compact = false }: { compact?: boolean }) {
  const [settings, setSettings] = useState<Settings | null>(null),
    [address, setAddress] = useState(""),
    [checked, setChecked] = useState(false),
    [data, setData] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [addressError, setAddressError] = useState(""),
    [message, setMessage] = useState("");
  const [reminders, setReminders] =
    useState<ReminderSettings>(defaultReminders);
  const id = useId();
  const addressInput = useRef<HTMLInputElement>(null);
  const saving = useRef(false);
  const request = useRef(0);
  function apply(s: Settings) {
    setSettings(s);
    setAddress(s.email);
    setReminders(s.reminders ?? defaultReminders);
  }
  useEffect(() => {
    if (!compact && window.location.hash === "#email-settings")
      document
        .getElementById("email-settings")
        ?.scrollIntoView({ block: "start" });
    let active = true;
    const refresh = () => {
      if (saving.current) return;
      const current = ++request.current;
      void api("/email/settings")
        .then((s) => {
          if (active && current === request.current) apply(s);
        })
        .catch((e) => {
          if (active && current === request.current) setError(e.message);
        });
    };
    refresh();
    window.addEventListener(EMAIL_SETTINGS_UPDATED, refresh);
    return () => {
      active = false;
      window.removeEventListener(EMAIL_SETTINGS_UPDATED, refresh);
    };
  }, []);
  async function save(enabled: boolean) {
    if (busy || saving.current) return;
    setAddressError("");
    if (
      enabled &&
      addressInput.current &&
      !addressInput.current.validity.valid
    ) {
      setAddressError(
        address.trim()
          ? "Введи корректный email, например name@example.ru."
          : "Введи электронную почту.",
      );
      addressInput.current.focus();
      return;
    }
    if (enabled && (!checked || !data)) {
      setError("Подтверди согласие на письма и обработку email.");
      return;
    }
    saving.current = true;
    request.current++;
    setBusy(true);
    setError("");
    setMessage("");
    const signupOrigin = enabled ? emailSignupOrigin("account_settings") : null;
    if (signupOrigin) trackEmailSignup("requested", signupOrigin);
    try {
      const s = await api(
        "/email/settings",
        "POST",
        enabled
          ? {
              enabled: true,
              email: address,
              consentVersion: EMAIL_CONSENT_VERSION,
              dataConsent: data,
              signupOrigin,
            }
          : { enabled: false },
      );
      if (enabled) trackEmailSignup("activated", s.emailSignup);
      apply(s);
      window.dispatchEvent(new Event(EMAIL_SETTINGS_UPDATED));
      setChecked(false);
      setData(false);
      setMessage(
        enabled
          ? s.enabled
            ? "Письма подключены."
            : "Отправим письмо с подтверждением. Проверь почту."
          : "Письма отключены.",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  async function saveReminders(e: React.FormEvent) {
    e.preventDefault();
    if (busy || saving.current) return;
    if (!reminders.days.length) {
      setError("Выбери хотя бы один день.");
      return;
    }
    saving.current = true;
    request.current++;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      apply(
        await api("/email/reminders", "POST", {
          enabled: reminders.enabled,
          days: reminders.days,
          time: reminders.time,
        }),
      );
      setMessage("Напоминания настроены.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  if (compact && message) return <p role="status">{message}</p>;
  if (
    compact &&
    (!settings ||
      !settings.available ||
      (settings.purpose === "general" &&
        (settings.enabled || settings.pending)))
  )
    return null;
  const general = settings?.purpose === "general";
  return (
    <section
      className="community-panel email-settings"
      id={compact ? undefined : "email-settings"}
      aria-labelledby={id + "-title"}
    >
      <h2 id={id + "-title"}>{EMAIL_LABEL}</h2>
      <p>{EMAIL_DESCRIPTION}. До 3 писем в неделю.</p>
      {!settings ? (
        <p role="status">{error || "Загружаем настройки…"}</p>
      ) : (
        <>
          <p role="status">
            {settings.enabled
              ? general ? "Новости и уведомления о рейтинге включены." : "Уведомления о рейтинге включены."
              : settings.pending
                ? settings.email
                  ? "Подтверди адрес по ссылке в письме."
                  : "Яндекс не передал адрес. Укажи почту ниже."
                : "Подписка выключена."}
          </p>
          {settings.enabled && !general && (
            <p>
              Новости игр и напоминания выключены. Их можно подключить отдельно ниже.
            </p>
          )}
          {!settings.available ? (
            <p role="status">Письма пока недоступны. Попробуй позже.</p>
          ) : (
            <form
              noValidate
              aria-busy={busy}
              className="email-settings-form"
              onSubmit={(e) => {
                e.preventDefault();
                void save(true);
              }}
            >
              <TextField
                id={id}
                label="Электронная почта"
                inputRef={addressInput}
                className="ym-hide-content ym-disable-keys"
                type="email"
                autoComplete="email"
                value={address}
                onChange={(e) => {
                  setAddress(e.target.value);
                  setAddressError("");
                  setError("");
                  setMessage("");
                }}
                required
                maxLength={254}
                disabled={busy}
                error={addressError}
                hint={
                  settings.yandexEmail &&
                  address.trim().toLowerCase() === settings.yandexEmail
                    ? "Адрес из Яндекса. Подтверждать не нужно."
                    : undefined
                }
              />
              {(!settings.enabled ||
                !general ||
                address.trim().toLowerCase() !== settings.email) && (
                <>
                  <EmailConsent
                    brief
                    checked={checked}
                    onChange={setChecked}
                    dataConsent={data}
                    onDataChange={setData}
                  />
                  <button
                    className={compact ? "secondary-button" : "primary"}
                    disabled={busy || !checked || !data}
                    aria-busy={busy}
                  >
                    {busy
                      ? "Сохраняем…"
                      : settings.pending &&
                          address.trim().toLowerCase() !== settings.yandexEmail
                        ? "Отправить подтверждение ещё раз"
                        : settings.enabled && !general ? "Подключить новости и напоминания" : "Подключить письма"}
                  </button>
                </>
              )}
            </form>
          )}
          {!compact && general && settings.enabled && (
            <form
              onSubmit={saveReminders}
              className="email-reminders-form"
              aria-busy={busy}
            >
              <h3>Напоминания</h3>
              <label className="email-reminder-toggle">
                <input
                  type="checkbox"
                  checked={reminders.enabled}
                  disabled={busy}
                  onChange={(e) =>
                    setReminders({ ...reminders, enabled: e.target.checked })
                  }
                />
                Напоминать об играх и заморозке серии
              </label>
              <p>Напомним об играх в один из выбранных дней, максимум раз в неделю.
                После двух писем без переходов сделаем паузу на четыре недели.</p>
              <p>О заморозке серии напишем отдельно, не чаще раза в неделю.</p>
              <fieldset disabled={busy}>
                <legend>В какие дни удобно получить письмо</legend>
                <div className="email-day-options">
                  {["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].map(
                    (day, index) => (
                      <label key={day}>
                        <input
                          type="checkbox"
                          checked={reminders.days.includes(index + 1)}
                          onChange={(e) =>
                            setReminders({
                              ...reminders,
                              days: e.target.checked
                                ? [...reminders.days, index + 1].sort()
                                : reminders.days.filter(
                                    (value) => value !== index + 1,
                                  ),
                            })
                          }
                        />
                        <span>{day}</span>
                      </label>
                    ),
                  )}
                </div>
              </fieldset>
              <TextField
                id={id + "-time"}
                label="Время по Москве"
                type="time"
                min="10:00"
                max="20:59"
                step="60"
                required
                value={reminders.time}
                disabled={busy}
                onChange={(e) =>
                  setReminders({ ...reminders, time: e.target.value })
                }
              />
              <p>Выбери время с 10:00 до 20:59.</p>
              <button
                className="secondary-button"
                disabled={busy || !reminders.days.length}
                aria-busy={busy}
              >
                Сохранить напоминания
              </button>
            </form>
          )}
          {!compact && (settings.enabled || settings.pending) && (
            <button
              type="button"
              className="text-button"
              disabled={busy}
              aria-busy={busy}
              onClick={() => void save(false)}
            >
              Отключить письма
            </button>
          )}
        </>
      )}
      {settings?.reportAvailable && !compact && <EmailReport />}
      <FieldFeedback message={message} error={settings ? error : undefined} />
    </section>
  );
}
