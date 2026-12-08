import { useEffect, useMemo, useState } from "react";

const DEFAULT_CIRCUIT = "https://www.tinkercad.com/things/aDqApcWwKM6-mighty-lahdi-crift?sharecode=7iyjgjQDSxm0Cu7BTiHojlbF5giV6TS23F4EwBkmWnA";
const STORAGE_KEY = "hydroos:tinkercad-demo:v1";
const readSaved = () => {
  try { return JSON.parse(sessionStorage.getItem(STORAGE_KEY) || "{}"); } catch { return {}; }
};

function makeReading(previous = {}) {
  const drift = (value, range, min, max) => Math.max(min, Math.min(max, Number((value + (Math.random() - 0.5) * range).toFixed(1))));
  return {
    at: Date.now(),
    soil: drift(previous.soil ?? 42, 8, 18, 78),
    tank: drift(previous.tank ?? 64, 6, 12, 98),
    flow: drift(previous.flow ?? 18, 5, 0, 42),
    ph: drift(previous.ph ?? 7.2, 0.5, 6, 9.5),
    turbidity: drift(previous.turbidity ?? 2.1, 1.2, 0.2, 12),
    chlorine: drift(previous.chlorine ?? 0.35, 0.12, 0.05, 1),
    tds: drift(previous.tds ?? 280, 35, 80, 900),
    valve: Math.random() > 0.12 ? "Open" : "Closed",
  };
}

function MiniLine({ values, color = "#0d9488" }) {
  if (!values.length) return null;
  const points = values.map((v, i) => `${values.length === 1 ? 50 : i / (values.length - 1) * 100},${95 - Math.max(0, Math.min(100, v)) * 0.9}`).join(" ");
  return <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-12 w-full overflow-visible"><polyline points={points} fill="none" stroke={color} strokeWidth="2.8" vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round"/></svg>;
}

