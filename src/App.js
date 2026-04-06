import React, { useEffect, useRef, useState } from "react";

export default function App() {
  const SIM_DURATION = 14.0;
  const CHECK_DAY = 7.0;
  const VOLUME_ML = 50.0;

  const INITIAL_ALGAE_CONC = 500000; // 500,000 cells/mL
  const DEFAULT_DAPHNIA = 4;

  const dt = 0.003;
  const stepsPerFrame = 8;

  const [startNutrientLevel, setStartNutrientLevel] = useState(1);
  const [startAlgaeConc, setStartAlgaeConc] = useState(INITIAL_ALGAE_CONC);
  const [startAlgaeSlider, setStartAlgaeSlider] = useState(50);
  const [startDaphnia, setStartDaphnia] = useState(DEFAULT_DAPHNIA);

  const [nutrient, setNutrient] = useState(1);
  const [algaeConc, setAlgaeConc] = useState(INITIAL_ALGAE_CONC);
  const [daphnia, setDaphnia] = useState(DEFAULT_DAPHNIA);
  const [timeDays, setTimeDays] = useState(0);
  const [running, setRunning] = useState(false);
  const [history, setHistory] = useState([]);

  const dishRef = useRef(null);
  const algaePlotRef = useRef(null);
  const daphniaPlotRef = useRef(null);
  const rafRef = useRef(null);

  const simRef = useRef({
    t: 0,
    nutrient: 1,
    algae: INITIAL_ALGAE_CONC,
    daphnia: DEFAULT_DAPHNIA,
    lastHistoryT: 0,
  });

  const params = {
    muMax: 0.72,
    kN: 0.2,
    mA: 0.05,
    KBase: 1.1e7,
    KBoost: 3.6e7,

    gMax: 6.5e5,
    hA: 5.0e6,
    eD: 0.8,
    mD: 0.022,

    foodHalfSat: 90000,

    nutrientUse: 0.14,
    nutrientRecycleAlgae: 0.12,
    nutrientRecycleGrazing: 0.08,
    nutrientRecycleDaphnia: 0.03,
  };

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function algaeValueToSlider(value) {
    const v = clamp(value, 0, 5000000);

    if (v <= 500000) {
      return (v / 500000) * 50;
    }

    return 50 + ((v - 500000) / (5000000 - 500000)) * 50;
  }

  function sliderToAlgaeValue(slider) {
    const s = clamp(slider, 0, 100);

    if (s <= 50) {
      return (s / 50) * 500000;
    }

    return 500000 + ((s - 50) / 50) * (5000000 - 500000);
  }

  function resetSimulation(
    nextNutrientLevel = startNutrientLevel,
    nextAlgae = startAlgaeConc,
    nextDaphnia = startDaphnia
  ) {
    const nextState = {
      t: 0,
      nutrient: nextNutrientLevel,
      algae: nextAlgae,
      daphnia: nextDaphnia,
      lastHistoryT: 0,
    };

    simRef.current = nextState;
    setTimeDays(0);
    setNutrient(nextNutrientLevel);
    setAlgaeConc(nextAlgae);
    setDaphnia(nextDaphnia);
    setHistory([
      {
        t: 0,
        nutrient: nextNutrientLevel,
        algae: nextAlgae,
        daphnia: nextDaphnia,
      },
    ]);
    setRunning(false);
  }

  useEffect(() => {
    resetSimulation(startNutrientLevel, startAlgaeConc, startDaphnia);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startNutrientLevel, startAlgaeConc, startDaphnia]);

  function derivatives(state) {
    const n = Math.max(0, state.nutrient);
    const a = Math.max(0, state.algae);
    const d = Math.max(0, state.daphnia);

    const nutrientEffect = n / (params.kN + n);
    const carryingCapacity = params.KBase + params.KBoost * nutrientEffect;

    const algalGrowth =
      params.muMax * nutrientEffect * a * Math.max(0, 1 - a / carryingCapacity);

    const grazingPerDaphnia = (params.gMax * a) / (params.hA + a);
    const totalGrazing = grazingPerDaphnia * d;
    const grazingLossPerMl = totalGrazing / VOLUME_ML;

    const nutrientDrawdown =
      params.nutrientUse * (a / INITIAL_ALGAE_CONC) * nutrientEffect;

    const nutrientReturn =
      (params.nutrientRecycleAlgae * (params.mA * a)) / INITIAL_ALGAE_CONC +
      (params.nutrientRecycleGrazing * grazingLossPerMl) / INITIAL_ALGAE_CONC +
      (params.nutrientRecycleDaphnia * (params.mD * d)) / VOLUME_ML;

    const nutrientInput = 0.02;
    const foodIndex =
      grazingLossPerMl / (grazingLossPerMl + params.foodHalfSat);
    const nutrientDrive = 0.25 + 0.85 * nutrientEffect;
    const birthRate = params.eD * (0.35 + 0.65 * foodIndex) * nutrientDrive;
    const crowdingLimit = 65 + 70 * nutrientEffect;

    const dN = nutrientInput + nutrientReturn - nutrientDrawdown;
    const dA = algalGrowth - grazingLossPerMl - params.mA * a;
    const dD = birthRate * d * (1 - d / crowdingLimit) - params.mD * d;

    return [dN, dA, dD];
  }

  function rk4Step(state, dtDays) {
    const [k1N, k1A, k1D] = derivatives(state);

    const s2 = {
      nutrient: state.nutrient + 0.5 * dtDays * k1N,
      algae: state.algae + 0.5 * dtDays * k1A,
      daphnia: state.daphnia + 0.5 * dtDays * k1D,
    };
    const [k2N, k2A, k2D] = derivatives(s2);

    const s3 = {
      nutrient: state.nutrient + 0.5 * dtDays * k2N,
      algae: state.algae + 0.5 * dtDays * k2A,
      daphnia: state.daphnia + 0.5 * dtDays * k2D,
    };
    const [k3N, k3A, k3D] = derivatives(s3);

    const s4 = {
      nutrient: state.nutrient + dtDays * k3N,
      algae: state.algae + dtDays * k3A,
      daphnia: state.daphnia + dtDays * k3D,
    };
    const [k4N, k4A, k4D] = derivatives(s4);

    const next = {
      t: state.t + dtDays,
      nutrient: state.nutrient + (dtDays / 6) * (k1N + 2 * k2N + 2 * k3N + k4N),
      algae: state.algae + (dtDays / 6) * (k1A + 2 * k2A + 2 * k3A + k4A),
      daphnia: state.daphnia + (dtDays / 6) * (k1D + 2 * k2D + 2 * k3D + k4D),
      lastHistoryT: state.lastHistoryT,
    };

    next.nutrient = clamp(next.nutrient, 0, 2.5);
    next.algae = Math.max(0, next.algae);
    next.daphnia = Math.max(0, next.daphnia);

    return next;
  }

  function advanceSimulation() {
    let cur = { ...simRef.current };
    const points = [];
    let lastRecorded = cur.lastHistoryT;

    for (let i = 0; i < stepsPerFrame; i++) {
      cur = rk4Step(cur, dt);

      if (cur.t - lastRecorded >= 0.05 || cur.t >= SIM_DURATION) {
        points.push({
          t: cur.t,
          nutrient: cur.nutrient,
          algae: cur.algae,
          daphnia: cur.daphnia,
        });
        lastRecorded = cur.t;
      }

      if (cur.t >= SIM_DURATION) {
        break;
      }
    }

    cur.lastHistoryT = lastRecorded;
    simRef.current = cur;

    setTimeDays(cur.t);
    setNutrient(cur.nutrient);
    setAlgaeConc(cur.algae);
    setDaphnia(cur.daphnia);

    if (points.length) {
      setHistory((prev) => {
        const next = [...prev, ...points];
        return next.slice(-3000);
      });
    }

    if (cur.t >= SIM_DURATION) {
      setRunning(false);
    }
  }

  useEffect(() => {
    if (!running) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      return;
    }

    function loop() {
      advanceSimulation();
      rafRef.current = requestAnimationFrame(loop);
    }

    rafRef.current = requestAnimationFrame(loop);

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  function drawDish() {
    const canvas = dishRef.current;
    if (!canvas) return;

    canvas.width = 980;
    canvas.height = 620;
    const ctx = canvas.getContext("2d");

    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const R = Math.min(w, h) / 2 - 40;

    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "#94a3b8";
    ctx.lineWidth = 6;
    ctx.stroke();

    function randomPointInDish() {
      const r = Math.sqrt(Math.random()) * (R - 10);
      const theta = Math.random() * Math.PI * 2;
      return {
        x: cx + r * Math.cos(theta),
        y: cy + r * Math.sin(theta),
      };
    }

    const algaeDots = clamp(Math.round((algaeConc / 5000000) * 800), 20, 1000);

    for (let i = 0; i < algaeDots; i++) {
      const p = randomPointInDish();
      ctx.fillStyle = "rgba(34,197,94,0.55)";
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    const daphniaDots = clamp(Math.round(daphnia), 0, 140);
    for (let i = 0; i < daphniaDots; i++) {
      const p = randomPointInDish();
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(((Math.random() - 0.5) * Math.PI) / 5);
      ctx.beginPath();
      ctx.ellipse(0, 0, 7.5, 5.0, 0, 0, Math.PI * 2);
      ctx.fillStyle = "#f97316";
      ctx.fill();
      ctx.restore();
    }

    ctx.fillStyle = "#0f172a";
    ctx.font = "16px system-ui, -apple-system, sans-serif";
    ctx.fillText(`Time: ${timeDays.toFixed(2)} days`, 18, 28);
    ctx.fillText(`Nutrient level: ${nutrient.toFixed(2)}x`, 18, 52);
    ctx.fillText(
      `Algae: ${Math.round(algaeConc).toLocaleString()} cells/mL`,
      18,
      76
    );
    ctx.fillText(
      `Total algae in 50 mL jar: ${Math.round(
        algaeConc * VOLUME_ML
      ).toLocaleString()} cells`,
      18,
      100
    );
    ctx.fillText(`Daphnia: ${Math.round(daphnia)}`, 18, 124);
    ctx.fillStyle = "#0369a1";
    ctx.fillText(
      `Week 1 check at day ${CHECK_DAY.toFixed(0)} (plots marked below)`,
      18,
      152
    );
  }

  function drawPlot(canvasRef, hist, options) {
    const canvas = canvasRef.current;
    if (!canvas) return;

    canvas.width = 980;
    canvas.height = 240;
    const ctx = canvas.getContext("2d");

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const margin = { l: 72, r: 22, t: 14, b: 42 };
    const W = canvas.width - margin.l - margin.r;
    const H = canvas.height - margin.t - margin.b;

    const valueFn = options.valueFn;
    const values = hist.length ? hist.map(valueFn) : [0];
    const vmax = Math.max(...values, 1);
    const Ymax = vmax * 1.15;

    const sx = (t) => margin.l + (t / SIM_DURATION) * W;
    const sy = (v) => margin.t + (1 - v / Ymax) * H;

    ctx.strokeStyle = "#eef2f7";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i <= 5; i++) {
      const y = margin.t + (i / 5) * H;
      ctx.moveTo(margin.l, y);
      ctx.lineTo(margin.l + W, y);
    }
    ctx.stroke();

    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(margin.l, margin.t);
    ctx.lineTo(margin.l, margin.t + H);
    ctx.lineTo(margin.l + W, margin.t + H);
    ctx.stroke();

    const weekX = sx(CHECK_DAY);
    ctx.setLineDash([7, 5]);
    ctx.strokeStyle = "#64748b";
    ctx.beginPath();
    ctx.moveTo(weekX, margin.t);
    ctx.lineTo(weekX, margin.t + H);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = "#64748b";
    ctx.font = "12px system-ui, -apple-system, sans-serif";
    ctx.fillText("Week 1", weekX - 18, margin.t + 10);

    ctx.fillStyle = "#374151";
    ctx.font = "12px system-ui, -apple-system, sans-serif";
    for (let i = 0; i <= 5; i++) {
      const v = Ymax * (1 - i / 5);
      const y = margin.t + (i / 5) * H;
      ctx.fillText(options.formatY(v), 8, y + 4);
    }

    for (let day = 0; day <= SIM_DURATION; day++) {
      const x = sx(day);
      ctx.fillText(String(day), x - 5, margin.t + H + 20);
      ctx.beginPath();
      ctx.moveTo(x, margin.t + H);
      ctx.lineTo(x, margin.t + H + 6);
      ctx.stroke();
    }

    if (hist.length >= 2) {
      ctx.beginPath();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = options.color;
      hist.forEach((pt, i) => {
        const x = sx(pt.t);
        const y = sy(valueFn(pt));
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }

    ctx.fillStyle = options.color;
    ctx.fillRect(canvas.width - 170, margin.t + 7, 11, 11);
    ctx.fillStyle = "#334155";
    ctx.font = "13px system-ui, -apple-system, sans-serif";
    ctx.fillText(options.label, canvas.width - 150, margin.t + 17);
    ctx.fillText("Time (days)", margin.l + W / 2 - 30, canvas.height - 12);
  }

  useEffect(() => {
    drawDish();
    drawPlot(algaePlotRef, history, {
      color: "#22c55e",
      label: "Algae (cells/mL)",
      valueFn: (pt) => pt.algae / 1e6,
      formatY: (v) => v.toFixed(1),
    });
    drawPlot(daphniaPlotRef, history, {
      color: "#f97316",
      label: "Daphnia (count)",
      valueFn: (pt) => pt.daphnia,
      formatY: (v) => Math.round(v).toString(),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeDays, nutrient, algaeConc, daphnia, history]);

  function startPause() {
    if (!running && simRef.current.t >= SIM_DURATION) {
      resetSimulation(startNutrientLevel, startAlgaeConc, startDaphnia);
      setRunning(true);
      return;
    }
    setRunning((r) => !r);
  }

  function resetAll() {
    resetSimulation(startNutrientLevel, startAlgaeConc, startDaphnia);
  }

  return (
    <div style={styles.container}>
      <style>{css}</style>

      <h2 style={{ marginBottom: 6 }}>Algae–Daphnia Trophic Cascade Model</h2>
      <p style={styles.smallText}>
        This version uses nutrients as the base resource, algae as the
        intermediate trophic level, and Daphnia as the higher trophic level that
        consume the algae. The culture jar is 50 mL total, the algae start at
        500,000 cells/mL, and the simulation runs for 14 days with a one-week
        check marked on the plots.
      </p>

      <div style={styles.row}>
        <div style={styles.colCard}>
          <canvas ref={dishRef} style={{ width: "100%", height: 380 }} />

          <div style={styles.controlRow}>
            <button
              onClick={startPause}
              style={{
                ...styles.button,
                background: running ? "#ef4444" : "#0369a1",
                color: "#fff",
              }}
            >
              {running
                ? "Pause"
                : timeDays >= SIM_DURATION
                ? "Restart"
                : "Start"}
            </button>
            <button onClick={resetAll} style={styles.button}>
              Reset
            </button>
          </div>

          <div style={styles.legend}>
            <div>
              <span style={{ ...styles.dot, background: "#22c55e" }} />
              Algae
            </div>
            <div>
              <span style={{ ...styles.dot, background: "#f97316" }} />
              Daphnia
            </div>
          </div>

          <div style={styles.note}>
            <div>
              Time:{" "}
              <strong>
                {timeDays.toFixed(2)} / {SIM_DURATION}
              </strong>{" "}
              days{timeDays >= SIM_DURATION ? " (finished)" : ""}
            </div>
            <div style={{ marginTop: 4 }}>
              Nutrient: <strong>{nutrient.toFixed(2)}x</strong>
            </div>
            <div style={{ marginTop: 4 }}>
              Algae: <strong>{Math.round(algaeConc).toLocaleString()}</strong>{" "}
              cells/mL
            </div>
            <div style={{ marginTop: 4 }}>
              Daphnia: <strong>{Math.round(daphnia)}</strong>
            </div>
          </div>
        </div>

        <div style={styles.colCard}>
          <h4 style={styles.sectionTitle}>Controls</h4>

          <div style={{ marginBottom: 14 }}>
            <div style={styles.smallText}>Starting nutrient level</div>

            <input
              type="range"
              min={0}
              max={2}
              step={0.05}
              value={startNutrientLevel}
              disabled={running}
              onChange={(e) => setStartNutrientLevel(+e.target.value)}
              style={{ width: "100%" }}
            />

            <div style={styles.smallText}>
              Level: <strong>{startNutrientLevel.toFixed(2)}x</strong>
            </div>

            <div style={styles.smallText}>
              Quick:{" "}
              <button
                style={styles.quickBtn}
                onClick={() => setStartNutrientLevel(0)}
                disabled={running}
              >
                0x
              </button>{" "}
              <button
                style={styles.quickBtn}
                onClick={() => setStartNutrientLevel(1)}
                disabled={running}
              >
                1x
              </button>{" "}
              <button
                style={styles.quickBtn}
                onClick={() => setStartNutrientLevel(2)}
                disabled={running}
              >
                2x
              </button>
            </div>
          </div>

          <div style={{ marginBottom: 14 }}>
            <div style={styles.smallText}>Starting algae concentration</div>

            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={startAlgaeSlider}
              disabled={running}
              onChange={(e) => {
                const sliderValue = +e.target.value;
                const algaeValue = sliderToAlgaeValue(sliderValue);
                setStartAlgaeSlider(sliderValue);
                setStartAlgaeConc(algaeValue);
              }}
              style={{ width: "100%" }}
            />

            <div style={styles.smallText}>
              Algae:{" "}
              <strong>{Math.round(startAlgaeConc).toLocaleString()}</strong>{" "}
              cells/mL
            </div>

            <div style={styles.smallText}>
              Scale: 0 to 5,000,000 with 500,000 in the middle
            </div>

            <div style={styles.smallText}>
              Quick:{" "}
              <button
                style={styles.quickBtn}
                onClick={() => {
                  setStartAlgaeSlider(algaeValueToSlider(0));
                  setStartAlgaeConc(0);
                }}
                disabled={running}
              >
                0
              </button>{" "}
              <button
                style={styles.quickBtn}
                onClick={() => {
                  setStartAlgaeSlider(algaeValueToSlider(500000));
                  setStartAlgaeConc(500000);
                }}
                disabled={running}
              >
                500k
              </button>{" "}
              <button
                style={styles.quickBtn}
                onClick={() => {
                  setStartAlgaeSlider(algaeValueToSlider(5000000));
                  setStartAlgaeConc(5000000);
                }}
                disabled={running}
              >
                5M
              </button>
            </div>
          </div>

          <div style={{ marginBottom: 14 }}>
            <div style={styles.smallText}>Starting daphnia count</div>

            <input
              type="range"
              min={0}
              max={80}
              step={1}
              value={startDaphnia}
              disabled={running}
              onChange={(e) => setStartDaphnia(+e.target.value)}
              style={{ width: "100%" }}
            />

            <div style={styles.smallText}>
              Daphnia: <strong>{Math.round(startDaphnia)}</strong>
            </div>
            <div style={{ ...styles.smallText, marginTop: 6 }}>
              Set this before pressing Start to test stronger top-down grazing.
            </div>
          </div>

          <div style={styles.note}>
            Model notes: algal growth is nutrient-limited and crowding-limited;
            Daphnia grazing follows a Holling type II response; reproduction is
            tied to food intake; mortality and nutrient recycling are built in.
          </div>

          <div style={styles.note}>
            Teaching note: change the starting nutrient level to see bottom-up
            effects, and change the starting Daphnia count to see top-down
            effects. Press Start to let the model predict forward from those
            initial conditions.
          </div>
        </div>
      </div>

      <div style={{ marginTop: 12, ...styles.colCard }}>
        <h4 style={styles.sectionTitle}>Time-series</h4>

        <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 14 }}>
          <div>
            <div style={styles.smallText}>Algae (green)</div>
            <canvas ref={algaePlotRef} style={{ width: "100%", height: 220 }} />
          </div>

          <div>
            <div style={styles.smallText}>Daphnia (orange)</div>
            <canvas
              ref={daphniaPlotRef}
              style={{ width: "100%", height: 220 }}
            />
          </div>
        </div>

        <div style={{ ...styles.smallText, marginTop: 8 }}>
          The dashed vertical line marks the one-week check at day 7.
        </div>
      </div>
    </div>
  );
}

const styles = {
  container: {
    fontFamily:
      'system-ui, -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif',
    background: "#f1f5f9",
    margin: 14,
    color: "#0f172a",
  },
  row: {
    display: "flex",
    gap: 12,
    alignItems: "flex-start",
    flexWrap: "wrap",
  },
  colCard: {
    flex: 1,
    minWidth: 320,
    background: "#fff",
    padding: 14,
    borderRadius: 12,
    boxShadow: "0 1px 8px rgba(2, 6, 23, 0.07)",
  },
  smallText: {
    fontSize: 13,
    color: "#374151",
  },
  button: {
    padding: "7px 11px",
    borderRadius: 8,
    border: "none",
    cursor: "pointer",
  },
  quickBtn: {
    background: "#e2e8f0",
    borderRadius: 7,
    padding: "4px 9px",
    cursor: "pointer",
    border: "none",
  },
  legend: {
    display: "flex",
    gap: 14,
    marginTop: 10,
    fontSize: 13,
    alignItems: "center",
    flexWrap: "wrap",
  },
  dot: {
    display: "inline-block",
    width: 10,
    height: 10,
    borderRadius: "50%",
    marginRight: 6,
    verticalAlign: "middle",
  },
  controlRow: {
    display: "flex",
    gap: 8,
    alignItems: "center",
    marginTop: 8,
    flexWrap: "wrap",
  },
  sectionTitle: {
    margin: "0 0 10px 0",
  },
  note: {
    marginTop: 8,
    padding: "10px 12px",
    borderRadius: 10,
    background: "#f8fafc",
    border: "1px solid #e2e8f0",
    fontSize: 13,
    color: "#374151",
  },
};

const css = `
  canvas {
    width: 100%;
    height: auto;
    display: block;
    border-radius: 8px;
    border: 1px solid #e2e8f0;
    background: #fff;
  }

  input[type="range"] {
    margin-top: 8px;
  }

  button:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
`;
