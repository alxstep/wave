import { lines } from "./analysis";
import { Storage } from "./storage";
import {
  FrameSelect,
  RangeSelect,
  IndicatorButton,
  IndicatorEditor,
} from "./chartControls";
import { unsupportedVix, jobOutcome, vixNotice } from "./availability";
import { useHistory } from "./history";
import { IntervalPicker, TradeTape } from "./intervals";
import { labelFrame, intraday, fast, frameTime, windowParams } from "./frames";
import { download } from "./export";
import { openTrade } from "./strategy";
import { usable, days, bs, iv } from "./finance";
import { useState, useRef, useEffect, useMemo } from "react";
import {
  CandlestickSeries,
  LineSeries,
  HistogramSeries,
  createChart,
  ColorType,
  type UTCTimestamp,
} from "lightweight-charts";
import {
  Plus,
  X,
  Download,
  CandlestickChart,
  TrendingUp,
  RefreshCw,
  ChevronRight,
  ArrowDownToLine,
} from "lucide-react";
import {
  Grid,
  Panel,
  Metric,
  api,
  client,
  useAPI,
  useDesk,
  fmt,
  day,
  date,
  empty,
  notify,
  set,
  signed,
  ticker,
  tone,
  sources,
  demoList,
  trainingSymbol,
} from "./core";
import {
  type Bar,
  type Market,
  type Contract,
  useMarket,
  move,
  trainingBars,
  names,
} from "./market";
export function Chart({
  bars,
  history,
}: {
  bars: Bar[];
  history?: ReturnType<typeof useHistory>;
}) {
  const h = useRef(history);
  h.current = history;
  const anchor = useRef<{
    from: number;
    to: number;
    period: number;
    jump: number;
    focus: number;
    length: number;
  } | null>(null);
  const distance = bars.length + (history?.offset ?? 0),
    jump = history?.jump ?? 0;
  const [focus, refocus] = useState(0);
  const { dark, frame, indicators } = useDesk(),
    ref = useRef<HTMLDivElement>(null),
    [line, mode] = useState(false),
    [period, change] = useState(90),
    [editing, toggle] = useState(false);
  const resetAll = period === 0 && !history?.archive && history?.more;
  useEffect(() => {
    if (resetAll) change(90);
  }, [resetAll]);
  useEffect(() => {
    if (!ref.current || !bars.length) return;
    const css = getComputedStyle(ref.current),
      col = (x: string) => css.getPropertyValue("--" + x);
    const ticks = frame.endsWith("t");
    const tickTime = (index: number) => bars[index - 1]?.event_at || "";
    const chart = createChart(ref.current, {
      autoSize: true,
      localization: {
        locale: "ru-RU",
        ...(ticks
          ? { timeFormatter: (time: any) => tickTime(+time).replace("T", " ") }
          : {}),
      },
      layout: {
        background: { type: ColorType.Solid, color: col("paper") },
        textColor: col("sub"),
        fontSize: 11,
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: col("line") },
      },
      rightPriceScale: {
        borderVisible: false,
        scaleMargins: { top: 0.07, bottom: 0.23 },
      },
      timeScale: {
        fixLeftEdge: true,
        fixRightEdge: true,
        lockVisibleTimeRangeOnResize: true,
        minBarSpacing: 0.000001,
        timeVisible: intraday(frame),
        secondsVisible: fast(frame),
        ...(ticks
          ? { tickMarkFormatter: (time: any) => tickTime(+time).slice(11, 19) }
          : {}),
        borderVisible: false,
      },
    });
    const data = bars.map((b, i) => ({
      ...b,
      time: (ticks
        ? i + 1
        : Math.floor(Date.parse(b.event_at) / 1000)) as UTCTimestamp,
      value: b.close,
    }));
    const up = "#10a78a",
      down = "#e85c6e";
    if (line || frame === "1t")
      chart
        .addSeries(LineSeries, { color: col("accent"), lineWidth: 2 })
        .setData(data);
    else
      chart
        .addSeries(CandlestickSeries, {
          upColor: up,
          downColor: down,
          borderVisible: false,
          wickUpColor: up,
          wickDownColor: down,
        })
        .setData(data);
    const vol = chart.addSeries(HistogramSeries, {
      priceScaleId: "volume",
      priceFormat: { type: "volume" },
      priceLineVisible: false,
      lastValueVisible: false,
    });
    vol.priceScale().applyOptions({ scaleMargins: { top: 0.81, bottom: 0 } });
    vol.setData(
      data.map((x) => ({
        time: x.time,
        value: x.volume,
        color: (x.open > x.close ? down : up) + "55",
      })),
    );
    let rsiPane = false;
    for (const ind of indicators) {
      const osc = ind.kind === "RSI";
      for (const [j, values] of lines(bars, ind.kind, ind.n).entries()) {
        if (!values.length) continue;
        const offset = data.length - values.length;
        const layer = chart.addSeries(
          LineSeries,
          {
            color: ind.color,
            lineWidth: j === 0 ? 2 : 1,
            lineStyle: ind.kind === "Level" || j > 0 ? 2 : 0,
            lastValueVisible: ind.kind === "Level",
            priceLineVisible: false,
            crosshairMarkerVisible: false,
            title: ind.kind === "Level" ? "Уровень" : "",
          },
          osc ? 1 : 0,
        );
        layer.setData(
          values
            .map((value, i) => ({ time: data[i + offset].time, value }))
            .filter((p) => Number.isFinite(p.value)),
        );
        if (osc && !rsiPane) {
          for (const price of [30, 70])
            layer.createPriceLine({
              price,
              color: col("sub"),
              lineWidth: 1,
              lineStyle: 2,
              axisLabelVisible: true,
              title: "RSI",
            });
          rsiPane = true;
        }
      }
    }
    if (rsiPane) chart.panes()[1].setHeight(110);
    const scale = chart.timeScale();
    const prev = anchor.current;
    scale.fitContent();
    if (
      history &&
      period !== 0 &&
      prev &&
      prev.period === period &&
      prev.jump === jump &&
      prev.focus === focus &&
      !(prev.length < period && bars.length >= period)
    ) {
      scale.setVisibleLogicalRange({
        from: distance - prev.from,
        to: distance - prev.to,
      });
    } else if (period && bars.length > period) {
      scale.setVisibleLogicalRange({
        from: bars.length - period,
        to: bars.length - 1,
      });
    }
    let last = scale.getVisibleLogicalRange();
    const host = ref.current;
    // Keep the accessible range aligned with the candles actually visible after a drag.
    const describe = (
      range: ReturnType<typeof scale.getVisibleLogicalRange>,
    ) => {
      if (!range) return;
      const first = bars[Math.max(0, Math.floor(range.from + 0.5))];
      const last = bars[Math.min(bars.length - 1, Math.ceil(range.to - 0.5))];
      if (first && last)
        host.setAttribute(
          "aria-label",
          `Видимые свечи с ${first.event_at} по ${last.event_at}`,
        );
    };
    describe(last);
    scale.subscribeVisibleLogicalRangeChange(describe);
    let touched = false;
    const interact = () => {
      touched = true;
    };
    for (const name of ["pointerdown", "wheel", "touchstart"])
      host.addEventListener(name, interact, true);
    function observe(r: ReturnType<typeof scale.getVisibleLogicalRange>) {
      if (!touched || !r || !last || !h.current) {
        last = r;
        return;
      }
      const older = r.from < last.from - 0.01;
      const newer = r.to > last.to + 0.01;
      last = r;
      if (older && r.from < 18 && h.current.more) void h.current.load(true);
      else if (newer && r.to > bars.length - 18 && h.current.offset)
        void h.current.load(false);
    }
    // At full zoom-out the scale cannot move until the adjacent page arrives.
    // A drag on an already pinned edge therefore emits no visible-range event.
    let origin: number | undefined;
    function begin(e: PointerEvent) {
      origin = e.isPrimary && e.button === 0 ? e.clientX : undefined;
    }
    function pageAtEdge(e: PointerEvent) {
      if (
        origin === undefined ||
        !e.isPrimary ||
        !e.buttons ||
        !last ||
        !h.current
      )
        return;
      const dx = e.clientX - origin;
      if (Math.abs(dx) < 8) return;
      origin = e.clientX;
      if (dx > 0 && last.from <= 0.01 && h.current.more)
        void h.current.load(true);
      if (dx < 0 && last.to >= bars.length - 1.01 && h.current.offset)
        void h.current.load(false);
    }
    if (history) {
      scale.subscribeVisibleLogicalRangeChange(observe);
      host.addEventListener("pointerdown", begin, true);
      host.addEventListener("pointermove", pageAtEdge, true);
    }
    return () => {
      if (history) {
        const r = scale.getVisibleLogicalRange();
        if (r)
          anchor.current = {
            length: bars.length,
            from: distance - r.from,
            to: distance - r.to,
            period,
            jump,
            focus,
          };
        scale.unsubscribeVisibleLogicalRangeChange(observe);
        host.removeEventListener("pointerdown", begin, true);
        host.removeEventListener("pointermove", pageAtEdge, true);
      }
      for (const name of ["pointerdown", "wheel", "touchstart"])
        host.removeEventListener(name, interact, true);
      scale.unsubscribeVisibleLogicalRangeChange(describe);
      chart.remove();
    };
  }, [bars, dark, period, line, indicators, frame, distance, jump, focus]);
  return (
    <>
      <div className="charttools bar">
        <FrameSelect />
        <RangeSelect
          label={frame === "1t" ? "Сделки" : "Свечи"}
          value={period}
          onChange={async (n) => {
            if (!n && history && !(await history.all())) return;
            if (n && n > bars.length && history?.more) void history.load(true);
            change(n);
            refocus((x) => x + 1);
          }}
        />
        <small>UTC</small>
        <div className="right" />
        <IndicatorButton open={editing} toggle={() => toggle(!editing)} />
        <button
          disabled={frame === "1t"}
          title="Вид графика"
          onClick={() => mode(!line)}
        >
          {line ? <CandlestickChart /> : <TrendingUp />}
        </button>
      </div>
      {editing && (
        <IndicatorEditor count={bars.length} price={bars.at(-1)?.close || 0} />
      )}
      {indicators.length > 0 && (
        <div className="study-line">
          {indicators.map((a, i) => (
            <button key={i} onClick={() => toggle(true)}>
              <i style={{ background: a.color }} />
              {a.kind === "Level" ? "Уровень" : a.kind} {a.n}
              {a.kind !== "Level" &&
              bars.length < a.n + (a.kind === "RSI" ? 1 : 0)
                ? " · мало свечей"
                : ""}
            </button>
          ))}
        </div>
      )}
      <div
        className="chart"
        role="img"
        style={
          indicators.some((i) => i.kind === "RSI")
            ? { minHeight: 435 }
            : undefined
        }
        ref={ref}
      />
      <div className="chart-credit">
        TradingView Lightweight Charts™ · Copyright (c) 2026{" "}
        <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">
          TradingView, Inc.
        </a>
      </div>
    </>
  );
}
export function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const min = Math.min(...values),
    range = Math.max(...values) - min || 1;
  return (
    <svg width="70" height="28" viewBox="0 0 70 28">
      <polyline
        points={values
          .map((x, i) =>
            [
              (i * 69) / (values.length - 1),
              25 - ((x - min) * 22) / range,
            ].join(","),
          )
          .join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}
function Quote({ s }: { s: string }) {
  const { symbol, watch, start, end, source, frame } = useDesk();
  const q = useAPI(
    "/v1/bars?" +
      new URLSearchParams({
        symbol: s,
        source,
        start,
        end,
        frame,
        ...windowParams(26),
      }),
    0,
    source !== "sim",
  );
  const rawBars: Bar[] = useMemo(
    () =>
      source === "sim"
        ? trainingBars(s, start, end, frame)
        : q.data?.rows || [],
    [s, source, q.data, start, end, frame],
  );
  const a = rawBars;
  return (
    <div className={"quote " + (s === symbol ? "current" : "")}>
      <button onClick={() => ticker(s)}>
        <span>
          <b>{s}</b>
          <small>{names[s] || "Актив"}</small>
        </span>
        <span className={tone(move(a))}>
          <Spark values={a.slice(-26).map((b) => b.close)} />
        </span>
        <span className="num">
          {fmt(a.at(-1)?.close)}
          <small className={tone(move(a))}>
            {a.length > 1 ? signed(move(a)) + "%" : "—"}
          </small>
        </span>
      </button>
      <button
        className="icon"
        title="Убрать из списка"
        onClick={() => set({ watch: watch.filter((x) => x !== s) })}
      >
        <X />
      </button>
    </div>
  );
}
function Watch() {
  const { watch } = useDesk(),
    [add, toggle] = useState(false);
  return (
    <Panel
      title="Наблюдение"
      tools={
        <button title="Добавить тикер" onClick={() => toggle(!add)}>
          <Plus />
        </button>
      }
    >
      {add && (
        <form
          className="bar padded"
          onSubmit={(e) => {
            e.preventDefault();
            ticker(String(new FormData(e.currentTarget).get("ticker")));
            toggle(false);
          }}
        >
          <input
            autoFocus
            required
            name="ticker"
            placeholder="Например, NFLX"
          />
          <button>Добавить</button>
        </form>
      )}
      <div className="watch">
        {watch.map((s) => (
          <Quote key={s} s={s} />
        ))}
      </div>
    </Panel>
  );
}
export function Chain({
  m,
  pick,
}: {
  m: Market;
  pick?: (x: Contract) => void;
}) {
  const [selected, select] = useState(""),
    exp = m.dates.includes(selected) ? selected : m.dates[0],
    [near, narrow] = useState(true);
  const [greeks, toggle] = useState(false);
  const { rate, div } = useDesk();
  const rows = m.chain.filter(
    (c) => c.expiration === exp && !c.adjusted && c.multiplier === 100,
  );
  const strikeMap = new Map(rows.map((c) => [c.strike + c.right, c]));
  const strikes = Array.from(new Set(rows.map((x) => x.strike))).sort(
    (a, b) => Math.abs(a - m.spot) - Math.abs(b - m.spot),
  );
  const atm = strikes[0],
    shown = (near ? strikes.slice(0, 9) : strikes).sort((a, b) => a - b);
  return (
    <Panel
      title="Опционная цепочка"
      tools={
        <>
          <select
            aria-label="Экспирация"
            value={exp || ""}
            onChange={(e) => select(e.target.value)}
          >
            {m.dates.map((x) => (
              <option key={x} value={x}>
                {date(x)}
              </option>
            ))}
          </select>
          <button
            disabled={!shown.length}
            onClick={() =>
              download(m.source + "-" + m.symbol + "-" + exp, rows)
            }
          >
            Снимок CSV
          </button>
          <button
            disabled={!m.spot}
            className={greeks ? "selected" : ""}
            onClick={() => toggle(!greeks)}
          >
            IV и Δ
          </button>
          <button onClick={() => narrow(!near)}>
            {near ? "Все страйки" : "Около ATM"}
          </button>
        </>
      }
    >
      {shown.length ? (
        <>
          <div className="scroll">
            <table className="chain">
              <thead>
                <tr>
                  <th className="gain">CALL</th>
                  <th>Bid</th>
                  <th>Ask</th>
                  {greeks ? (
                    <>
                      <th>IV, %</th>
                      <th>Δ</th>
                    </>
                  ) : (
                    <th>Спред</th>
                  )}
                  <th>Страйк</th>
                  {greeks ? (
                    <>
                      <th>Δ</th>
                      <th>IV, %</th>
                    </>
                  ) : (
                    <th>Спред</th>
                  )}
                  <th>Bid</th>
                  <th>Ask</th>
                  <th className="loss">PUT</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((k) => {
                  const side = (right: string) => {
                    const c = strikeMap.get(k + right),
                      spread =
                        c?.ask != null && c.bid != null ? c.ask - c.bid : null;
                    const t = days(exp) / 365,
                      v =
                        greeks && c && usable(c)
                          ? iv(m.spot, c, t, rate / 100, div / 100)
                          : null;
                    const delta =
                      v && c
                        ? bs(m.spot, k, t, v, rate / 100, div / 100, c.right)
                            .delta
                        : null;
                    const mid = greeks ? [v ? v * 100 : null, delta] : [spread];
                    const values =
                      right === "C"
                        ? [c?.bid, c?.ask, ...mid]
                        : [...mid.reverse(), c?.bid, c?.ask];
                    const cells = values.map((x, j) => (
                      <td
                        key={j}
                        className={
                          (right === "C" ? k < m.spot : k > m.spot) ? "itm" : ""
                        }
                      >
                        {fmt(x)}
                      </td>
                    ));
                    const action = (
                      <td>
                        {c &&
                          (pick ? (
                            <button
                              disabled={!usable(c) || !days(exp)}
                              title={
                                c.quality +
                                " · " +
                                (c.event_at || "нет времени")
                              }
                              onClick={() => pick(c)}
                            >
                              + {right}
                            </button>
                          ) : c.quality === "ok" ? (
                            <small>●</small>
                          ) : (
                            c.quality
                          ))}
                      </td>
                    );
                    return right === "C" ? (
                      <>
                        {action}
                        {cells}
                      </>
                    ) : (
                      <>
                        {cells}
                        {action}
                      </>
                    );
                  };
                  return (
                    <tr key={k} className={m.spot && atm === k ? "atm" : ""}>
                      {side("C")}
                      <td className="strike">{fmt(k)}</td>
                      {side("P")}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p>
            Снимок {new Date(rows[0].received_at).toLocaleString("ru")} · Только
            стандартные контракты · Качество на момент записи
          </p>
        </>
      ) : (
        empty(
          m.source === "alpaca"
            ? "Alpaca в этой версии поставляет свечи"
            : "Нет цепочки. Загрузите снимок в разделе «Данные».",
        )
      )}
    </Panel>
  );
}
export function MarketHome() {
  const d = useDesk();
  return (
    <MarketWindow
      key={[d.source, d.symbol, d.start, d.end, d.frame].join("/")}
    />
  );
}
function MarketWindow() {
  const studies = useDesk((d) => d.indicators);
  const required = Math.max(
    150,
    ...studies
      .filter((i) => i.kind !== "Level" && i.n > 60)
      .map((i) => i.n + 180),
  );
  const m = useMarket(required),
    history = useHistory(m),
    { bars, offset } = history,
    latest = bars.at(-1),
    spot = latest?.close,
    symbol = m.symbol,
    a = move(bars);
  return (
    <>
      <Grid
        id="market"
        cards={{
          price: (
            <Panel
              title={
                <>
                  {symbol}{" "}
                  <small>
                    　{names[symbol]} · {labelFrame(m.frame)}
                  </small>
                </>
              }
              tools={
                <>
                  <button
                    disabled={!bars.length}
                    title="Скачать текущее окно CSV"
                    onClick={() =>
                      download(
                        m.source +
                          "-" +
                          symbol +
                          "-" +
                          m.frame +
                          (offset ? "-offset" + offset : ""),
                        bars,
                      )
                    }
                  >
                    CSV
                  </button>
                  <a className="btn" href="#data">
                    <ArrowDownToLine />
                    Данные
                  </a>
                </>
              }
            >
              {(history.more || history.archive) && (
                <div className="bar history-controls">
                  <button
                    disabled={history.busy || !history.more}
                    onClick={() => void history.load(true, true)}
                  >
                    Ранее
                  </button>
                  <small>
                    {history.busy
                      ? "Загрузка…"
                      : offset
                        ? "Архив · " + bars.length + " записей"
                        : history.more
                          ? "Тяните график вправо, чтобы увидеть более ранние свечи"
                          : "Вся история за период загружена"}
                  </small>
                  {offset > 0 && (
                    <button
                      disabled={history.busy}
                      onClick={() => void history.load(false, true)}
                    >
                      Новее
                    </button>
                  )}
                  {(history.archive || history.busy) && (
                    <button onClick={history.reset}>К последним</button>
                  )}
                </div>
              )}
              {!latest && (
                <div className="bar charttools padded">
                  <FrameSelect />
                  <a href="#data">Загрузить данные</a>
                </div>
              )}
              {latest ? (
                <>
                  <div className="pricebar">
                    <b className="num">{fmt(spot)}</b>
                    <strong className={tone(a)}>
                      {bars.length > 1 ? signed(a) + "%" : "—"}
                    </strong>
                    <small>
                      {date(latest.event_at)}{" "}
                      {intraday(m.frame) &&
                        frameTime(latest.event_at, m.frame) + " UTC"}
                    </small>
                    <div className="right" />
                    <small>
                      Макс. <b>{fmt(latest.high)}</b>
                    </small>
                    <small>
                      Мин. <b>{fmt(latest.low)}</b>
                    </small>
                    <small>
                      Объём{" "}
                      <b>
                        {latest.volume >= 1e6
                          ? fmt(latest.volume / 1e6, 2) + "M"
                          : latest.volume}
                      </b>
                    </small>
                  </div>
                  <Chart bars={bars} history={history} />
                  {m.frame === "1t" && <TradeTape key={offset} bars={bars} />}
                </>
              ) : (
                empty(
                  m.loading
                    ? "Загрузка…"
                    : m.error ||
                        "Нет сохранённых данных по выбранному тикеру, периоду и интервалу. Проверьте задание в разделе «Данные».",
                )
              )}
            </Panel>
          ),
          watch: <Watch />,
          chain: offset ? (
            <Panel title="Архив">
              <p>
                Чтобы открыть цепочку опционов, вернитесь к последнему окну.
              </p>
            </Panel>
          ) : (
            <Chain
              m={m}
              pick={(c) => {
                if (usable(c) && m.spot && days(c.expiration) > 0)
                  openTrade(m, [{ c, n: 1 }]);
                else notify("Нужны свечи и действующий двусторонний контракт");
              }}
            />
          ),
        }}
      />
    </>
  );
}
export function Data() {
  const d = useDesk(),
    jobs = useAPI("/v1/jobs", 3000),
    [symbol, input] = useState(d.symbol),
    [kind, choose] = useState("bars"),
    [repeat, period] = useState("0"),
    [gaps, report] = useState(""),
    [busy, lock] = useState(false);
  const src = d.source === "sim" ? "demo" : d.source;
  const unsupported = unsupportedVix(src, symbol);
  const invalidDemo =
    src === "demo" && !trainingSymbol(symbol.trim().toUpperCase());
  useEffect(() => input(d.symbol), [d.symbol]);
  useEffect(() => {
    if (src === "alpaca") choose("bars");
  }, [src]);
  async function action(fn: () => Promise<any>) {
    lock(true);
    try {
      await fn();
      await client.invalidateQueries();
      notify("Готово");
    } catch (e) {
      notify(String(e));
    } finally {
      lock(false);
    }
  }
  const bars = {
    source: src,
    symbol: symbol.toUpperCase(),
    frame: d.frame,
    start: d.start,
    end: d.end,
  };
  return (
    <div className="stack">
      <Panel
        title="Управление данными"
        tools={
          <>
            {" "}
            <a href="#settings/providers" className="btn">
              Поставщики данных
            </a>
            <button onClick={() => client.invalidateQueries()}>
              <RefreshCw />
              Обновить
            </button>
          </>
        }
      >
        <form
          className="form padded"
          onSubmit={(e) => {
            e.preventDefault();
            if (invalidDemo || unsupported) return;
            if (
              kind === "bars" &&
              fast(d.frame) &&
              Date.parse(d.end) - Date.parse(d.start) >= 5 * 86400000 &&
              !confirm(
                "За этот период сервер загрузит все отдельные сделки. Это может занять много времени и места на диске. Продолжить?",
              )
            )
              return;
            action(async () => {
              await api(
                "/v1/jobs",
                kind === "chain"
                  ? {
                      source: src,
                      symbol,
                      kind,
                      repeat_seconds: +repeat || null,
                    }
                  : { ...bars, kind },
              );
              set({ source: src });
              ticker(symbol);
            });
          }}
        >
          <label>
            Тикер
            <input
              required
              value={symbol}
              list={src === "demo" ? "demo-symbols" : undefined}
              onChange={(e) => input(e.target.value.toUpperCase())}
            />
          </label>
          <label>
            Поставщик
            <select
              value={src}
              onChange={(e) => {
                set({ source: e.target.value, frame: "1d" });
                choose("bars");
              }}
            >
              {Object.keys(sources)
                .slice(1)
                .map((s) => (
                  <option key={s} value={s}>
                    {sources[s]}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Данные
            <select value={kind} onChange={(e) => choose(e.target.value)}>
              <option value="bars">Свечи и тики</option>
              {src !== "alpaca" && <option value="chain">Опционы</option>}
            </select>
          </label>
          {kind === "bars" ? (
            <>
              <label>
                С
                <input
                  type="date"
                  value={d.start}
                  onChange={(e) => set({ start: e.target.value })}
                />
              </label>
              <label>
                По
                <input
                  type="date"
                  value={d.end}
                  max={day()}
                  onChange={(e) => set({ end: e.target.value })}
                />
              </label>
            </>
          ) : (
            <label>
              Снимок
              <select value={repeat} onChange={(e) => period(e.target.value)}>
                <option value="0">Один раз</option>
                <option value="300">Каждые 5 мин</option>
                <option value="3600">Каждый час</option>
              </select>
            </label>
          )}
          {src === "demo" && (
            <datalist id="demo-symbols">
              {demoList.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          )}
          {unsupported && (
            <div className="wide stack" role="alert">
              <strong className="loss">{vixNotice}</strong>
              <div className="bar">
                <a
                  href="https://datashop.cboe.com/main-channel-tick-data"
                  rel="noreferrer"
                  target="_blank"
                >
                  Внутридневная история Cboe
                </a>
                <span>·</span>
                <a
                  href="https://www.cboe.com/tradable_products/vix/vix_historical_data"
                  rel="noreferrer"
                  target="_blank"
                >
                  Дневные значения VIX
                </a>
              </div>
            </div>
          )}
          {invalidDemo && (
            <div role="alert" className="wide loss">
              В учебном наборе нет тикера «{symbol}». Выберите{" "}
              {demoList.join(", ")} или переключитесь на брокера.
            </div>
          )}
          {kind === "bars" && !unsupported && (
            <IntervalPicker src={src} key={src} />
          )}
          <button
            type="submit"
            disabled={busy || invalidDemo || unsupported}
            className="primary"
          >
            <Download />
            Загрузить
          </button>
        </form>
        <div className="bar padded">
          <button
            disabled={invalidDemo}
            onClick={() => {
              set({ source: src });
              ticker(symbol);
              location.hash = "market";
            }}
          >
            Открыть сохранённые <ChevronRight />
          </button>
          {d.frame === "1m" && (
            <button
              onClick={() =>
                action(async () => {
                  const { frame, ...params } = bars;
                  const x = await api(
                    "/v1/gaps?" + new URLSearchParams(params),
                  );
                  report(
                    "Возможных пропусков: " +
                      x.candidates.length +
                      " · " +
                      x.candidates
                        .slice(0, 8)
                        .map(
                          (v: any) =>
                            v.before_gap + " (" + v.missing_minutes + " мин)",
                        )
                        .join(", "),
                  );
                })
              }
            >
              Проверить пропуски
            </button>
          )}
          <small>{gaps}</small>
        </div>
        <p>
          Wave использует сохранённые данные и запрашивает недостающие даты.
          «Получено» и «Добавлено» относятся к исходным записям. «Результат»
          показывает число свечей или сделок выбранного интервала за весь
          период.
        </p>
      </Panel>
      <Storage />
      <Panel title="Очередь сервера">
        {jobs.data?.length ? (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  {[
                    "Тикер",
                    "Источник",
                    "Тип",
                    "Период",
                    "Статус",
                    "Результат",
                    "Получено",
                    "Добавлено",
                    "Действие",
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {jobs.data.map((j: any) => {
                  const r = j.request;
                  const outcome = jobOutcome(j);
                  return (
                    <tr key={j.id}>
                      <td>
                        <button
                          onClick={() => {
                            set({
                              source: r.source,
                              start: r.start || d.start,
                              end: r.end || d.end,
                              frame: r.frame || "1d",
                            });
                            ticker(r.symbol);
                            location.hash = "market";
                          }}
                        >
                          {r.symbol}
                        </button>
                      </td>
                      <td>{r.source}</td>
                      <td>{r.frame ? labelFrame(r.frame) : "Опционы"}</td>
                      <td>
                        {r.start
                          ? r.start + " – " + r.end
                          : r.repeat_seconds
                            ? r.repeat_seconds + " c"
                            : "Снимок"}
                      </td>
                      <td className={outcome.warn ? "loss" : ""}>
                        {outcome.status}
                        {j.local_days > 0 && j.fetched > 0 && (
                          <small> · частично из базы</small>
                        )}
                      </td>
                      <td>
                        <strong>
                          {j.output_count == null
                            ? "—"
                            : fmt(j.output_count, 0)}
                        </strong>
                      </td>
                      <td>{j.fetched}</td>
                      <td>{j.added}</td>
                      <td>
                        {["queued", "running", "scheduled"].includes(
                          j.state,
                        ) ? (
                          <button
                            onClick={() =>
                              action(() =>
                                api("/v1/jobs/" + j.id, undefined, "DELETE"),
                              )
                            }
                          >
                            Отменить
                          </button>
                        ) : outcome.unsupported ? (
                          <details
                            style={{ maxWidth: 240, whiteSpace: "normal" }}
                          >
                            <summary
                              style={{
                                cursor: "pointer",
                                color: "var(--accent)",
                              }}
                            >
                              Почему?
                            </summary>
                            <div style={{ lineHeight: 1.55, paddingBlock: 8 }}>
                              {vixNotice}{" "}
                              <a
                                href="https://datashop.cboe.com/main-channel-tick-data"
                                target="_blank"
                                rel="noreferrer"
                              >
                                История Cboe
                              </a>
                            </div>
                          </details>
                        ) : (
                          <button
                            onClick={() => action(() => api("/v1/jobs", r))}
                          >
                            Повторить
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          empty(jobs.error?.message || "Пока нет заданий")
        )}
      </Panel>
    </div>
  );
}
