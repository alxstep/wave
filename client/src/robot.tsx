import { tr } from "./i18n.ts";
import { useState, useEffect, useRef } from "react";
import { account } from "./paper";
import { Report } from "./lab";
import { Panel, Metric, fmt, useDesk, Num, empty } from "./core";
import { useMarket, type Bar } from "./market";
import { type simulate } from "./learn";
import { Plot } from "./plot";
export function Robot() {
  const m = useMarket(10000);
  if (m.frame !== "1d" || m.bars.length < 80)
    return empty(tr("Select at least 80 daily bars for training."));
  return (
    <>
      {m.more && (
        <p>
          {tr("Results use the last 10,000 records in the selected period.")}
        </p>
      )}
      <Study
        bars={m.bars}
        key={[m.source, m.symbol, m.bars.length, m.bars.at(-1)?.event_at].join(
          "/",
        )}
      />
    </>
  );
}
function Study({ bars }: { bars: Bar[] }) {
  const { symbol, capital, limit, rate, div, fee } = useDesk(),
    { halted } = account();
  const [mode, choose] = useState("stock"),
    [threshold, setT] = useState(53),
    [warm, setW] = useState(60),
    [allocation, setA] = useState(25),
    [bps, setB] = useState(5),
    [vol, setV] = useState(25);
  const [data, store] = useState<ReturnType<typeof simulate>>(),
    [status, change] = useState(""),
    ref = useRef<Worker | null>(null);
  const params = {
    mode,
    capital,
    threshold,
    warm,
    allocation,
    bps,
    vol,
    limit,
    rate,
    div,
    fee,
  };
  useEffect(() => {
    store(undefined);
    change("");
    return () => ref.current?.terminate();
  }, [
    mode,
    capital,
    threshold,
    warm,
    allocation,
    bps,
    vol,
    limit,
    rate,
    div,
    fee,
    bars,
  ]);
  useEffect(() => {
    if (halted) {
      ref.current?.terminate();
      change(tr("New entries are paused. Enable them in Portfolio."));
    } else change("");
  }, [halted]);
  function run() {
    ref.current?.terminate();
    const worker = new Worker(new URL("./compute.worker.ts", import.meta.url), {
      type: "module",
    });
    ref.current = worker;
    change(tr("Training…"));
    worker.onmessage = (e) => {
      store(e.data);
      worker.terminate();
      change(tr("Calculation complete"));
    };
    worker.onerror = () => {
      change(tr("Calculation failed"));
      worker.terminate();
    };
    worker.postMessage({ bars, params });
  }
  return (
    <div className="stack">
      <Panel
        title={symbol + tr(" · ML simulator")}
        tools={
          <>
            <small>{status}</small>
            <button
              className="primary"
              onClick={run}
              disabled={halted || status === tr("Training…")}
            >
              {tr("Run simulation")}{" "}
            </button>
          </>
        }
      >
        <div className="form padded">
          <label>
            {tr("Actions")}{" "}
            <select value={mode} onChange={(e) => choose(e.target.value)}>
              <option value="stock">{tr("Underlying / cash")}</option>
              <option value="option">{tr("Call / put / cash")}</option>
            </select>
          </label>
          <Num
            label={tr("Threshold, %")}
            min={51}
            max={99}
            value={threshold}
            update={setT}
          />
          <Num
            label={tr("Warm-up, days")}
            min={30}
            max={bars.length - 10}
            value={warm}
            update={setW}
          />
          <Num
            label={tr("Account allocation, %")}
            min={1}
            max={100}
            value={allocation}
            update={setA}
          />
          <Num
            label={tr("Costs, bps")}
            min={0}
            max={1000}
            value={bps}
            update={setB}
          />
          {mode === "option" && (
            <Num
              label={tr("Model IV, %")}
              min={1}
              max={200}
              value={vol}
              update={setV}
            />
          )}
        </div>
        <p>
          {tr(
            "Logistic regression updates as each outcome becomes known. Features include 1-, 5- and 20-day returns and the change since the open. The target is a rise between the next two opens. The model generates signals after the close. Trades run in a separate historical simulation and leave the paper account unchanged.",
          )}{" "}
        </p>
        <p>
          {mode === "stock"
            ? tr("Buy the underlying at or above the threshold. Exit below it.")
            : tr("Buy a call at probabilities of at least ") +
              threshold +
              tr("% and a put at or below ") +
              (100 - threshold) +
              tr(
                "%. Otherwise, stay in cash. Hold one batch of 14-day ATM contracts until the first close on or after expiration. Premiums are theoretical. Limit of ",
              ) +
              fmt(limit) +
              tr(" USD and up to 100 contracts.")}
        </p>
      </Panel>
      {data && (
        <>
          <Panel title={tr("After warm-up")}>
            <div className="metrics">
              <Metric label={tr("Known outcomes")} value={data.model.count} />
              <Metric
                label={tr("Accuracy at 50%")}
                value={fmt(data.model.hit, 1) + "%"}
              />
              <Metric
                label={tr("Always predict up")}
                value={fmt(data.model.base, 1) + "%"}
              />
              <Metric
                label={tr("Brier score")}
                value={fmt(data.model.brier, 4)}
              />
            </div>
            <Plot
              series="daily"
              x={data.model.probs.slice(warm).map((_, i) => i + warm)}
              sets={[
                {
                  title: tr("Estimated probability of a rise, % · bar number"),
                  color: "var(--accent)",
                  values: data.model.probs.slice(warm).map((x) => x * 100),
                },
                {
                  title: tr("Threshold"),
                  color: "var(--up)",
                  values: data.model.probs.slice(warm).map(() => threshold),
                },
              ]}
              zero={false}
            />
            <p>
              {tr(
                "Accuracy measures next-day direction. Trade outcomes may differ. Tuning on the same series risks overfitting.",
              )}{" "}
            </p>
          </Panel>
          <Report bars={bars} result={data.result} capital={capital} />
        </>
      )}
    </div>
  );
}