export function TinkercadDemoControl({ section = "HydroOS" }) {
  const [url, setUrl] = useState(() => readSaved().url || DEFAULT_CIRCUIT);
  const [sessionOpen, setSessionOpen] = useState(() => Boolean(readSaved().sessionOpen));
  const [demoOn, setDemoOn] = useState(() => Boolean(readSaved().demoOn));
  const [history, setHistory] = useState(() => { const saved = readSaved(); return Array.isArray(saved.history) ? saved.history : []; });
  const [notice, setNotice] = useState("");
  const [popup, setPopup] = useState(() => {
    try { return window.__hydroosTinkercadPopup || null; } catch { return null; }
  });

  useEffect(() => {
    try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ url, sessionOpen, demoOn, history: history.slice(-30) })); } catch {}
  }, [url, sessionOpen, demoOn, history]);

  useEffect(() => {
    if (!demoOn) return undefined;
    const timer = window.setInterval(() => {
      setHistory(current => [...current, makeReading(current[current.length - 1])].slice(-30));
    }, 2000);
    return () => window.clearInterval(timer);
  }, [demoOn]);

  useEffect(() => {
    const activePopup = popup || window.__hydroosTinkercadPopup || null;
    if (!activePopup || !sessionOpen) return undefined;
    const timer = window.setInterval(() => {
      try {
        if (activePopup.closed) {
          window.__hydroosTinkercadPopup = null;
          setPopup(null);
          setSessionOpen(false);
          setDemoOn(false);
          setNotice("Tinkercad window closed. Demo simulation stopped.");
        }
      } catch {}
    }, 1000);
    return () => window.clearInterval(timer);
  }, [popup, sessionOpen]);

  const latest = history[history.length - 1];
  const values = useMemo(() => ({
    soil: history.map(x => x.soil), tank: history.map(x => x.tank),
    ph: history.map(x => x.ph * 10), turbidity: history.map(x => x.turbidity * 8),
  }), [history]);

  function connect() {
    if (!/^https:\/\/www\.tinkercad\.com\/things\//i.test(url.trim())) {
      setNotice("Enter a valid public Tinkercad circuit URL first.");
      return;
    }
    const opened = window.open(url.trim(), "hydroos-tinkercad-circuit");
    if (!opened) {
      setNotice("Your browser blocked the popup. Allow popups for HydroOS, then try again.");
      return;
    }
    window.__hydroosTinkercadPopup = opened;
    setPopup(opened);
    setSessionOpen(true);
    setDemoOn(true);
    setNotice("Tinkercad session launched. HydroOS Demo Simulation is running (generated demo values, not circuit sensor telemetry).");
    setHistory(current => current.length ? current : [makeReading()]);
  }

  function stop() {
    setDemoOn(false);
    setSessionOpen(false);
    const activePopup = popup || window.__hydroosTinkercadPopup;
    if (activePopup && !activePopup.closed) { try { activePopup.close(); } catch {} }
    window.__hydroosTinkercadPopup = null;
    setPopup(null);
    setNotice("Demo simulation stopped. Existing hardware telemetry remains available.");
  }

  const metricCards = [
    ["Soil moisture", latest ? `${latest.soil.toFixed(1)}%` : "—", values.soil, "#0d9488"],
    ["Tank level", latest ? `${latest.tank.toFixed(1)}%` : "—", values.tank, "#0284c7"],
    ["Water flow", latest ? `${latest.flow.toFixed(1)} L/min` : "—", values.tank, "#7c3aed"],
    ["pH", latest ? latest.ph.toFixed(1) : "—", values.ph, "#0d9488"],
    ["Turbidity", latest ? `${latest.turbidity.toFixed(1)} NTU` : "—", values.turbidity, "#d97706"],
    ["Chlorine", latest ? `${latest.chlorine.toFixed(2)} mg/L` : "—", values.ph, "#0891b2"],
    ["TDS", latest ? `${Math.round(latest.tds)} ppm` : "—", values.turbidity, "#7c3aed"],
    ["Valve status", latest?.valve || "—", values.soil, "#0d9488"],
  ];

  return (
    <section className="mb-6 overflow-hidden rounded-2xl border border-teal-200 bg-white shadow-sm" aria-label="Tinkercad simulation control">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0d3b36] px-4 py-3 text-white sm:px-5">
        <div><p className="text-sm font-bold">Tinkercad Circuit · Shared Simulation Control</p><p className="text-xs text-teal-100">Shared by Irrigation Overview, Water Tank and Water Quality</p></div>
        <div className="flex flex-wrap gap-2 text-[11px] font-semibold">
          <span className={`rounded-full px-3 py-1 ${sessionOpen ? "bg-emerald-300 text-emerald-950" : "bg-white/15 text-white"}`}>● Tinkercad Session {sessionOpen ? "Open" : "Closed"}</span>
          <span className={`rounded-full px-3 py-1 ${demoOn ? "bg-emerald-300 text-emerald-950" : "bg-white/15 text-white"}`}>● HydroOS Demo {demoOn ? "ON" : "OFF"}</span>
          <span className="rounded-full bg-sky-100 px-3 py-1 text-sky-950">Verified Hardware · Ready</span>
        </div>
      </div>
      <div className="grid gap-4 p-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(280px,.9fr)] sm:p-5">
        <div className="min-w-0">
          <label className="mb-1 block text-xs font-bold text-slate-600" htmlFor="hydroos-tinkercad-url">Public Tinkercad circuit link</label>
          <input id="hydroos-tinkercad-url" type="url" value={url} onChange={e => setUrl(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100" placeholder="https://www.tinkercad.com/things/…" />
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={connect} className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-bold text-white hover:bg-teal-800">Open &amp; Connect</button>
            <button type="button" onClick={stop} disabled={!demoOn && !sessionOpen} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-40">Disconnect / Stop Simulation</button>
            <a href={url} target="_blank" rel="noreferrer" className="rounded-lg border border-teal-200 px-4 py-2 text-sm font-semibold text-teal-800">Open link ↗</a>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-slate-500">The Tinkercad window and HydroOS demo stream are controlled separately from verified hardware. Browser security does not expose Tinkercad's internal sensor values to this page; these charts use labelled HydroOS-generated demo readings.</p>
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="flex items-center justify-between gap-2"><strong className="text-sm text-slate-800">Live demo telemetry · {section}</strong><span className={`text-xs font-bold ${demoOn ? "text-emerald-700" : "text-slate-500"}`}>{demoOn ? "UPDATING · 2s" : "STANDBY"}</span></div>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {metricCards.map(([label, value, series, color]) => <div key={label} className="min-w-0 rounded-lg border border-slate-200 bg-white p-2"><span className="block text-[10px] font-semibold text-slate-500">{label}</span><strong className="mt-1 block truncate text-base text-slate-900">{value}</strong><MiniLine values={series} color={color}/></div>)}
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-white p-3"><strong className="text-xs text-slate-700">Recent demo readings · bar chart</strong><div className="mt-3 flex h-20 items-end gap-1.5 border-b border-slate-200">{history.slice(-12).map(reading => <div key={reading.at} title={new Date(reading.at).toLocaleTimeString()} className="min-w-0 flex-1 rounded-t bg-teal-600" style={{height: Math.max(5, reading.tank * .72) + "px"}} />)}</div><p className="mt-1 text-[10px] text-slate-400">Tank level (%) · latest 12 samples</p></div>
              <div className="rounded-lg border border-slate-200 bg-white p-3"><strong className="text-xs text-slate-700">Tank fill · pie chart</strong><div className="mt-2 flex items-center gap-4"><div className="grid h-16 w-16 shrink-0 place-items-center rounded-full" style={{background: "conic-gradient(#0d9488 " + (latest?.tank || 0) + "%, #e2e8f0 0)"}}><div className="grid h-10 w-10 place-items-center rounded-full bg-white text-[10px] font-bold text-slate-700">{latest ? Math.round(latest.tank) + "%" : "—"}</div></div><div className="text-[11px] leading-5 text-slate-500"><p>Filled: {latest ? latest.tank.toFixed(1) : "—"}%</p><p>Empty: {latest ? (100-latest.tank).toFixed(1) : "—"}%</p><p>Quality: {latest ? (latest.ph >= 6.5 && latest.ph <= 8.5 && latest.turbidity <= 5 && latest.chlorine >= .2 && latest.chlorine <= .5 ? "Normal" : "Check") : "—"}</p></div></div></div>
            </div>
            <div className="mt-3 flex items-center justify-between text-[11px] text-slate-500"><span>Readings: {history.length}</span><span>{latest ? new Date(latest.at).toLocaleTimeString() : "No demo readings yet"}</span></div>
          </div>
        </div>
        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2"><strong className="text-xs text-slate-700">Circuit preview</strong><span className="text-[10px] text-slate-500">External site</span></div>
          <iframe title="Tinkercad public circuit preview" src={url} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-forms allow-popups" className="h-[260px] w-full border-0" />
          <p className="p-3 text-[11px] text-slate-500">If Tinkercad blocks embedding, use Open &amp; Connect to launch it separately.</p>
        </div>
      </div>
      <div className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500 sm:px-5" role="status">{notice || "Ready. Connect to start the HydroOS Demo Simulation."}</div>
    </section>
  );
}
