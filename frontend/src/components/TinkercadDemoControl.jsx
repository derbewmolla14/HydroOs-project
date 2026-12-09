import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { useAuth } from "../auth/AuthContext";
import { getDashboardSocket } from "../realtime/socket";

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
  const { user } = useAuth();
  const role = user?.systemRole || user?.role;
  const canControl = ["SUPER_ADMIN", "ORGANIZATION_ADMIN", "SUB_ADMIN"].includes(role);
  const [url, setUrl] = useState(() => readSaved().url || DEFAULT_CIRCUIT);
  const [sessionOpen, setSessionOpen] = useState(() => Boolean(readSaved().sessionOpen));
  const [demoOn, setDemoOn] = useState(() => Boolean(readSaved().demoOn));
  const [history, setHistory] = useState(() => { const saved = readSaved(); return Array.isArray(saved.history) ? saved.history : []; });
  const [notice, setNotice] = useState("");
  const [shared, setShared] = useState({ permitted: false, active: false, readings: [] });
  const [requestPending, setRequestPending] = useState(false);
  const [approved, setApproved] = useState(false);
  const [requestStatus, setRequestStatus] = useState(null);
  const [requestMessage, setRequestMessage] = useState("");
  const [popup, setPopup] = useState(() => {
    try { return window.__hydroosTinkercadPopup || null; } catch { return null; }
  });

  useEffect(() => {
    try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ url, sessionOpen, demoOn, history: history.slice(-30) })); } catch {}
  }, [url, sessionOpen, demoOn, history]);

  useEffect(() => {
    if (!canControl || !demoOn) return undefined;
    const timer = window.setInterval(() => {
      setHistory(current => {
        const reading = makeReading(current[current.length - 1]);
        api.post("/tinkercad-demo/readings", { reading }).catch(() => setNotice("Local demo is running; shared feed update failed."));
        return [...current, reading].slice(-30);
      });
    }, 2000);
    return () => window.clearInterval(timer);
  }, [demoOn, canControl]);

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
          api.patch("/tinkercad-demo/settings", { active: false }).catch(() => {});
          setNotice("Tinkercad window closed. Demo simulation stopped.");
        }
      } catch {}
    }, 1000);
    return () => window.clearInterval(timer);
  }, [popup, sessionOpen]);

  useEffect(() => {
    let alive = true;
    const load = () => api.get("/tinkercad-demo/status", { params: { _ts: Date.now() }, headers: { "Cache-Control": "no-cache", Pragma: "no-cache" } }).then(({data}) => { if (alive) { setShared(data); setApproved(data.approved === true); setRequestStatus(data.requestStatus || null); setRequestPending(["ACTIVE", "ACKNOWLEDGED", "SNOOZED"].includes(data.requestStatus)); if (canControl) setDemoOn(data.active === true); } }).catch(() => { if (alive) setShared({permitted:false,active:false,readings:[]}); });
    load();
    const timer = window.setInterval(load, 3000);
    const socket = getDashboardSocket();
    const status = data => { if (canControl) { setShared(current => ({...current,...data})); setDemoOn(data.active === true); } else { load(); } };
    const decision = data => { setApproved(data.approved === true); setRequestStatus(data.status); setRequestPending(false); setRequestMessage(data.status === "APPROVED" ? "Approved — full display unlocked." : "Request dismissed — full display remains locked."); load(); };
    const reading = data => setShared(current => {
      if (!current.permitted || data.active !== true) return current;
      return { ...current, active: true, activeUntil: data.activeUntil || current.activeUntil, readings: data.readings || [...(current.readings || []), data.reading].filter(Boolean).slice(-30) };
    });
    const refresh = () => load();
    const onVisible = () => { if (document.visibilityState === "visible") load(); };
    socket.on("tinkercad-demo:status", status);
    socket.on("tinkercad-demo:request-decision", decision);
    socket.on("tinkercad-demo:reading", reading);
    socket.on("connect", refresh);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive=false;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisible);
      socket.off("connect", refresh);
      socket.off("tinkercad-demo:status",status);
      socket.off("tinkercad-demo:request-decision",decision);
      socket.off("tinkercad-demo:reading",reading);
    };
  }, [canControl]);
  async function askForAllInformation() {
    if (requestPending) return;
    setRequestPending(true);
    setRequestMessage("Sending request...");
    let response;
    try {
      response = await api.post("/tinkercad-demo/request-display-all");
    } catch (error) {
      setRequestPending(false);
      setRequestMessage(error.response?.data?.message || "Request could not be sent. Please try again.");
      return;
    }
    // The request is persisted at this point. Do not turn Pending back off if a
    // follow-up status refresh temporarily fails.
    setRequestPending(true);
    setRequestStatus("ACTIVE");
    setRequestMessage(response.data.message || "Request sent — Pending Admin Approval.");
    try {
      const statusResponse = await api.get("/tinkercad-demo/status", { params: { _ts: Date.now() }, headers: { "Cache-Control": "no-cache", Pragma: "no-cache" } });
      setShared(statusResponse.data);
      setApproved(statusResponse.data.approved === true);
      setRequestStatus(statusResponse.data.requestStatus || "ACTIVE");
      setRequestPending(["ACTIVE", "ACKNOWLEDGED", "SNOOZED"].includes(statusResponse.data.requestStatus || "ACTIVE"));
    } catch {
      // Polling/socket refresh will reconcile the status; preserve the confirmed
      // Pending UI instead of reporting a successful submission as a failure.
    }
  }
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
    api.patch("/tinkercad-demo/settings", { active: true, url: url.trim() }).catch(error => setNotice(error.response?.data?.message || "Shared demo activation failed."));
  }

  function stop() {
    setDemoOn(false);
    setSessionOpen(false);
    const activePopup = popup || window.__hydroosTinkercadPopup;
    if (activePopup && !activePopup.closed) { try { activePopup.close(); } catch {} }
    window.__hydroosTinkercadPopup = null;
    setPopup(null);
    setNotice("Demo simulation stopped. Existing hardware telemetry remains available.");
    api.patch("/tinkercad-demo/settings", { active: false }).catch(error => setNotice(error.response?.data?.message || "Could not stop shared demo."));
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

  if (!canControl) {
    const permitted = shared.permitted === true;
    const active = shared.active === true;
    const rows = shared.readings || [];
    const current = rows[rows.length - 1];
    const metrics = [["Soil moisture",current?.soil,"%"],["Tank level",current?.tank,"%"],["Flow",current?.flow," L/min"],["pH",current?.ph,""],["Turbidity",current?.turbidity," NTU"],["Chlorine",current?.chlorine," mg/L"],["TDS",current?.tds," ppm"],["Valve",current?.valve,""]];
    return <section className="mb-6 overflow-hidden rounded-2xl border border-teal-200 bg-white shadow-sm" aria-label="Read-only Tinkercad live display">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0d3b36] px-4 py-3 text-white"><div><strong className="text-sm">Tinkercad Live Display · Read only</strong><p className="text-xs text-teal-100">Shared by your organization administrator</p></div><span className="rounded-full bg-white/15 px-3 py-1 text-xs font-bold">{active ? "LIVE · HydroOS Demo Simulation" : "OFF · Standby"}</span></div>
      {!permitted ? <p className="p-5 text-sm text-slate-600">Your Admin has not enabled Tinkercad live display access for your account.</p> : !active ? <p className="p-5 text-sm text-slate-600">Viewer access is permitted, but the Admin has not started the shared demo session.</p> : <div className="p-4">
        <div className="mb-3 flex flex-wrap gap-2 text-xs"><span className="rounded-full bg-emerald-100 px-3 py-1 text-emerald-800">Admin session active</span><span className="rounded-full bg-sky-100 px-3 py-1 text-sky-800">Read-only</span><span className="rounded-full bg-amber-100 px-3 py-1 text-amber-900">Demo values · not verified hardware</span><span className={approved ? "rounded-full bg-emerald-100 px-3 py-1 font-bold text-emerald-800" : "rounded-full bg-amber-100 px-3 py-1 text-amber-900"}>{approved ? "APPROVED · Full display unlocked" : "BASIC DISPLAY · Full details locked"}</span></div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{(approved ? metrics : metrics.slice(0, 3)).map(([label,value,unit]) => <div key={label} className="rounded-lg border border-slate-200 p-3"><small className="text-xs text-slate-500">{label}</small><strong className="block text-lg text-slate-900">{value == null ? "—" : (typeof value === "number" ? Number(value).toFixed(1) + unit : value)}</strong></div>)}</div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2"><div className="rounded-lg border p-3"><strong className="text-xs">Tank level trend</strong><MiniLine values={rows.map(item => Number(item.tank || 0))}/></div><div className="rounded-lg border p-3"><strong className="text-xs">Recent tank levels · bar</strong><div className="mt-2 flex h-16 items-end gap-1">{rows.slice(-12).map((item,index) => <div key={index} className="flex-1 rounded-t bg-teal-600" style={{height:Math.max(3,Number(item.tank || 0)*.6)+"px"}} />)}</div></div></div>
        {approved && <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border p-3"><strong className="text-xs">Water quality status</strong><p className="mt-2 text-sm">{current?.ph >= 6.5 && current?.ph <= 8.5 && current?.turbidity <= 5 && current?.chlorine >= .2 && current?.chlorine <= .5 ? "Normal" : "Check required"}</p><p className="text-xs text-slate-500">pH, turbidity, chlorine and TDS are demo values.</p></div>
          <div className="rounded-lg border p-3"><strong className="text-xs">Tank fill distribution · pie</strong><div className="mt-2 flex items-center gap-3"><div className="grid h-16 w-16 place-items-center rounded-full" style={{background:"conic-gradient(#0d9488 "+Number(current?.tank || 0)+"%, #e2e8f0 0)"}}><div className="grid h-10 w-10 place-items-center rounded-full bg-white text-xs font-bold">{Math.round(current?.tank || 0)}%</div></div><p className="text-xs text-slate-500">Filled {Number(current?.tank || 0).toFixed(1)}% · Empty {(100-Number(current?.tank || 0)).toFixed(1)}%</p></div></div>
          <div className="rounded-lg border p-3 sm:col-span-2"><strong className="text-xs">How to use the full display</strong><ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-slate-600"><li>Use the cards to inspect soil moisture, tank level, flow, valve and water-quality readings.</li><li>Trend and bar charts show recent shared samples; the pie chart compares tank fill and empty percentage.</li><li>Values refresh while the Admin session is ON. When Admin disconnects, the feed freezes and status changes to OFF.</li><li>This is read-only demo telemetry. Do not treat it as verified sensor measurements or use it to operate physical valves.</li></ol></div>
        </div>}
        <p className="mt-2 text-xs text-slate-500">Samples: {rows.length} · Latest: {current?.at ? new Date(current.at).toLocaleString() : "Waiting for data"}</p>{rows.length < 3 && <p className="mt-2 text-xs text-amber-700">Limited information: more shared readings are needed to complete the charts.</p>}
      </div>}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3"><span className="text-xs text-slate-600">{requestMessage || (["ACTIVE", "ACKNOWLEDGED", "SNOOZED"].includes(requestStatus) ? "Pending Admin Approval" : requestStatus === "APPROVED" ? "Approved — full display unlocked" : requestStatus === "DISMISSED" ? "Dismissed — full display remains locked" : "Need additional telemetry details?")}</span>{!approved && <button type="button" onClick={askForAllInformation} disabled={requestPending} className="rounded-lg border border-teal-700 px-3 py-2 text-xs font-bold text-teal-800 disabled:opacity-50">{requestPending ? "Request sent · Pending" : "Ask to Display All Information"}</button>}</div>
    </section>;
  }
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
          <label className="mt-3 flex items-start gap-2 rounded-lg border border-teal-100 bg-teal-50 p-3 text-xs font-semibold text-teal-950"><input type="checkbox" checked={shared.viewerEnabled === true} onChange={event => api.patch("/tinkercad-demo/settings", { viewerEnabled: event.target.checked }).then(({data}) => setShared(current => ({...current, ...data.config}))).catch(error => setNotice(error.response?.data?.message || "Could not update viewer permission."))} /> Allow Operators/Users with individual permission to view the shared live demo (read-only)</label>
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
