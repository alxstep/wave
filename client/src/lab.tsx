import { FrameSelect } from "./chartControls";
import { intraday, fast } from "./frames";
import { download } from "./export";
import { useEffect, useMemo, useState } from "react";
import { Panel, Metric, fmt, tone, Num, date, useDesk, empty } from "./core";
import { useMarket, type Bar } from "./market";
import { Plot } from "./plot";
import { Chart } from "./marketUI";
import { rules, calls, backtest } from "./research";
export function Lab() {
  const m = useMarket(10000);
  return m.bars.length >= 5 ? (
    <>
      {m.more && (
        <p>Расчёт выполнен по последним 10 000 записям выбранного периода.</p>
      )}
      <Study
        key={m.symbol + m.source + m.frame + m.bars.length}
        bars={m.bars}
      />
    </>
  ) : (
    <>
      <FrameSelect />
      {empty("Загрузите минимум пять свечей за выбранные даты.")}
    </>
  );
}
export function Report({
  bars,
  result,
  capital,
  minute = false,
}: {
  bars: Bar[];
  result: ReturnType<typeof backtest>;
  capital: number;
  minute?: boolean;
}) {
  const context = useDesk();
  const indexes = bars
    .map((_, i) => i)
    .filter(
      (i) => i % Math.ceil(bars.length / 900) === 0 || i === bars.length - 1,
    );
  const when = (t: string) =>
    intraday(context.frame)
      ? t.slice(5, fast(context.frame) ? 19 : 16).replace("T", " ")
      : date(t);
  return (
    <>
      <Panel
        title="Кривая капитала"
        tools={
          <button
            onClick={() => {
              const tx = new Map(result.orders.map((o) => [o.i, o]));
              download(
                "wave-" + context.source + "-" + context.symbol,
                bars.map((b, i) => ({
                  symbol: context.symbol,
                  source: context.source,
                  time: b.event_at,
                  close: b.close,
                  equity: result.curve[i],
                  side: tx.get(i)?.side,
                  price: tx.get(i)?.price,
                  qty: tx.get(i)?.qty,
                })),
              );
            }}
          >
            Результаты CSV
          </button>
        }
      >
        <div className="metrics">
          <Metric
            label="Результат, $"
            value={fmt(result.net)}
            cls={tone(result.net)}
          />
          <Metric label="Макс. просадка" value={fmt(result.dd) + "%"} />
          <Metric label="Закрыто" value={result.count} />
          <Metric label="Прибыльных, %" value={fmt(result.win)} />
          <Metric
            label="Шарп · ставка 0"
            value={minute ? "—" : fmt(result.sharpe)}
          />
          <Metric label="Открыто, ед." value={fmt(result.qty)} />
        </div>
        <Plot
          series="market"
          x={indexes}
          labels={indexes.map((i) => when(bars[i].event_at))}
          zero={false}
          sets={[
            {
              title: "Стратегия",
              color: "var(--accent)",
              values: indexes.map((i) => result.curve[i]),
            },
            {
              title: "Купить и держать без издержек",
              color: "var(--up)",
              values: indexes.map(
                (i) => (capital * bars[i].close) / bars[0].close,
              ),
            },
          ]}
        />
      </Panel>
      <Panel
        title="Журнал исполнения"
        tools={<small>Последние 300 событий</small>}
      >
        {result.orders.length ? (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Дата UTC</th>
                  <th>Событие</th>
                  <th>Цена $</th>
                  <th>Единицы</th>
                  <th>Баланс с переоценкой</th>
                </tr>
              </thead>
              <tbody>
                {result.orders
                  .slice(-300)
                  .reverse()
                  .map((o) => (
                    <tr key={o.i}>
                      <td>{when(bars[o.i].event_at)}</td>
                      <td>{o.side}</td>
                      <td>{fmt(o.price)}</td>
                      <td>{fmt(o.qty, 4)}</td>
                      <td>{fmt(result.curve[o.i])}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        ) : (
          empty("Нет исполнений. Проверьте длину ряда и условия сигнала.")
        )}
      </Panel>
    </>
  );
}
function Study({ bars }: { bars: Bar[] }) {
  const { symbol, capital, fee, rate, div, frame } = useDesk();
  const [fast, f] = useState(10),
    [slow, s] = useState(30),
    [cost, c] = useState(5),
    [pos, seek] = useState(bars.length),
    [playing, play] = useState(false),
    [kind, choose] = useState("trend"),
    [vol, v] = useState(24);
  useEffect(() => {
    if (!playing) return;
    if (pos === bars.length) {
      play(false);
      return;
    }
    let t = setTimeout(() => seek(pos + 1), 300);
    return () => clearTimeout(t);
  }, [pos, playing]);
  const visible = useMemo(() => bars.slice(0, pos), [bars, pos]),
    xs = visible.map((b) => b.close);
  const signals = rules(xs, fast, slow, kind === "revert");
  const result =
    kind === "call"
      ? calls(visible, signals, capital, cost, vol, rate, div, fee)
      : backtest(visible, signals, capital, cost);
  return (
    <div className="stack">
      <Panel title={symbol + " · Историческая проверка"}>
        <div className="form padded">
          <label>
            Модель
            <select value={kind} onChange={(e) => choose(e.target.value)}>
              <option value="trend">SMA · тренд</option>
              <option value="revert">SMA · возврат</option>
              {frame === "1d" && <option value="call">Модель Call 30D</option>}
            </select>
          </label>
          <Num label="Быстрая SMA" min={1} max={250} update={f} value={fast} />
          <Num
            label="Медленная SMA"
            min={2}
            max={500}
            update={s}
            value={slow}
          />
          <Num
            label="Издержки, б.п."
            min={0}
            max={1000}
            value={cost}
            update={c}
          />
          {kind === "call" && (
            <Num
              label="Постоянная IV, %"
              min={1}
              max={250}
              value={vol}
              update={v}
            />
          )}
        </div>
        <p>
          {kind === "call"
            ? "Гипотетический ATM Call, один контракт на 100 единиц по модельной премии. Расчёт на закрытии первой свечи через 30 календарных дней или позднее. Реальные исторические котировки опционов не используются."
            : "Long / cash. Вход всем капиталом, дробные единицы. Выход при обратном условии. Издержки на каждую сторону. Нереализованный результат включён по последнему закрытию."}{" "}
          Сигнал по закрытию, вход на следующем открытии. Данные могут содержать
          поздние исправления.
        </p>
      </Panel>
      <Panel
        title={"Повтор · " + date(visible.at(-1)!.event_at)}
        tools={
          <>
            <button
              onClick={() => {
                play(false);
                seek(2);
              }}
            >
              С начала
            </button>
            <button
              onClick={() => {
                if (pos === bars.length) seek(2);
                play(!playing);
              }}
            >
              {playing ? "Пауза" : "Пуск"}
            </button>
            <button
              onClick={() => {
                play(false);
                seek(Math.min(pos + 1, bars.length));
              }}
            >
              Шаг
            </button>
            <button
              onClick={() => {
                play(false);
                seek(bars.length);
              }}
            >
              В конец
            </button>
          </>
        }
      >
        <div className="padded bar">
          <input
            style={{ flex: 1 }}
            aria-label="Свеча"
            type="range"
            min={2}
            max={bars.length}
            value={pos}
            onChange={(e) => {
              play(false);
              seek(+e.target.value);
            }}
          />
          <span>
            {pos} / {bars.length}
          </span>
        </div>
        <Chart bars={visible} />
      </Panel>
      {fast >= slow ? (
        empty("Быстрая SMA должна быть короче медленной.")
      ) : (
        <Report
          bars={visible}
          result={result}
          minute={frame !== "1d"}
          capital={capital}
        />
      )}
    </div>
  );
}
