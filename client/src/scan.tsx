import { useMemo, useState } from "react";
import { useDesk, Panel, Num, fmt, date, empty, tone, Metric } from "./core";
import { useMarket, type Contract } from "./market";
import { summary, iv, usable, days, cdf, bs, type Leg } from "./finance";
import { openTrade } from "./strategy";
import { Plot } from "./plot";
export function Scanner() {
  const m = useMarket(),
    { fee } = useDesk();
  const [risk, rset] = useState(1200),
    [spread, sset] = useState(12),
    [min, pmin] = useState(0),
    [until, maxD] = useState(100),
    [vol, vset] = useState(24),
    [drift, dset] = useState(5),
    [sort, order] = useState("ev"),
    [side, setSide] = useState("");
  const data = useMemo(() => {
    const out = [] as {
      legs: Leg[];
      name: string;
      loss: number;
      profit: number;
      pop: number;
      ev: number;
      roc: number;
      exp: string;
    }[];
    if (!m.spot) return out;
    const s = m.spot,
      a = vol / 100,
      u = drift / 100;
    for (const exp of m.dates) {
      const life = days(exp),
        t = life / 365;
      if (life <= 0 || life > until) continue;
      for (const right of ["C", "P"] as const) {
        const chain = m.chain
          .filter(
            (x) =>
              x.expiration === exp &&
              usable(x) &&
              x.right === right &&
              ((x.ask! - x.bid!) * 200) / (x.ask! + x.bid!) <= spread,
          )
          .sort((x, y) => x.strike - y.strike);
        for (let i = 0; i < chain.length; i++)
          for (let j = i + 1; j < Math.min(i + 7, chain.length); j++)
            for (const n of [-1, 1]) {
              const legs = [
                { c: chain[i], n },
                { c: chain[j], n: -n },
              ];
              const { loss, profit, roots, cost } = summary(legs, fee);
              if (
                !profit ||
                profit < 0 ||
                !loss ||
                loss > risk ||
                roots.length !== 1
              )
                continue;
              const z =
                (Math.log(roots[0] / s) - (u - (a * a) / 2) * t) /
                (a * Math.sqrt(t));
              const pop = cdf(-n * z) * 100;
              if (pop < min) continue;
              const ev = legs.reduce(
                (x, l) =>
                  x +
                  l.n *
                    100 *
                    bs(s, l.c.strike, t, a, u, 0, right).price *
                    Math.exp(u * t),
                -cost,
              );
              const name =
                (n === 1 ? "Bull " : "Bear ") +
                (right === "C" ? "Call" : "Put");
              out.push({
                legs,
                exp,
                name,
                loss,
                profit,
                pop,
                ev,
                roc: (100 * ev) / loss,
              });
            }
      }
    }
    return out;
  }, [m.chain, m.spot, risk, spread, min, until, vol, drift, fee]);
  const field = sort as "ev" | "pop" | "roc" | "loss";
  const shown = data
    .filter((x) => x.name.includes(side))
    .sort((a, b) => (field === "loss" ? 1 : -1) * (a[field] - b[field]));
  return (
    <div className="stack">
      <Panel
        title={"Вертикальные спреды · " + m.symbol}
        tools={
          <select
            aria-label="Сортировка"
            value={sort}
            onChange={(e) => order(e.target.value)}
          >
            <option value="ev">По ожиданию</option>
            <option value="roc">По EV / риск</option>
            <option value="pop">По вероятности</option>
            <option value="loss">По мин. риску</option>
          </select>
        }
      >
        <div className="padded form">
          <Num label="Макс. риск, $" min={1} value={risk} update={rset} />
          <Num
            label="До экспирации, дн."
            min={1}
            max={1500}
            value={until}
            update={maxD}
          />
          <Num
            label="Bid/ask, макс. %"
            min={0}
            max={200}
            value={spread}
            update={sset}
          />
          <Num
            label="Вероятность от, %"
            min={0}
            max={100}
            value={min}
            update={pmin}
          />
          <Num
            label="Волатильность, %"
            min={1}
            max={300}
            value={vol}
            update={vset}
          />
          <Num
            label="Годовой дрейф, %"
            min={-100}
            max={100}
            value={drift}
            update={dset}
          />
          <label>
            Тип
            <select value={side} onChange={(e) => setSide(e.target.value)}>
              <option value="">Все</option>
              {["Bull Call", "Bull Put", "Bear Call", "Bear Put"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        </div>
        <p>
          Один тикер, до шести следующих подходящих страйков. EV и вероятность
          прибыли рассчитаны по логнормальному сценарию с заданными дрейфом и
          волатильностью. Цена берётся из последней выбранной свечи. Учитывается
          вход по спреду и комиссия {fmt(fee)} $ за контракт.
        </p>
      </Panel>
      <Panel
        title={"Найдено · " + shown.length}
        tools={<small>До 150 результатов</small>}
      >
        {shown.length ? (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  {[
                    "Стратегия",
                    "Страйки",
                    "Экспирация",
                    "Риск $",
                    "Прибыль $",
                    "P(+)",
                    "EV $",
                    "EV / риск",
                    "",
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.slice(0, 150).map((x, i) => (
                  <tr key={i}>
                    <td>{x.name}</td>
                    <td>{x.legs.map((l) => l.c.strike).join(" / ")}</td>
                    <td>{date(x.exp)}</td>
                    <td>{fmt(x.loss)}</td>
                    <td>{fmt(x.profit)}</td>
                    <td>{fmt(x.pop, 1)}%</td>
                    <td className={tone(x.ev)}>{fmt(x.ev)}</td>
                    <td>{fmt(x.roc, 1)}%</td>
                    <td>
                      <button onClick={() => openTrade(m, x.legs)}>
                        Разобрать
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          empty("Проверьте наличие цен, цепочки и границы фильтров.")
        )}
      </Panel>
    </div>
  );
}
export function Volatility() {
  const m = useMarket(),
    { rate, div } = useDesk(),
    [side, choose] = useState("C"),
    [selected, select] = useState("");
  const surface = useMemo(
    () =>
      m.chain
        .filter((c) => usable(c) && c.right === side)
        .map((c) => ({
          c,
          v: iv(m.spot, c, days(c.expiration) / 365, rate / 100, div / 100),
        }))
        .filter((x) => x.v !== null)
        .map(({ c, v }) => ({ k: c.strike, d: c.expiration, v: v! * 100 })),
    [m.chain, m.spot, rate, div, side],
  );
  const dates = [...new Set(surface.map((x) => x.d))].sort(),
    strikes = [...new Set(surface.map((x) => x.k))].sort((a, b) => a - b);
  const exp = dates.includes(selected) ? selected : dates[0],
    slice = surface.filter((x) => x.d === exp).sort((a, b) => a.k - b.k);
  const term = dates.map(
    (d) =>
      surface
        .filter((x) => x.d === d)
        .sort((a, b) => Math.abs(a.k - m.spot) - Math.abs(b.k - m.spot))[0],
  );
  const closes = m.bars.slice(-21).map((x) => x.close),
    returns = closes.slice(1).map((x, i) => Math.log(x / closes[i])),
    mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const hv =
    returns.length === 20 && m.frame === "1d"
      ? Math.sqrt(
          (252 * returns.reduce((a, b) => a + (b - mean) ** 2, 0)) / 19,
        ) * 100
      : NaN;
  const atm = term.find((x) => x.d === exp)?.v ?? NaN;
  const vs = surface.map((x) => x.v),
    low = Math.min(...vs),
    high = Math.max(...vs);
  return (
    <div className="stack">
      <Panel
        title={m.symbol + " · Волатильность"}
        tools={
          <>
            <select value={side} onChange={(e) => choose(e.target.value)}>
              <option value="C">Call</option>
              <option value="P">Put</option>
            </select>
            <select value={exp || ""} onChange={(e) => select(e.target.value)}>
              {dates.map((x) => (
                <option key={x} value={x}>
                  {date(x)}
                </option>
              ))}
            </select>
          </>
        }
      >
        <div className="metrics">
          <Metric label="IV около денег, %" value={fmt(atm)} />
          <Metric label="HV 20 дней, %" value={fmt(hv)} />
          <Metric label="IV − HV, п.п." value={fmt(atm - hv)} />
          <Metric label="Точек IV" value={vs.length} />
        </div>
      </Panel>
      {vs.length ? (
        <>
          <div className="pair">
            <Panel title="Улыбка волатильности">
              <Plot
                x={slice.map((x) => x.k)}
                marker={m.spot}
                zero={false}
                sets={[
                  {
                    title: "IV по страйкам, %",
                    color: "var(--accent)",
                    values: slice.map((x) => x.v),
                  },
                ]}
              />
            </Panel>
            <Panel title="Временная структура">
              {term.length > 1 ? (
                <Plot
                  x={term.map((x) => Math.ceil(days(x.d)))}
                  zero={false}
                  sets={[
                    {
                      title: "ATM IV по дням, %",
                      color: "var(--up)",
                      values: term.map((x) => x.v),
                    },
                  ]}
                />
              ) : (
                empty("Для сравнения нужны две экспирации")
              )}
            </Panel>
          </div>
          <Panel
            title="Поверхность IV · %"
            tools={
              <small>
                От {fmt(low)} до {fmt(high)}
              </small>
            }
          >
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>Страйк</th>
                    {dates.map((d) => (
                      <th key={d}>{date(d)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {strikes.map((k) => (
                    <tr key={k}>
                      <td>{fmt(k)}</td>
                      {dates.map((d) => {
                        let v = surface.find((x) => x.k === k && x.d === d)?.v;
                        return (
                          <td
                            key={d}
                            style={{
                              background: v
                                ? "rgba(117,95,230," +
                                  (0.04 +
                                    (0.44 * (v - low)) / (high - low || 1)) +
                                  ")"
                                : "",
                            }}
                          >
                            {fmt(v)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      ) : (
        empty("Нет корректных пар цен для расчёта IV.")
      )}
      <p>
        Европейская модель · ставка {rate}% · дивиденды {div}% · исходная цена{" "}
        {fmt(m.spot)}. Время закрытия и снимка может отличаться. HV считается по
        20 дневным логарифмическим доходностям.
      </p>
    </div>
  );
}
