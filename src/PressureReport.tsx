import { useState, useEffect } from "react";
import { api } from "./account";
import "./geo-report.css";

type Counts = Record<
  "views" | "clicks" | "confirmed" | "starts" | "completed" | "improved",
  number
>;
type Group = Counts & {
  zero: boolean;
  guest: boolean;
  mistake: string;
  mature: boolean;
};
type Outcome = {
  baseline: boolean;
  zero: boolean;
  total: number;
  saved: number;
  replayed: number;
};
type Report = { groups: Group[]; outcomes?: Outcome[] };
const names: Record<string, string> = {
  extra: "Лишнее нажатие",
  wait: "Нужно было ждать",
  timeout: "Вышло время",
  other: "Другая ошибка",
};
const pct = (n: number, d: number) =>
  d ? ((100 * n) / d).toFixed(1).replace(".", ",") + "%" : "—";
const count = (rows: Group[], field: keyof Counts) =>
  rows.reduce((n, r) => n + r[field], 0);

function Funnel({ rows, guest }: { rows: Group[]; guest: boolean }) {
  const views = count(rows, "views");
  const stages: Partial<Record<keyof Counts, string>> = {
    views: "Увидели результат",
    clicks: guest ? "Нажали «Войти и сыграть ещё»" : "Нажали «Сыграть ещё»",
    ...(guest ? { confirmed: "Вошли и сохранили результат" } : {}),
    starts: "Начали первый уровень",
    completed: "Завершили повтор",
    improved: "Набрали больше очков",
  };
  if (!views) return <p>Пока нет результатов с полным окном в 30 минут.</p>;
  return (
    <div className="geo-report-funnel">
      {Object.entries(stages).map(([field, label]) => {
        const n = count(rows, field as keyof Counts);
        return (
          <div key={field}>
            <span>{label}</span>
            <b>{n}</b>
            <span>{pct(n, views)}</span>
            <i style={{ width: `${(n * 100) / views}%` }} />
          </div>
        );
      })}
    </div>
  );
}

function Summary({
  report,
  guest,
  zero,
}: {
  report: Report;
  guest: boolean;
  zero: boolean;
}) {
  const all = report.groups.filter(
    (row) => row.guest === guest && row.zero === zero,
  );
  const recent = count(
    all.filter((row) => !row.mature),
    "views",
  );
  const rows = all.filter((row) => row.mature);
  const outcome =
    guest && report.outcomes?.find((x) => !x.baseline && x.zero === zero);
  const baseline =
    guest && report.outcomes?.find((x) => x.baseline && x.zero === zero);
  const reasons = [...new Set(rows.map((r) => r.mistake))];
  return (
    <>
      {outcome && (
        <>
          <h3>Все гостевые партии после обновления</h3>
          <div className="geo-report-stats">
            <div>
              <b>{outcome.total}</b>Завершили игру
            </div>
            <div>
              <b>{pct(outcome.saved, outcome.total)}</b>Сохранено в рейтинге ·{" "}
              {outcome.saved}
            </div>
            <div>
              <b>{pct(outcome.replayed, outcome.total)}</b>Доиграли ещё раз ·{" "}
              {outcome.replayed}
            </div>
          </div>
        </>
      )}
      {baseline && (
        <p>
          <b>До обновления, 29.11–26.12.2026</b>
          <br />
          Всего {baseline.total}. Сохранили {baseline.saved} (
          {pct(baseline.saved, baseline.total)}). Доиграли ещё раз{" "}
          {baseline.replayed} ({pct(baseline.replayed, baseline.total)}).
        </p>
      )}
      {(outcome || baseline) && (
        <p>
          Любой повтор «Жми» в том же браузере за 30 минут, включая партии без
          событий с кнопки.
        </p>
      )}
      <h3>Повтор с экрана результата</h3>
      <Funnel rows={rows} guest={guest} />
      {recent > 0 && <p>Ещё в пределах 30 минут · {recent}</p>}
      {zero && reasons.length > 0 && (
        <>
          <h3>После какой ошибки возвращаются</h3>
          <table>
            <thead>
              <tr>
                <th>Ошибка</th>
                <th>Экранов</th>
                <th>Доиграли</th>
              </tr>
            </thead>
            <tbody>
              {reasons.map((reason) => {
                const subset = rows.filter((r) => r.mistake === reason);
                const views = count(subset, "views"),
                  completed = count(subset, "completed");
                return (
                  <tr key={reason}>
                    <th scope="row">{names[reason]}</th>
                    <td>{views}</td>
                    <td>
                      {completed} · {pct(completed, views)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
      <p>
        Проценты от показов. Считаем первый повтор по кнопке за 30 минут. Вызовы
        и партии владельца исключены. Для сравнения с прежним экраном выбери
        «Гость» и «Все экраны».
      </p>
    </>
  );
}

export default function PressureReport() {
  const [open, setOpen] = useState(false);
  const [filters, setFilters] = useState({ days: "7", viewport: "all" });
  const [guest, setGuest] = useState(true),
    [zero, setZero] = useState(true);
  const [report, setReport] = useState<Report>();
  const [error, setError] = useState(false);
  useEffect(() => {
    function reveal() {
      if (location.hash !== "#pressure-diagnostics") return;
      setOpen(true);
      document.getElementById("pressure-diagnostics")?.scrollIntoView();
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
    void api<Report>("/pressure/report?" + new URLSearchParams(filters)).then(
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
  return (
    <details
      id="pressure-diagnostics"
      open={open}
      className="community-panel geo-report"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        «Жми» · Повторные партии <span>Только для владельца</span>
      </summary>
      {open && (
        <>
          <div className="geo-report-filters">
            <label>
              Период
              <select
                value={filters.days}
                onChange={(e) =>
                  setFilters({ ...filters, days: e.target.value })
                }
              >
                <option value="1">За сутки</option>
                <option value="7">За 7 дней</option>
                <option value="28">За 28 дней</option>
              </select>
            </label>
            <label>
              Экран
              <select
                value={filters.viewport}
                onChange={(e) =>
                  setFilters({ ...filters, viewport: e.target.value })
                }
              >
                <option value="all">Все экраны</option>
                <option value="compact">До 760 px</option>
                <option value="wide">От 761 px</option>
              </select>
            </label>
            <label>
              Игрок
              <select
                value={guest ? "guest" : "account"}
                onChange={(e) => setGuest(e.target.value === "guest")}
              >
                <option value="guest">Гость</option>
                <option value="account">Уже вошёл</option>
              </select>
            </label>
            <label>
              Результат
              <select
                value={zero ? "zero" : "positive"}
                onChange={(e) => setZero(e.target.value === "zero")}
              >
                <option value="zero">0 очков</option>
                <option value="positive">1 очко и больше</option>
              </select>
            </label>
          </div>
          <button
            className="text-button"
            type="button"
            onClick={() => setFilters({ ...filters })}
          >
            Обновить
          </button>
          {error ? (
            <p role="alert">Не удалось загрузить статистику.</p>
          ) : report ? (
            <Summary report={report} guest={guest} zero={zero} />
          ) : (
            <p role="status">Загружаем статистику…</p>
          )}
        </>
      )}
    </details>
  );
}
