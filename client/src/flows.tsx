import { useState } from "react";
import { day, Metric, Panel, fmt, signed, tone, notify, empty } from "./core";
import { useMarket } from "./market";
import { Plot } from "./plot";
import { parse, regime } from "./regime";
const demo = `market,asof,published,group,long,short,oi
SAMPLE,2025-02-04,2025-02-07T20:30:00Z,Asset Manager,4200,3000,14500
SAMPLE,2025-02-11,2025-02-14T20:30:00Z,Asset Manager,4550,3050,15200
SAMPLE,2025-02-18,2025-02-21T20:30:00Z,Asset Manager,4300,3280,15400
SAMPLE,2025-02-25,2025-02-28T20:30:00Z,Asset Manager,3750,3400,15900
SAMPLE,2025-03-04,2025-03-07T20:30:00Z,Asset Manager,3000,4500,16700
SAMPLE,2025-03-11,2025-03-14T19:30:00Z,Asset Manager,3350,5490,17000
SAMPLE,2025-03-18,2025-03-21T19:30:00Z,Asset Manager,3800,5950,17500
SAMPLE,2025-03-25,2025-03-28T19:30:00Z,Asset Manager,4120,5000,16400`;
export function Flows() {
  const m = useMarket(),
    [raw, edit] = useState(() => localStorage.getItem("volna.flow") || ""),
    [selected, choose] = useState(""),
    [cat, pick] = useState(""),
    [until, cut] = useState(day());
  const rows = parse(raw || demo),
    markets = [...new Set(rows.map((x) => x.market))],
    market = markets.includes(selected) ? selected : markets[0];
  const groups = [
      ...new Set(rows.filter((x) => x.market === market).map((x) => x.group)),
    ],
    group = groups.includes(cat) ? cat : groups[0];
  const data = rows.filter(
    (x) =>
      x.market === market &&
      x.group === group &&
      Date.parse(x.published) <=
        Math.min(Date.now(), Date.parse(until + "T23:59:59Z")),
  );
  const a = data.map((x) => x.long - x.short),
    x = data.at(-1),
    net = a.at(-1) ?? 0,
    change = net - a.at(-2)!;
  const r =
    m.frame === "1d" && m.bars.length >= 60
      ? regime(m.bars.map((x) => x.close))
      : null;
  return (
    <div className="stack">
      <Panel
        title={m.symbol + " · Режим инструмента"}
        tools={<small>{m.latest?.event_at.slice(0, 10)}</small>}
      >
        {r ? (
          <>
            <div className="metrics">
              <Metric label="Состояние" value={r.label} />
              <Metric
                label="Изменение за 20 дней"
                value={signed(r.change) + "%"}
              />
              <Metric
                label="От пика за 60 дней"
                value={fmt(-r.drawdown) + "%"}
              />
              <Metric label="Волатильность в год" value={fmt(r.vol) + "%"} />
            </div>
            <p>
              Просадка от 20% означает глубокое снижение. От 10% или при HV20 от
              35% отмечается стресс. В других случаях тренд определяется
              движением на ±3% за 20 сессий. Это описание последних свечей, без
              прогноза кризиса.
            </p>
          </>
        ) : (
          empty("Для определения режима нужны 60 дневных свечей.")
        )}
      </Panel>
      <Panel
        title={
          "Позиции участников · " + (raw ? "импорт CSV" : "вымышленный пример")
        }
        tools={
          <>
            <a
              className="btn"
              download="positions.csv"
              href={"data:text/csv;charset=utf-8," + encodeURIComponent(demo)}
            >
              Шаблон CSV
            </a>
            <button onClick={() => document.getElementById("import")?.click()}>
              Импорт CSV
            </button>
            <input
              id="import"
              type="file"
              hidden
              accept=".csv"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                try {
                  if (f.size > 1000000) throw Error("До 1 МБ");
                  const str = await f.text();
                  parse(str);
                  localStorage.setItem("volna.flow", str);
                  edit(str);
                } catch (e) {
                  notify(String(e));
                }
              }}
            />
            {raw && (
              <button
                onClick={() => {
                  if (confirm("Убрать данные импорта?")) {
                    localStorage.removeItem("volna.flow");
                    edit("");
                  }
                }}
              >
                Сброс
              </button>
            )}
          </>
        }
      >
        <div className="form padded">
          <label>
            Рынок отчёта
            <select value={market} onChange={(e) => choose(e.target.value)}>
              {markets.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Группа
            <select value={group} onChange={(e) => pick(e.target.value)}>
              {groups.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Публикации до конца дня UTC
            <input
              type="date"
              max={day()}
              value={until}
              onChange={(e) => cut(e.target.value)}
            />
          </label>
        </div>
        {x ? (
          <>
            <div className="metrics">
              <Metric
                label="Нетто, контрактов"
                value={fmt(net, 0)}
                cls={tone(net)}
              />
              <Metric
                label="Изменение нетто"
                value={signed(change, 0)}
                cls={tone(change)}
              />
              <Metric
                label="Нетто / OI"
                value={fmt((net / x.oi) * 100) + "%"}
              />
              <Metric
                label="Лаг публикации, дней"
                value={Math.round(
                  (Date.parse(x.published.slice(0, 10)) - Date.parse(x.asof)) /
                    86400000,
                )}
              />
            </div>
            {a.length > 1 && (
              <Plot
                series="dates"
                x={a.map((_, i) => i)}
                labels={data.map((x) => x.asof)}
                sets={[
                  {
                    title: "Длинные минус короткие",
                    values: a,
                    color: "var(--accent)",
                  },
                ]}
              />
            )}
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>На дату</th>
                    <th>Публикация UTC</th>
                    <th>Long</th>
                    <th>Short</th>
                    <th>OI</th>
                    <th>Нетто</th>
                  </tr>
                </thead>
                <tbody>
                  {data
                    .slice(-150)
                    .reverse()
                    .map((z) => (
                      <tr key={z.asof}>
                        <td>{z.asof}</td>
                        <td>{z.published}</td>
                        <td>{z.long}</td>
                        <td>{z.short}</td>
                        <td>{z.oi}</td>
                        <td>{z.long - z.short}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          empty("На эту дату публикаций нет.")
        )}
        <p>
          Рынок отчёта выбирается отдельно от тикера. Приведите данные{" "}
          <a
            target="_blank"
            rel="noreferrer"
            href="https://publicreportinghub.cftc.gov/Commitments-of-Traders/TFF-Futures-Only/gpe5-46if"
          >
            CFTC TFF
          </a>{" "}
          к формату шаблона. Укажите фактическое время публикации в UTC. Файл
          остаётся в браузере.
        </p>
      </Panel>
    </div>
  );
}
