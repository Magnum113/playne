import { useEffect, useState } from "react";
import { api } from "./account";
import { METRIKA_COUNTER_ID } from "./analytics";
import { shadeModeName } from "./colorfle";
import { entryChannels, entryPages } from "./entrySource";
import {
  ROUTE_TARGET,
  returnDifference,
  type EntryRow,
  type HomeFunnelStats,
  type RaceHomeStats,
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
        Две партии в одном браузере за 30 минут в первый день. Маршрут считаем до полуночи среди тех, кто ещё
        не прошёл его при распределении. Рекомендация — обычная следующая игра на экране результата. Считаем
        её завершение любым путём.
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
        хотя бы раз. Вход — успешно вошли через Яндекс. Возврат — новая партия в дни 1–7 после первого финала.
        В знаменателе только игроки с полным окном.
      </p>
      <p>
        Без реферера — не видим источник перехода, например при входе из закладки. Фильтры относятся к первому
        посещению. Смена устройства может разделить историю.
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

const gameLabel = (key: string) => entryPages[key as keyof typeof entryPages] ?? key;

function Invitations({ rows, baseline }: {
  rows: RetentionData["invites"];
  baseline: RetentionData["inviteBaseline"];
}) {
  const sum = (field: Exclude<keyof (typeof rows)[number], "game">) =>
    rows.reduce((total, row) => total + row[field], 0);
  const mature = sum("mature");
  const pending = sum("comparable") - mature;
  const finished = sum("finished_week");
  const comparison = baseline && (
    <>
      <h3>Друг закончил за 7 дней</h3>
      <div className="retention-arms">
        <div>
          <span>До обновления</span>
          <strong>{pct(baseline.finished, baseline.links)}</strong>
          <span>{baseline.finished} из {baseline.links} ссылок</span>
        </div>
        <div>
          <span>После обновления</span>
          <strong>{pct(finished, mature)}</strong>
          <span>{mature ? finished + " из " + mature + " ссылок" : "Ждём полные 7 дней"}</span>
        </div>
      </div>
      <p>
        В обоих периодах учитываем новые ссылки на «Где я?», «На глаз», «Оттенок», «Жми» и «Круг».
        Берём первый финал друга за неделю, даже если он прошёл игру со второй попытки.{" "}
        {pending > 0 && <>Ещё под наблюдением — {pending}. </>}
        До обновления — с {date(baseline.from)} по {date(baseline.to)} 2026 года.
      </p>
    </>
  );
  if (!rows.length) return <>{comparison}<p>Пока нет новых вызовов с этими фильтрами.</p></>;
  return (
    <>
      <div className="geo-report-stats">
        <div>
          Приглашения<b>{sum("links")}</b>
        </div>
        <div>
          Друг начал<b>{pct(sum("started"), sum("links"))}</b>
        </div>
        <div>
          Друг закончил<b>{pct(sum("finished"), sum("links"))}</b>
        </div>
      </div>
      <table aria-label="Конверсия приглашений по играм">
        <thead>
          <tr>
            <th>Игра</th>
            <th>Копия</th>
            <th>Меню</th>
            <th>Старт</th>
            <th>Финал</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((x) => (
            <tr key={x.game}>
              <th scope="row">
                {gameLabel(x.game)}
                <small>{x.links} всего</small>
              </th>
              <td>{x.copied}</td>
              <td>{x.shared}</td>
              <td>{x.started}</td>
              <td>{x.finished}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        С текстом скопировано {sum("messages")} из {sum("copied")}. Меню — успешная передача в системное меню.
        Доставку сообщения браузер не подтверждает.
      </p>
      <p>
        Первый финал на Playne по вызову — <strong>{sum("first_finishes")}</strong>. Проверяем историю
        браузера и известного аккаунта. Возобновлённые партии сюда не входят.
      </p>
      {!!sum("daily") && (
        <p>
          В играх дня приняли {sum("daily")} приглашений. Из них с продолжением партии — {sum("resumed")}.
        </p>
      )}
      <p>
        Считаем активные ссылки по первому использованию новой кнопки. Каждая ссылка учитывается один раз в
        каждом столбце. Источник и экран относятся к отправителю. Собственные ответы исключены. В
        «Рое» сервер фиксирует прохождение при сохранении результата.
      </p>
      {comparison}
    </>
  );
}

function SearchTraffic({
  rows,
  days,
  engine,
}: {
  rows: RetentionData["search"];
  days: number;
  engine: string;
}) {
  const day = (offset: number) =>
    new Date(Date.now() - 86400000 * offset).toLocaleDateString("sv-SE", { timeZone: "Europe/Moscow" });
  const phrases = new URLSearchParams({
    id: String(METRIKA_COUNTER_ID),
    period: day(days - 1) + ":" + day(0),
    attr: JSON.stringify({ attributionId: "Last", isCrossDevice: false }),
    isUndefinedEnabled: "false",
  });
  let sizes = 0, toShade = 0;
  const totals = new Map<string, { visits: number; starts: number; finishes: number; follow: number }>();
  for (const row of rows) {
    if (engine !== "all" && row.engine !== engine) continue;
    const sums = totals.get(row.page) ?? { visits: 0, starts: 0, finishes: 0, follow: 0 };
    sums.visits += row.visits;
    sums.starts += row.starts;
    sums.finishes += row.finishes;
    sums.follow += row.follow;
    if (row.page === "naglaz" || row.page === "guide_naglaz") {
      sizes += row.finishes;
      toShade += row.to_shade;
    }
    totals.set(row.page, sums);
  }
  return (
    <>
      {totals.size ? (
        <table aria-label="Игры из поиска">
          <thead>
            <tr>
              <th>Вход</th>
              <th>Старт</th>
              <th>Финал</th>
              <th>Дальше</th>
            </tr>
          </thead>
          <tbody>
            {[...totals].map(([page, x]) => (
              <tr key={page}>
                <th scope="row">
                  {gameLabel(page.replace(/^guide_/, ""))}
                  <small>
                    {page.startsWith("guide_") ? "Советы" : "Игра"} · {x.visits}
                  </small>
                </th>
                <td>
                  <Fraction n={x.starts} d={x.visits} />
                </td>
                <td>
                  <Fraction n={x.finishes} d={x.visits} />
                </td>
                <td>
                  <Fraction n={x.follow} d={x.finishes} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>Пока нет новых игроков с этими фильтрами.</p>
      )}
      {sizes > 0 && (
        <p><strong>«На глаз» → «Оттенок»</strong> за первые сутки прошли обе игры по порядку {toShade} из {sizes} завершивших «На глаз» ({pct(toShade, sizes)}). Учитываем любой путь между играми.</p>
      )}
      <p>
        Первый вход из поиска на страницы «На глаз», «Оттенка» и «Мало кто» или их советов. Один браузер без
        прежних финалов считается один раз. Старт и финал относятся к игре на странице входа.
      </p>
      <p>
        «Дальше» — доля завершивших, которые затем прошли другую игру каталога. Смотрим первые 24 часа после
        входа. За сегодня данные ещё собираются.
      </p>
      <p>
        <a
          href={"https://metrika.yandex.ru/stat/phrases?" + phrases}
          target="_blank"
          rel="noopener noreferrer"
        >
          Поисковые запросы в Метрике ↗
        </a>{" "}
        · Все визиты за календарные дни с известной фразой. Запросы к профилям игроков не привязываем.
      </p>
    </>
  );
}

function HomeFunnel({ stats }: { stats: HomeFunnelStats | RaceHomeStats }) {
  const { clicks, opens, starts, finishes } = stats;
  const race = "ready" in stats ? stats : undefined;
  const title = race ? "race-home-title" : "grid-home-title";
  const steps = [
    { label: "Нажали на карточку", value: clicks },
    { label: race ? "Открыли игру" : "Открыли режим", value: opens },
    ...(race ? [{ label: "Загрузили трассу", value: race.ready }] : []),
    { label: race ? "Начали заезд" : "Начали игру", value: starts },
    { label: race ? "Доехали до финиша" : "Прошли 5 раундов", value: finishes },
  ];
  return (
    <section className="retention-grid-home" aria-labelledby={title}>
      <h3 id={title}>{race ? "«Гонки»" : "«Найди лишний»"} с главной</h3>
      <div className="grid-home-summary">
        {opens ? (
          <>
            <strong>{pct(finishes, opens)}</strong>
            <span>
              {race ? "Доехали до финиша" : "Дошли до финала"}
              <small>{format.format(finishes)} из {format.format(opens)} открывших {race ? "игру" : "режим"}</small>
            </span>
          </>
        ) : (
          <span>Пока нет открытий с такими фильтрами.</span>
        )}
      </div>
      <table aria-labelledby={title}>
        <thead>
          <tr>
            <th scope="col">Этап</th>
            <th scope="col">Игроки</th>
            <th scope="col" aria-label="Конверсия с предыдущего этапа">Конверсия</th>
          </tr>
        </thead>
        <tbody>
          {steps.map(({ label, value }, i) => (
            <tr key={label}>
              <th scope="row">
                {label}
                <progress aria-hidden="true" max={clicks || 1} value={value} />
              </th>
              <td><b>{format.format(value)}</b></td>
              <td>{i > 0 ? pct(value, steps[i - 1].value) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {race && (
        <>
          <h4>По трассам</h4>
          <table className="retention-race-tracks" aria-label="Игроки по трассам">
            <thead>
              <tr>
                <th scope="col">Трасса</th>
                <th scope="col">Старт</th>
                <th scope="col">Финиш</th>
                <th scope="col" aria-label="Доля финишировавших среди стартовавших">Доля</th>
              </tr>
            </thead>
            <tbody>
              {[
                { name: "Порт Аврора", n: race.cityStarts, f: race.cityFinishes },
                { name: "Северный перевал", n: race.snowStarts, f: race.snowFinishes },
              ].map(({ name, n, f }) => (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  <td>{format.format(n)}</td>
                  <td>{format.format(f)}</td>
                  <td><b>{pct(f, n)}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
          {finishes > 0 && (
            <p>Сервер подтвердил финиш у {format.format(race.verified)} из {format.format(finishes)} игроков.</p>
          )}
        </>
      )}
      <details>
        <summary>Как считаем игроков</summary>
        <p>
          Конверсия в таблице — доля игроков, перешедших с предыдущего этапа.
          Каждого учитываем один раз на этапе за выбранный период. Гостей различаем по браузеру,
          вошедших — по аккаунту. Период и экран определяем в момент перехода, источник — при первом визите.
        </p>
        {race ? (
          <>
            <p>
              Собираем данные с 27 декабря 2026 года. Учитываем заезды, запущенные
              в течение 30 минут после открытия с карточки.
              Трасса загружена, когда доступно меню. Старт засчитываем по зелёному сигналу,
              финиш — при пересечении черты, даже если заезд длился больше пяти минут.
              Проверку записи для рейтинга показываем отдельно.
            </p>
            <p>
              Если игрок финишировал со второй попытки, он всё равно попадёт в итог один раз.
              На каждой трассе считаем отдельно. Доля показывает, сколько стартовавших на ней доехали до финиша.
              Прямые заходы и вызовы друзей исключены.
            </p>
          </>
        ) : (
          <p>
            Старт засчитываем, когда сервер выдал первое поле новой партии в течение 30 минут после открытия.
            Финал — когда принял все пять ответов, включая истечение времени. Повторные партии, вызовы друзей
            и переходы из других мест сюда не входят.
          </p>
        )}
      </details>
    </section>
  );
}

function ShadeModes({ rows }: { rows: RetentionData["shade"] }) {
  const grid = rows.find((row) => row.mode === "grid");
  if (!rows.length) return <p>Пока нет партий с такими фильтрами.</p>;
  return (
    <>
      <table className="retention-shade-modes" aria-label="Режимы игры Оттенок">
        <thead>
          <tr>
            <th>Режим</th>
            <th>Старт</th>
            <th>Финал</th>
            <th>Среднее</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((x) => (
            <tr key={x.mode}>
              <th scope="row">{shadeModeName(x.mode)}</th>
              <td>{x.starts}</td>
              <td>
                <Fraction n={x.finishes} d={x.starts} />
              </td>
              <td>{x.scores ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>Считаем партии без личных сравнений. Средние очки — по завершённым партиям.</p>
      {grid && (
        <>
          <h3>Найди лишний</h3>
          <table aria-label="Сложность полей">
            <thead>
              <tr>
                <th>Поле</th>
                <th>Ответы</th>
                <th>Верно</th>
                <th>Тайм-аут</th>
              </tr>
            </thead>
            <tbody>
              {grid.stages.map((s, i) => (
                <tr key={i}>
                  <th scope="row">
                    {i + 2}×{i + 2}
                  </th>
                  <td>{s.answers}</td>
                  <td>
                    <Fraction n={s.hits} d={s.answers} />
                  </td>
                  <td>{s.expired}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            В ответы входят раунды с истёкшим временем. Незаконченные раунды без сохранённого ответа не
            учитываются.
          </p>
        </>
      )}
    </>
  );
}

export default function RetentionReport() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState("test");
  const [engine, setEngine] = useState("all");
  const [filters, setFilters] = useState({ days: "28", channel: "all", viewport: "all" });
  const [report, setReport] = useState<RetentionData>();
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const reveal = () => {
      const match = /^#retention(?:-(test|source|daily|invites|search|shade|race))?$/.exec(location.hash);
      if (!match) return;
      setTab(match[1] ?? "test");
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
              ["invites", "Вызовы"],
              ["search", "Поиск"],
              ["shade", "Оттенок"],
              ["race", "Гонки"],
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
              {tab === "search" ? (
                <label>
                  Поисковик
                  <select value={engine} onChange={(e) => setEngine(e.target.value)}>
                    <option value="all">Все</option>
                    <option value="yandex">Яндекс</option>
                    <option value="google">Google</option>
                    <option value="other">Другие</option>
                    <option value="unknown">Не определён</option>
                  </select>
                </label>
              ) : (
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
              )}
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
          ) : tab === "invites" ? (
            <Invitations rows={report.invites ?? []} baseline={report.inviteBaseline} />
          ) : tab === "search" ? (
            <SearchTraffic rows={report.search ?? []} days={Number(filters.days)} engine={engine} />
          ) : tab === "race" ? (
            report.raceHome ? <HomeFunnel stats={report.raceHome} /> : <p>Данные по гонкам пока недоступны.</p>
          ) : tab === "shade" ? (
            <>
              {report.gridHome && <HomeFunnel stats={report.gridHome} />}
              <h3>Все партии «Оттенка»</h3>
              <ShadeModes rows={report.shade ?? []} />
            </>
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
