import { useEffect, useState } from "react";
import { api } from "./account";
import { GEO_MODES, geoCatalog, geoModeName } from "./geo";
import { geoStages, geoReasons, type GeoReason, type GeoStage } from "./geoDiagnostics";
import "./geo-report.css";

type Round = {
  round: number; starts: number; ready: number; look: number; map: number; pin: number;
  submit: number; answers: number; failed: number; retried: number; recovered: number;
  lost: number; median: number | null; slow: number | null;
};
type Report = {
  rounds: Round[] | null;
  delays: { stage: GeoStage; n: number; median: number; lost: number }[] | null;
  issues: { stage: GeoStage; reason: GeoReason; n: number; recovered: number; errors: number; lost: number }[] | null;
  stops: { stage: GeoStage; n: number; exits: number; error: number; offline: number }[] | null;
  places: { place: string; n: number }[] | null;
};
const percent = (n: number, total: number) => total ? Math.round(100 * n / total) + "%" : "—";
const time = (ms: number | null) => ms == null ? "—" : (ms / 1000).toFixed(1).replace(".", ",") + " с";
function placeName(id: string) {
  return geoCatalog("classic").find(p => p.id === id)?.name ??
    geoCatalog("daily").find(p => p.id === id)?.name ?? "Место из архива";
}

export function GeoReportBody({ report }: { report: Report }) {
  const { rounds, issues, stops, places, delays } = report;
  if (!rounds?.length) return <p>Пока нет раундов с такими фильтрами.</p>;
  const first = rounds.find(row => row.round === 1);
  const sum = (field: keyof Omit<Round, "median" | "slow">) => rounds.reduce((n, r) => n + r[field], 0);
  return <>
    {first && <>
      <h3>Первый раунд</h3>
      <div className="geo-report-funnel">
        {([["Получили партию", first.starts], ["Открыли панораму", first.ready],
          ["Использовали карту", first.map], ["Выбрали точку", first.pin],
          ["Отправили ответ", first.submit], ["Ответ принят", first.answers]] as const).map(([label, count]) =>
          <div key={label}>
            <span>{label}</span><b>{count}</b><span>{percent(count, first.starts)}</span>
            <i aria-hidden="true" style={{ width: percent(count, first.starts) }}/>
          </div>)}
      </div>
      <p>Осматривали панораму в {first.look} из {first.starts} первых раундов.
        Медиана загрузки — {time(first.median)}, 90-й процентиль — {time(first.slow)}. Время считаем без свёрнутых вкладок.</p>
    </>}
    <h3>Все раунды</h3>
    <div className="geo-report-stats">
      <div><b>{sum("failed")}</b>С ошибкой на экране</div>
      <div><b>{sum("recovered")} из {sum("retried")}</b>Открылись после повтора</div>
      <div><b>{sum("lost")}</b>Без ответа за 30 минут</div>
    </div>
    <table><thead><tr><th>Раунд</th><th>Старт</th><th>Показ</th><th>Ответ</th><th>Сбой</th></tr></thead>
      <tbody>{rounds.map(r => <tr key={r.round}><th scope="row">{r.round}</th><td>{r.starts}</td><td>{r.ready}</td>
        <td>{r.answers}</td><td>{r.failed}</td></tr>)}</tbody>
    </table>
    {!!delays?.length && <>
      <h3>Загрузка от 5 секунд</h3>
      <p>Самый долгий этап в каждом открывшемся раунде. Время включает повторы.</p>
      {delays.map(d => <div key={d.stage} className="geo-report-row">
        <strong>{geoStages[d.stage]} <b>{d.n}</b></strong>
        <span>Медиана этапа — {time(d.median)} · Без ответа {d.lost}</span>
      </div>)}
    </>}
    <h3>Где остановились</h3>
    <p>Последний этап после 30 минут без продолжения. Закрытие страницы отмечаем отдельно. Игрок может вернуться позже.</p>
    {stops?.length ? stops.map(s => <div key={s.stage} className="geo-report-row">
      <strong>{geoStages[s.stage]} <b>{s.n}</b></strong>
      <span>Выходов со страницы {s.exits} · С ошибкой загрузки {s.error} · Без сети {s.offline}</span>
    </div>) : <p>Остановок пока нет.</p>}
    <h3>Сбои и повторы</h3>
    {issues?.length ? issues.map(r => <div key={r.stage + r.reason} className="geo-report-row">
      <strong>{geoReasons[r.reason]} <b>{r.n}</b></strong>
      <span>{geoStages[r.stage]} · Восстановлено {r.recovered} · Без ответа {r.lost}</span>
    </div>) : <p>Сбоев пока не было.</p>}
    {!!places?.length && <p>Повторные сбои по местам — {places.map(p => placeName(p.place) + " (" + p.n + ")").join(", ")}.</p>}
    <p>Единица учёта — один раунд партии с диагностикой. Учитываем последнюю причину сбоя. Пропущенные события и ответы по таймеру могут нарушать порядок этапов. Нажатия до получения партии видны в Метрике.</p>
  </>;
}

export default function GeoReport() {
  const [open, setOpen] = useState(() => window.location.hash === "#geo-diagnostics");
  const [filters, setFilters] = useState({ days: "7", mode: "all", viewport: "all", player: "all" });
  const [report, setReport] = useState<Report>();
  const [error, setError] = useState(false);
  useEffect(() => {
    function reveal() {
      if (window.location.hash !== "#geo-diagnostics") return;
      setOpen(true);
      document.getElementById("geo-diagnostics")?.scrollIntoView({ block: "start" });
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
    void api<Report>("/geo/report?" + new URLSearchParams(filters)).then(
      data => { if (active) setReport(data); },
      () => { if (active) setError(true); },
    );
    return () => { active = false; };
  }, [filters, open]);
  function filter(key: keyof typeof filters, label: string, choices: Record<string, string>) {
    return <label>{label}<select value={filters[key]}
      onChange={event => setFilters({ ...filters, [key]: event.target.value })}>
      {Object.entries(choices).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
    </select></label>;
  }
  return <details id="geo-diagnostics" open={open} className="community-panel geo-report" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>«Где я?» · Диагностика <span>Только для владельца</span></summary>
    {open && <>
      <div className="geo-report-filters">
        {filter("days", "Период", { "1": "За сутки", "7": "За 7 дней", "28": "За 28 дней" })}
        {filter("viewport", "Экран", { all: "Все экраны", compact: "Узкий", wide: "Широкий" })}
        {filter("player", "Игроки", { all: "Все игроки", guest: "Гости", account: "С аккаунтом" })}
        {filter("mode", "Режим", { all: "Все режимы", daily: "Маршрут дня",
          ...Object.fromEntries(GEO_MODES.map(m => [m, geoModeName(m)])) })}
      </div>
      <button type="button" className="text-button" onClick={() => setFilters({ ...filters })}>Обновить</button>
      {error ? <p role="alert">Не удалось загрузить статистику.</p> :
        report ? <GeoReportBody report={report}/> : <p role="status">Загружаем статистику…</p>}
    </>}
  </details>;
}
