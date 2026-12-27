import { useState, useEffect } from "react";
import { api, gameNames } from "./account";
import "./geo-report.css";

type Values = Record<
  | "starts"
  | "returns"
  | "signed"
  | "confirmed"
  | "absent"
  | "created"
  | "published"
  | "private"
  | "missing"
  | "requested",
  number
>;
type Group = Values & { game: string; surface: string; issue: string | null };
type Report = { groups: Group[]; unmatched: { reason: string; n: number }[] };
const names: Record<string, string> = {
  ...gameNames,
  home: "Главная",
  account: "Кабинет",
  leaderboard: "Рейтинг",
  race: "Ралли",
  game_entry: "Старт игры",
  game_result: "Результат",
  mode_card: "Смена режима",
  footer: "Футер",
  account_login: "Вход",
  legacy: "Без метки",
};
const issues: Record<string, string> = {
  expired: "Истекли 10 минут",
  cancelled: "Доступ отклонён",
  provider: "Ошибка Яндекса",
  missing_code: "Нет кода входа",
  token: "Обмен кода",
  token_timeout: "Таймаут обмена кода",
  token_refused: "Код отклонён",
  token_unavailable: "Обмен кода недоступен",
  profile: "Не удалось проверить профиль",
  profile_timeout: "Таймаут профиля",
  profile_unavailable: "Профиль недоступен",
  profile_refused: "Доступ к профилю отклонён",
  session: "Создание сессии",
  results: "Привязка партий",
  invalid_state: "Некорректная ссылка",
  browser_changed: "Другой браузер или потеря cookie",
  unknown_state: "Неизвестная или повторная ссылка",
};
const percent = (n: number, total: number) =>
  total ? ((100 * n) / total).toFixed(1).replace(".", ",") + "%" : "—";

