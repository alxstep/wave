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
    return empty("Для обучения выберите не менее 80 дневных свечей.");
  return (
    <>
      {m.more && (
        <p>Расчёт выполнен по последним 10 000 записям выбранного периода.</p>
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
      change("Входы остановлены. Разрешите их в портфеле.");
    } else change("");
  }, [halted]);
  function run() {
    ref.current?.terminate();
    const worker = new Worker(new URL("./compute.worker.ts", import.meta.url), {
      type: "module",
    });
    ref.current = worker;
    change("Обучение…");
    worker.onmessage = (e) => {
      store(e.data);
      worker.terminate();
      change("Расчёт завершён");
    };
    worker.onerror = () => {
      change("Ошибка расчёта");
      worker.terminate();
    };
    worker.postMessage({ bars, params });
  }
  return (
    <div className="stack">
      <Panel
        title={symbol + " · ML-симулятор"}
        tools={
          <>
            <small>{status}</small>
            <button
              className="primary"
              onClick={run}
              disabled={halted || status === "Обучение…"}
            >
              Запустить симуляцию
            </button>
          </>
        }
      >
        <div className="form padded">
          <label>
            Действия
            <select value={mode} onChange={(e) => choose(e.target.value)}>
              <option value="stock">Актив / кэш</option>
              <option value="option">Call / Put / кэш</option>
            </select>
          </label>
          <Num
            label="Порог, %"
            min={51}
            max={99}
            value={threshold}
            update={setT}
          />
          <Num
            label="Прогрев, дней"
            min={30}
            max={bars.length - 10}
            value={warm}
            update={setW}
          />
          <Num
            label="Доля счёта, %"
            min={1}
            max={100}
            value={allocation}
            update={setA}
          />
          <Num
            label="Издержки, б.п."
            min={0}
            max={1000}
            value={bps}
            update={setB}
          />
          {mode === "option" && (
            <Num
              label="Модельная IV, %"
              min={1}
              max={200}
              value={vol}
              update={setV}
            />
          )}
        </div>
        <p>
          Логистическая регрессия обновляется после появления каждой известной
          метки. Входные признаки — доходности за 1, 5 и 20 дней и движение от
          открытия. Цель — рост между двумя следующими открытиями. Сигнал
          считается после закрытия. Сделки выполняются автоматически в отдельном
          историческом прогоне, без изменения учебного счёта.
        </p>
        <p>
          {mode === "stock"
            ? "При достижении порога покупается актив. Ниже порога позиция закрывается."
            : "При вероятности от " +
              threshold +
              "% покупается Call, до " +
              (100 - threshold) +
              "% — Put. В остальных случаях без входа. Один пакет 14-дневных ATM-контрактов до первого закрытия на дату экспирации или позднее. Премия теоретическая. Лимит " +
              fmt(limit) +
              " $, до 100 контрактов."}
        </p>
      </Panel>
      {data && (
        <>
          <Panel title="Проверка после прогрева">
            <div className="metrics">
              <Metric label="Известных меток" value={data.model.count} />
              <Metric
                label="Точность при 50%"
                value={fmt(data.model.hit, 1) + "%"}
              />
              <Metric
                label="Всегда рост"
                value={fmt(data.model.base, 1) + "%"}
              />
              <Metric label="Ошибка Брайера" value={fmt(data.model.brier, 4)} />
            </div>
            <Plot
              series="daily"
              x={data.model.probs.slice(warm).map((_, i) => i + warm)}
              sets={[
                {
                  title: "Оценка вероятности роста, % · номер свечи",
                  color: "var(--accent)",
                  values: data.model.probs.slice(warm).map((x) => x * 100),
                },
                {
                  title: "Порог",
                  color: "var(--up)",
                  values: data.model.probs.slice(warm).map(() => threshold),
                },
              ]}
              zero={false}
            />
            <p>
              Качество модели измеряется для однодневного направления. Результат
              сделки может отличаться. Подбор параметров по этому же ряду
              создаёт риск переобучения.
            </p>
          </Panel>
          <Report bars={bars} result={data.result} capital={capital} />
        </>
      )}
    </div>
  );
}
