import { useEffect, useState } from "react";
import { api } from "./account";
import { entryChannels, entryPages } from "./entrySource";
import {
  ROUTE_TARGET,
  returnDifference,
  type EntryRow,
  type RetentionData,
  type TestSnapshot,
} from "./retentionData";
import "./geo-report.css";
import "./retention-report.css";

const format = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });
const pct = (value: number, total: number) => (total ? format.format((100 * value) / total) + "%" : "—");
const delta = (x: number) => (x > 0 ? "+" : "") + format.format(x * 100);
const date = (s: string) =>
  new Date(s).toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow", day: "numeric", month: "long" });
function Fraction({ n, d }: { n: number; d: number }) {
  return d ? (
    <>
      {pct(n, d)}
      <small>
        {n} из {d}
      </small>
    </>
  ) : (
    <>—</>
  );
}

function TestResults({ test }: { test: TestSnapshot }) {
  const [a, b] = test.arms;
  const diff = returnDifference(a, b);
  const target = ROUTE_TARGET * 2;
  const final = test.final && a.mature >= ROUTE_TARGET && b.mature >= ROUTE_TARGET;
  const signed = diff && final && (diff.lower > 0 || diff.upper < 0);
  return (
    <>
      <h3>Вернулись в течение недели</h3>
      <div className="retention-arms">
        {test.arms.map((arm) => (
          <div key={arm.arm}>
            <span>{arm.arm === "A" ? "A · Без карточки" : "B · С карточкой"}</span>
            <strong>{pct(arm.returned, arm.mature)}</strong>
            <span>{arm.mature ? arm.returned + " из " + arm.mature : "Ждём полные 7 дней"}</span>
          </div>
        ))}
      </div>
      <div className="retention-target">
        <span>
          {test.final ? "Тест завершён" : test.stopped ? "Набор завершён" : "Набор с " + date(test.started)}
        </span>
        <b>
          {a.assigned + b.assigned} из {target}
        </b>
      </div>
      <progress max={target} value={a.assigned + b.assigned} aria-label="Набор участников" />
      <p>
        {diff && (
          <>
            Разница B − A <b>{delta(diff.delta)} п. п.</b> (95% интервал от {delta(diff.lower)} до{" "}
            {delta(diff.upper)} п. п.).{" "}
          </>
        )}
        {test.final
          ? !final
            ? "Набор завершён без полной выборки."
            : signed
              ? diff!.lower > 0
                ? "У группы B возврат выше."
                : "У группы A возврат выше."
              : "Убедительной разницы не видно."
          : "Вывод об эффекте сделаем после завершения наблюдения."}
      </p>
      <p>
        Учитываем всех новичков, даже если они сразу закрыли экран. Возврат — завершённая игра в один из
        следующих семи дней.{" "}
        {a.mature + b.mature < a.assigned + b.assigned && (
          <>Ещё под наблюдением — {a.assigned + b.assigned - a.mature - b.mature}.</>
        )}
      </p>
      <table aria-label="Сравнение вариантов приглашения">
        <thead>
          <tr>
            <th>После второй партии</th>
            <th>A</th>
            <th>B</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Распределены</th>
            {test.arms.map((t) => (
              <td key={t.arm}>{t.assigned}</td>
            ))}
          </tr>
          <tr>
            <th scope="row">Экран открыт</th>
            {test.arms.map((t) => (
              <td key={t.arm}>{t.results}</td>
            ))}
          </tr>
          <tr>
            <th scope="row">Карточка видна</th>
            <td>—</td>
            <td>{b.views}</td>
          </tr>
          <tr>
            <th scope="row">Нажали на карточку</th>
            <td>—</td>
            <td>{b.clicks}</td>
          </tr>
          <tr>
            <th scope="row">Начали или продолжили маршрут</th>
            {test.arms.map((t) => (
              <td key={t.arm}>
                <Fraction n={t.route_start} d={t.route_eligible} />
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row">Прошли маршрут</th>
            {test.arms.map((t) => (
              <td key={t.arm}>
                <Fraction n={t.route_finish} d={t.route_eligible} />
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row">Сбой на маршруте</th>
            {test.arms.map((t) => (
              <td key={t.arm}>{t.errors}</td>
            ))}
          </tr>
          <tr>
            <th scope="row">Сыграли ещё за 30 мин</th>
            {test.arms.map((t) => (
              <td key={t.arm}>
                <Fraction n={t.follow} d={t.follow_eligible} />
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row">Завершили рекомендованную игру за 30 мин</th>
            {test.arms.map((t) => (
              <td key={t.arm}>
                <Fraction n={t.suggestion_finished} d={t.suggestion_eligible} />
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row">Гости вошли за 30 мин</th>
            {test.arms.map((t) => (
              <td key={t.arm}>
                <Fraction n={t.logins} d={t.guests} />
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row">Вернулись на следующий день</th>
            {test.arms.map((t) => (
              <td key={t.arm}>
                <Fraction n={t.next_day} d={t.mature} />
              </td>
            ))}
          </tr>
        </tbody>
      </table>
      <p>
        Две партии в одном браузере за 30 минут в первый день. Маршрут считаем до полуночи среди тех, кто
        ещё не прошёл его при распределении. Рекомендация — обычная следующая игра на экране результата.
        Считаем её завершение любым путём.
      </p>
      <p>В возвратах учитываем браузер или привязанный аккаунт. Гонки в тест не входят.</p>
    </>
  );
}

function Sources({ rows }: { rows: EntryRow[] }) {
  const [by, setBy] = useState<"channel" | "landing" | "first">("channel");
  const total = rows.find((x) => x.dimension === "all");
  const labels = by === "channel" ? entryChannels : entryPages;
  if (!total?.total) return <p>Пока нет первых визитов с такими фильтрами.</p>;
  return (
    <>
      <div className="geo-report-stats">
        <div>
          Первые визиты<b>{total.new_visits}</b>
        </div>
        <div>
          Завершили игру<b>{total.finished}</b>
        </div>
        <div>
          Вернулись за неделю<b>{pct(total.returned, total.mature)}</b>
        </div>
      </div>
      <label className="retention-breakdown">
        Группировать по
        <select value={by} onChange={(e) => setBy(e.target.value as typeof by)}>
          <option value="channel">Источнику</option>
          <option value="landing">Странице входа</option>
          <option value="first">Первой завершённой игре</option>
        </select>
      </label>
      <table aria-label="Привлечение и возвраты">
        <thead>
          <tr>
            <th>{by === "channel" ? "Канал" : by === "landing" ? "Страница" : "Игра"}</th>
            <th>Финал</th>
            <th>Вход</th>
            <th>Возврат</th>
          </tr>
        </thead>
        <tbody>
          {rows
            .filter((x) => x.dimension === by && x.new_visits > 0)
            .sort((a, b) => b.new_visits - a.new_visits)
            .map((x) => (
              <tr key={x.key}>
                <th scope="row">
                  {(labels as Record<string, string>)[x.key] ?? x.key}
                  <small>{x.new_visits} всего</small>
                </th>
                <td>{x.finished}</td>
                <td>{x.signed}</td>
                <td>
                  <Fraction n={x.returned} d={x.mature} />
                </td>
              </tr>
            ))}
        </tbody>
      </table>
      <p>
        Считаем браузеры с первым зафиксированным входом на сайт и без прежних результатов. Финал — сыграли
        хотя бы раз. Вход — успешно вошли через Яндекс. Возврат — новая партия в дни 1–7 после первого
        финала. В знаменателе только игроки с полным окном.
      </p>
      <p>
        Без реферера — не видим источник перехода, например при входе из закладки. Фильтры относятся к
        первому посещению. Смена устройства может разделить историю.
      </p>
    </>
  );
}

function Daily({ rows }: { rows: RetentionData["daily"] }) {
  const quiz = rows.find((x) => x.game === "malokto");
  return (
    <>
      <table aria-label="Ежедневные игры">
        <thead>
          <tr>
            <th>Игра</th>
            <th>Старт</th>
            <th>Финал</th>
            <th>Доля</th>
          </tr>
        </thead>
        <tbody>
          {(["malokto", "perception"] as const).map((id) => {
            const row = rows.find((x) => x.game === id);
            return (
              <tr key={id}>
                <th scope="row">{entryPages[id]}</th>
                <td>{row?.starts ?? 0}</td>
                <td>{row?.finished ?? 0}</td>
                <td>{pct(row?.finished ?? 0, row?.starts ?? 0)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!!quiz?.stages[0]?.opened && (
        <p>
          Тайм-ауты на первом вопросе «Мало кто» — {quiz.stages[0].timeouts} из {quiz.stages[0].opened} (
          {pct(quiz.stages[0].timeouts, quiz.stages[0].opened)}).
        </p>
      )}
      {rows.map((game) => {
        const isQuiz = game.game === "malokto";
        const title = isQuiz ? "Мало кто" : "Приметь";
        return (
          <section key={game.game}>
            <h3>{title}</h3>
            <table aria-label={title + " по раундам"}>
              <thead>
                <tr>
                  <th>Раунд</th>
                  <th>Открыли</th>
                  <th>Ответили</th>
                  {isQuiz && <th>Время вышло</th>}
                </tr>
              </thead>
              <tbody>
                {game.stages.map((s, i) => (
                  <tr key={i}>
                    <th scope="row">{i + 1}</th>
                    <td>{s.opened}</td>
                    <td>{s.answered - s.timeouts}</td>
                    {isQuiz && <td>{s.timeouts}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        );
      })}
      <p>
        Считаем партии по данным сервера, включая постоянных игроков. В финал входят все пять раундов, в том
        числе с истёкшим временем. По каналам и экранам доступны только партии с известным первым визитом.
      </p>
    </>
  );
}

export default function RetentionReport() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState("test");
  const [filters, setFilters] = useState({ days: "28", channel: "all", viewport: "all" });
  const [report, setReport] = useState<RetentionData>();
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const reveal = () => {
      if (location.hash !== "#retention") return;
      setOpen(true);
      document.getElementById("retention")?.scrollIntoView();
    };
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, []);
  useEffect(() => {
    if (!open) return;
    let active = true;
    setError(false);
    setReport(undefined);
    void api<RetentionData>("/retention/report?" + new URLSearchParams(filters))
      .then((data) => {
        if (active) setReport(data);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [open, filters, revision]);
  return (
    <details
      className="community-panel geo-report retention-report"
      id="retention"
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        Источники и возвраты <span>Только для владельца</span>
      </summary>
      {open && (
        <>
          <div className="retention-tabs" role="group" aria-label="Раздел отчёта">
            {[
              ["test", "A/B маршрута"],
              ["source", "Источники"],
              ["daily", "Игры дня"],
            ].map(([value, label]) => (
              <button key={value} type="button" aria-pressed={tab === value} onClick={() => setTab(value)}>
                {label}
              </button>
            ))}
          </div>
          {tab !== "test" && (
            <div className="geo-report-filters">
              <label>
                Период
                <select
                  value={filters.days}
                  onChange={(e) => setFilters({ ...filters, days: e.target.value })}
                >
                  {[7, 28, 90].map((days) => (
                    <option key={days} value={days}>
                      За {days} дней
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Источник
                <select
                  value={filters.channel}
                  onChange={(e) => setFilters({ ...filters, channel: e.target.value })}
                >
                  <option value="all">Все источники</option>
                  {Object.entries(entryChannels).map(([v, label]) => (
                    <option key={v} value={v}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Экран
                <select
                  value={filters.viewport}
                  onChange={(e) => setFilters({ ...filters, viewport: e.target.value })}
                >
                  <option value="all">Все экраны</option>
                  <option value="compact">До 760 px</option>
                  <option value="wide">От 761 px</option>
                </select>
              </label>
            </div>
          )}
          {error ? (
            <p role="alert">Не удалось загрузить отчёт.</p>
          ) : !report ? (
            <p role="status">Загружаем данные…</p>
          ) : tab === "test" ? (
            <TestResults test={report.test} />
          ) : tab === "source" ? (
            <Sources rows={report.entries} />
          ) : (
            <Daily rows={report.daily} />
          )}
          <button
            className="text-button retention-refresh"
            type="button"
            disabled={!report && !error}
            onClick={() => setRevision((n) => n + 1)}
          >
            Обновить данные
          </button>
        </>
      )}
    </details>
  );
}