function LoginStats({ groups, unmatched }: Report) {
  const count = (key: keyof Values) => groups.reduce((n, g) => n + g[key], 0);
  const screens = new Map<
    string,
    { starts: number; returns: number; confirmed: number }
  >();
  const problems = new Map<string, number>();
  for (const g of groups) {
    const name = [...new Set([names[g.game], names[g.surface]])]
      .filter(Boolean)
      .join(" · ");
    const row = screens.get(name) || { starts: 0, returns: 0, confirmed: 0 };
    for (const key of ["starts", "returns", "confirmed"] as const)
      row[key] += g[key];
    screens.set(name, row);
    if (g.issue) problems.set(g.issue, (problems.get(g.issue) || 0) + g.starts);
  }
  const starts = count("starts"),
    returned = count("returns"),
    signed = count("signed");
  const stages = [
    ["Начали вход", starts],
    ["Вернулись с Яндекса", returned],
    ["Создана сессия", signed],
    ["Сайт проверил сессию", count("confirmed")],
  ] as const;
  return (
    <>
      {starts ? (
        <>
          <h3>Путь входа</h3>
          <div className="geo-report-funnel">
            {stages.map(([label, n]) => (
              <div key={label}>
                <span>{label}</span>
                <b>{n}</b>
                <span>{percent(n, starts)}</span>
                <i style={{ width: (100 * n) / starts + "%" }} />
              </div>
            ))}
          </div>
          <p>
            Одна попытка — одна выданная ссылка. Доли от всех попыток. Новых
            аккаунтов — {count("created")}.
          </p>
          <div className="geo-report-stats">
            <div>
              <b>{count("absent")}</b>Нет возврата за 10 мин
            </div>
            <div>
              <b>{starts - returned - count("absent")}</b>Ждём возврата
            </div>
            <div>
              <b>{signed - count("confirmed")}</b>Сессия ещё не проверена
            </div>
          </div>
          <h3>Сохранение результата</h3>
          <p>
            Входов с выбранной партией — {count("requested")}. Из них после
            входа в рейтинге — {count("published")}, только в профиле —{" "}
            {count("private")}, сохранение не подтверждено — {count("missing")}.
          </p>
          <h3>Откуда входят</h3>
          <table>
            <thead>
              <tr>
                <th>Экран</th>
                <th>Старт</th>
                <th>Возврат</th>
                <th>Вошли</th>
              </tr>
            </thead>
            <tbody>
              {[...screens]
                .sort((a, b) => b[1].starts - a[1].starts)
                .map(([name, r]) => (
                  <tr key={name}>
                    <th scope="row">{name}</th>
                    <td>{r.starts}</td>
                    <td>{r.returns}</td>
                    <td>
                      {r.confirmed}
                      <br />
                      {percent(r.confirmed, r.starts)}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
          <h3>Ошибки и отмены после возврата</h3>
          {problems.size ? (
            [...problems].map(([key, n]) => (
              <div className="geo-report-row" key={key}>
                <strong>
                  {issues[key] || "Другая ошибка"}
                  <b>{n}</b>
                </strong>
              </div>
            ))
          ) : (
            <p>Пока нет.</p>
          )}
        </>
      ) : (
        <p>За этот период по выбранным фильтрам попыток пока нет.</p>
      )}
      {unmatched.length > 0 && (
        <>
          <h3>Возвраты без привязки</h3>
          <p>
            Все устройства и подписки за выбранные календарные дни. Не входят в
            расчёт конверсии.
          </p>
          {unmatched.map((r) => (
            <div className="geo-report-row" key={r.reason}>
              <strong>
                {issues[r.reason]}
                <b>{r.n}</b>
              </strong>
            </div>
          ))}
        </>
      )}
      <p>
        Без возврата нельзя определить, что произошло на стороне Яндекса.
        Статистика хранится 35 дней.
      </p>
    </>
  );
}

export default function LoginReport() {
  const [open, setOpen] = useState(false);
  const [filters, setFilters] = useState({
    days: "7",
    viewport: "all",
    optIn: "all",
  });
  const [report, setReport] = useState<Report>();
  const [error, setError] = useState(false);
  useEffect(() => {
    function reveal() {
      if (location.hash !== "#login-diagnostics") return;
      setOpen(true);
      document.getElementById("login-diagnostics")?.scrollIntoView();
    }
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, []);
  useEffect(() => {
    if (!open) return;
    let active = true;
    setError(false);
    setReport(undefined);
    void api<Report>("/auth/report?" + new URLSearchParams(filters)).then(
      (data) => {
        if (active) setReport(data);
      },
      () => {
        if (active) setError(true);
      },
    );
    return () => {
      active = false;
    };
  }, [filters, open]);
  function filter(
    key: keyof typeof filters,
    label: string,
    choices: Record<string, string>,
  ) {
    return (
      <label>
        {label}
        <select
          value={filters[key]}
          onChange={(e) => setFilters({ ...filters, [key]: e.target.value })}
        >
          {Object.entries(choices).map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <details
      id="login-diagnostics"
      open={open}
      className="community-panel geo-report"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        Вход через Яндекс <span>Только для владельца</span>
      </summary>
      {open && (
        <>
          <div className="geo-report-filters">
            {filter("days", "Период", {
              "1": "За сутки",
              "7": "За 7 дней",
              "28": "За 28 дней",
            })}
            {filter("viewport", "Экран", {
              all: "Все",
              compact: "Узкий",
              wide: "Широкий",
              unknown: "Без данных",
            })}
            {filter("optIn", "Подписка", {
              all: "Все попытки",
              yes: "С подпиской",
              no: "Без подписки",
            })}
          </div>
          <button
            type="button"
            className="text-button"
            onClick={() => setFilters({ ...filters })}
          >
            Обновить
          </button>
          {error ? (
            <p role="alert">Не удалось загрузить статистику.</p>
          ) : report ? (
            <LoginStats {...report} />
          ) : (
            <p role="status">Загружаем статистику…</p>
          )}
        </>
      )}
    </details>
  );
}
