import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, AlertTriangle, CalendarClock, CheckCircle2, Clock3, Droplets, History, MapPin, RefreshCw, Search, Sprout, ToggleLeft, Wifi, WifiOff } from "lucide-react";
import { NavLink, useLocation } from "react-router-dom";
import { api } from "../api";
import { getDashboardSocket } from "../realtime/socket";
import { AdminLayout } from "../layouts/AdminLayout";

const modules = {
  tanks: { title: "Water Tank", paths: [["Overview", "/tanks"], ["Live Tank Levels", "/tanks/level"], ["Tank Status", "/tanks/status"], ["Tank History", "/tanks/history"]] },
  irrigation: { title: "Irrigation Control", paths: [["Overview", "/irrigation"], ["Zones", "/irrigation/zones"], ["Zone Schedules", "/irrigation/schedules"], ["Valve Control", "/irrigation/valves"], ["Irrigation History", "/irrigation/history"]] },
  sources: { title: "Water Source Inventory", paths: [["Overview", "/water-sources"]] },
  quality: { title: "Water Quality", paths: [["Current Readings", "/water-quality"], ["Quality History", "/water-quality/history"]] },
};
const moduleForPath = (path) => path.startsWith("/tanks/") ? "tanks" : path.startsWith("/irrigation") || path.startsWith("/soil-moisture") ? "irrigation" : path.startsWith("/water-quality") ? "quality" : "sources";
const formatValue = (value, unit = "") => value === null || value === undefined ? "—" : `${Number(value).toLocaleString(undefined, { maximumFractionDigits: 2 })}${unit}`;
const ago = (value) => value ? new Date(value).toLocaleString() : "No telemetry received";

function Metric({ label, value, unit, detail, icon: Icon = Activity }) {
  return <article className="rounded-xl border border-[#e0ebe7] bg-white p-4 shadow-sm">
    <div className="flex items-center justify-between text-xs font-semibold text-[#78918e]"><span>{label}</span><Icon size={17} className="text-[#29977d]"/></div>
    <strong className="mt-3 block text-2xl font-extrabold text-[#145d50]">{formatValue(value, unit)}</strong>
    <small className="mt-1 block text-xs text-[#8ca4a0]">{detail || "Waiting for device telemetry"}</small>
  </article>;
}

function EmptyState({ icon: Icon = Activity, title, detail }) {
  return <div className="rounded-xl border border-dashed border-[#cbded7] bg-[#f8fcfa] px-6 py-12 text-center">
    <Icon className="mx-auto mb-3 text-[#74a99a]" size={30}/>
    <h3 className="font-bold text-[#28564f]">{title}</h3>
    <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-[#78918e]">{detail}</p>
  </div>;
}

export function AdminModulePage() {
  const { pathname } = useLocation();
  const key = moduleForPath(pathname);
  const module = modules[key];
  const isHistory = pathname.endsWith("/history");
  const isIrrigation = key === "irrigation";
  const [overview, setOverview] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);
  const [zoneSearch, setZoneSearch] = useState("");
  const [selectedZone, setSelectedZone] = useState("");
  const [historySearch, setHistorySearch] = useState("");
  const [fromDate, setFromDate] = useState(() => new Date(Date.now() - 7 * 86400000).toISOString().slice(0,10));
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0,10));
  const [historyTank, setHistoryTank] = useState("");

  const load = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true); else setLoading(true);
    setError("");
    try {
      const [overviewResponse, historyResponse] = await Promise.all([
        api.get("/monitoring/overview"),
        api.get("/monitoring/history", { params: { granularity: "hour", from: new Date(Date.now()-7*86400000).toISOString(), to: new Date().toISOString() } }),
      ]);
      setOverview(overviewResponse.data);
      setHistory(historyResponse.data.points || []);
      setLastUpdated(new Date());
    } catch (err) {
      setError(err.response?.data?.message || "Unable to load monitoring data. Check the API connection and your access permissions.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const loadHistory = useCallback(async () => {
    try {
      const params = { granularity: "hour" };
      if (fromDate) params.from = new Date(`${fromDate}T00:00:00`).toISOString();
      if (toDate) params.to = new Date(`${toDate}T23:59:59`).toISOString();
      if (historyTank) params.tankId = historyTank;
      const response = await api.get("/monitoring/history", { params });
      setHistory(response.data.points || []);
    } catch (err) {
      setError(err.response?.data?.message || "Unable to load the selected history period.");
    }
  }, [fromDate, toDate, historyTank]);

  useEffect(() => {
    if (pathname === "/tanks/level") return undefined;
    load();
    const timer = window.setInterval(() => load(true), 30000);
    const socket = getDashboardSocket();
    const refreshFromTelemetry = () => load(true);
    socket.on("telemetry:reading", refreshFromTelemetry);
    socket.on("tank:water-level", refreshFromTelemetry);
    return () => {
      window.clearInterval(timer);
      socket.off("telemetry:reading", refreshFromTelemetry);
      socket.off("tank:water-level", refreshFromTelemetry);
    };
  }, [load, pathname]);

  useEffect(() => {
    if (isHistory) loadHistory();
  }, [isHistory, loadHistory]);

  const readings = overview?.latestReadings || [];
  const devices = overview?.devices || [];
  const tanks = overview?.tanks || [];
  const relevantReadings = useMemo(() => {
    if (key === "quality") return readings.filter((r) => r.ph != null || r.turbidity != null || r.electricalConductivity != null || r.temperature != null);
    if (key === "irrigation") return readings.filter((r) => r.soilMoisture != null || r.flowRate != null);
    if (key === "sources") return readings.filter((r) => r.flowRate != null);
    return readings.filter((r) => r.waterLevel != null || r.waterVolume != null);
  }, [readings, key]);
  const latest = relevantReadings[0] || readings[0] || {};
  const irrigationDevices = devices.filter((d) => ["irrigation", "soil_moisture"].includes(d.serviceType) || d.soilMoisture != null);
  const soilReadings = readings.filter((r) => r.soilMoisture !== null && r.soilMoisture !== undefined);
  const averageMoisture = soilReadings.length ? soilReadings.reduce((sum, r) => sum + Number(r.soilMoisture), 0) / soilReadings.length : null;
  const zoneNames = [...new Set(irrigationDevices.map((d) => d.zoneName || d.zone || d.name?.match(/.{0,24}zone.{0,24}/i)?.[0]?.trim()).filter(Boolean))].sort();
  const visibleZones = zoneNames.filter((name) => name.toLowerCase().includes(zoneSearch.toLowerCase()));
  const zoneDevices = irrigationDevices.filter((d) => !selectedZone || (d.zoneName || d.zone || d.name || "").toLowerCase().includes(selectedZone.toLowerCase()));
  const title = module.title;
  const pageTitle = module.paths.find(([, path]) => path === pathname)?.[0] || title;
  const metricCards = key === "quality" ? [
    ["pH", latest.ph, "", "0–14 scale", Droplets], ["Turbidity", latest.turbidity, " NTU", "Water clarity", Activity],
    ["TDS / EC", latest.electricalConductivity, " µS/cm", "Electrical conductivity proxy", Activity], ["Temperature", latest.temperature, " °C", "Latest sensor temperature", Activity],
  ] : key === "irrigation" ? [
    ["Average soil moisture", averageMoisture, " %", `${soilReadings.length} recent sensor reading(s)`, Sprout],
    ["Irrigation devices", irrigationDevices.length, "", "Registered controllers and probes", Wifi],
    ["Online devices", irrigationDevices.filter((d) => d.connectionStatus === "online").length, "", "Currently reporting", CheckCircle2],
    ["Supply tank level", tanks.length ? tanks.reduce((s,t)=>s+Number(t.currentWaterLevel||0),0) : null, " L", "Total available water in visible tanks", Droplets],
  ] : key === "sources" ? [
    ["Flow rate", latest.flowRate, " L/min", "Latest measured intake / flow", Activity],
    ["Connected devices", overview?.summary?.connectedDevices, "", "Online hardware", Wifi], ["Offline devices", overview?.summary?.offlineDevices, "", "No recent heartbeat", WifiOff],
  ] : [
    ["Water availability", overview?.summary?.waterAvailabilityLiters, " L", "Sum of latest tank levels", Droplets],
    ["Average tank level", overview?.summary?.averageWaterLevel, " %", "Across monitored tanks", Activity],
    ["Connected devices", overview?.summary?.connectedDevices, "", "Online hardware", Wifi], ["Offline devices", overview?.summary?.offlineDevices, "", "No recent heartbeat", WifiOff],
  ];

  if (pathname === "/tanks/level") return <AdminLayout title="Water Level"><WaterLevelLive/></AdminLayout>;

  return <AdminLayout title={pageTitle}>
    <section className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div><p className="dashboard-kicker">HydroOS {isIrrigation ? "irrigation operations" : "monitoring workspace"}</p><h1 className="text-3xl font-extrabold tracking-tight text-[#173c3d]">{pageTitle}</h1>
          <p className="mt-2 text-sm text-[#78918e]">{isIrrigation ? "Manage irrigation zones, review moisture telemetry and inspect operational activity." : "Live device telemetry, connectivity status and verified historical readings."}</p></div>
        <button onClick={() => load(true)} disabled={refreshing} className="inline-flex items-center gap-2 rounded-lg bg-[#a2e8cc] px-4 py-2.5 text-sm font-bold text-[#073a37] disabled:opacity-60"><RefreshCw size={15} className={refreshing ? "animate-spin" : ""}/>Refresh</button>
      </header>
      <nav className="flex flex-wrap gap-2 border-b border-[#dce9e5] pb-3">
        {module.paths.map(([label, path]) => <NavLink key={path} to={path} className={({isActive}) => `rounded-lg px-3 py-2 text-xs font-bold ${isActive ? "bg-[#dff6ec] text-[#116456]" : "bg-white text-[#6f8984] hover:bg-[#edf7f2]"}`}>{label}</NavLink>)}
      </nav>
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#e0ebe7] bg-white px-4 py-3 text-xs">
        <span className="inline-flex items-center gap-2 font-bold text-[#50726e]">{overview?.summary?.connectedDevices > 0 ? <CheckCircle2 size={15} className="text-emerald-600"/> : <AlertTriangle size={15} className="text-amber-600"/>}{overview?.summary?.connectedDevices || 0} device(s) online</span>
        <span className="text-[#9aadaa]">•</span><span className="text-[#78918e]">Last synced: {lastUpdated ? lastUpdated.toLocaleTimeString() : "—"}</span>
        <span className="ml-auto inline-flex items-center gap-1 text-[#78918e]"><Clock3 size={13}/> Auto refresh: 30 sec</span>
      </div>
      {error && <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800"><strong>Monitoring API unavailable</strong><p className="mt-1">{error}</p></div>}
      {loading ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[1,2,3,4].map((n)=><div key={n} className="h-28 animate-pulse rounded-xl bg-[#e4efeb]"/>)}</div> : <>
        {(!isIrrigation || pathname === "/irrigation") && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{metricCards.map(([label,value,unit,detail,Icon])=><Metric key={label} label={label} value={value} unit={unit} detail={detail} icon={Icon}/>)}</div>}
        {isIrrigation && pathname === "/irrigation" && <>
          <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
            <section className="rounded-xl border border-[#e0ebe7] bg-white p-5"><div className="flex items-center gap-2"><Sprout className="text-[#29977d]"/><h2 className="font-bold text-[#214f4b]">Irrigation & soil moisture overview</h2></div><p className="mt-2 text-sm text-[#78918e]">Moisture readings and controller availability from registered irrigation/soil-moisture devices.</p><div className="mt-4 grid grid-cols-2 gap-3"><div className="rounded-lg bg-[#f3faf6] p-4"><span className="text-xs text-[#78918e]">Average moisture</span><strong className="mt-1 block text-2xl text-[#145d50]">{formatValue(averageMoisture," %")}</strong></div><div className="rounded-lg bg-[#f3faf6] p-4"><span className="text-xs text-[#78918e]">Active controllers</span><strong className="mt-1 block text-2xl text-[#145d50]">{irrigationDevices.filter(d=>d.connectionStatus==="online").length}</strong></div></div></section>
            <section className="rounded-xl border border-[#e0ebe7] bg-white p-5"><div className="flex items-center gap-2"><Droplets className="text-[#29977d]"/><h2 className="font-bold text-[#214f4b]">Connected water supply</h2></div>{tanks.length ? tanks.slice(0,4).map(t=><div key={t._id} className="mt-3"><div className="flex justify-between text-xs"><strong>{t.name}</strong><span>{formatValue(t.currentWaterLevel," L")} / {formatValue(t.capacity," L")}</span></div><div className="mt-1 h-2 rounded-full bg-[#e5f1ee]"><div className="h-2 rounded-full bg-[#51bfa2]" style={{width:`${Math.min(100,Number(t.capacity)?Number(t.currentWaterLevel||0)/Number(t.capacity)*100:0)}%`}}/></div></div>) : <p className="mt-3 text-sm text-[#78918e]">No water tanks are available in this account scope.</p>}</section>
          </div>
          <section className="rounded-xl border border-[#e0ebe7] bg-white p-4"><h2 className="font-bold text-[#214f4b]">Recent soil moisture readings</h2><div className="mt-3 overflow-x-auto"><table className="w-full min-w-[560px] text-left text-xs"><thead className="bg-[#f7fbf9] text-[#78918e]"><tr>{["Measured at","Device","Moisture","Flow rate"].map(x=><th key={x} className="px-3 py-3">{x}</th>)}</tr></thead><tbody>{relevantReadings.slice(0,12).map((r,i)=><tr key={r._id||i} className="border-t border-[#edf3f1]"><td className="px-3 py-3">{ago(r.measuredAt)}</td><td className="px-3 py-3">{r.deviceId?.name||"—"}</td><td className="px-3 py-3">{formatValue(r.soilMoisture," %")}</td><td className="px-3 py-3">{formatValue(r.flowRate," L/min")}</td></tr>)}</tbody></table></div></section>
        </>}
        {isIrrigation && pathname === "/irrigation/zones" && <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#e0ebe7] bg-white p-4"><label className="relative min-w-[240px] flex-1"><Search size={16} className="absolute left-3 top-3 text-[#8ca4a0]"/><input value={zoneSearch} onChange={e=>setZoneSearch(e.target.value)} placeholder="Search zone name, e.g. South Zone Low" className="w-full rounded-lg border border-[#dce9e5] py-2.5 pl-9 pr-3 text-sm"/></label><span className="text-xs text-[#78918e]">{visibleZones.length} matching zone(s)</span></div>
          {visibleZones.length ? <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{visibleZones.map(zone=><button key={zone} onClick={()=>setSelectedZone(zone)} className={`rounded-xl border p-4 text-left transition ${selectedZone===zone?"border-[#4bb995] bg-[#f0faf5]":"border-[#e0ebe7] bg-white hover:border-[#9acdbb]"}`}><div className="flex items-center justify-between"><MapPin className="text-[#29977d]"/><span className="text-xs text-[#78918e]">{irrigationDevices.filter(d=>(d.zoneName||d.zone||d.name||"").toLowerCase().includes(zone.toLowerCase())).length} device(s)</span></div><h3 className="mt-3 font-bold text-[#214f4b]">{zone}</h3><p className="mt-1 text-xs text-[#78918e]">Select to inspect available device telemetry</p></button>)}</div> : <EmptyState icon={MapPin} title="No irrigation zones found" detail="Zones appear here when registered device records include zoneName/zone metadata or a zone name in the device name. The current API does not yet provide a dedicated zone directory."/>}
          {selectedZone && <section className="rounded-xl border border-[#cfe4da] bg-white p-4"><div className="flex items-center justify-between"><div><p className="dashboard-kicker">Zone detail</p><h2 className="text-xl font-bold text-[#214f4b]">{selectedZone}</h2></div><button onClick={()=>setSelectedZone("")} className="text-sm font-semibold text-[#287b68]">Clear selection</button></div><div className="mt-4"><DeviceList devices={zoneDevices}/></div><p className="mt-3 text-xs text-[#78918e]">Zone-specific schedules, valves and site/block records require the irrigation-zone API, which is not present in this repository version.</p></section>}
        </section>}
        {isIrrigation && pathname === "/irrigation/schedules" && <section className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3"><Metric label="Scheduled windows" value="—" detail="No schedule records API" icon={CalendarClock}/><Metric label="Next irrigation" value="—" detail="No execution schedule available" icon={Clock3}/><Metric label="Schedule scope" value="Role-based" detail="Server-side permission check required" icon={CheckCircle2}/></div>
          <EmptyState icon={CalendarClock} title="Irrigation schedule service is not configured" detail="This route now has a dedicated schedule workspace, but this codebase has no irrigation schedule model or API endpoint. A schedule editor must not pretend to save time windows until a server-side schedule API, organization/zone authorization, and execution adapter are implemented."/>
        </section>}
        {isIrrigation && pathname === "/irrigation/valves" && <section className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3"><Metric label="Known controllers" value={irrigationDevices.length} detail="Registered irrigation devices" icon={Wifi}/><Metric label="Online controllers" value={irrigationDevices.filter(d=>d.connectionStatus==="online").length} detail="Recent heartbeat" icon={CheckCircle2}/><Metric label="Valve state" value="—" detail="Not reported by current telemetry schema" icon={ToggleLeft}/></div>
          {irrigationDevices.length ? <DeviceList devices={irrigationDevices}/> : <EmptyState icon={ToggleLeft} title="No irrigation controllers registered" detail="Register irrigation controller devices to see their connection status here."/>}
          <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">Manual valve toggles are intentionally unavailable until the backend has authenticated valve commands and a hardware acknowledgement flow. A UI-only toggle could misrepresent the physical valve state.</p>
        </section>}
        {isIrrigation && pathname === "/irrigation/history" && <section className="space-y-4">
          <div className="grid gap-3 rounded-xl border border-[#e0ebe7] bg-white p-4 md:grid-cols-4"><label className="text-xs font-semibold text-[#78918e]">Start date<input type="date" value={fromDate} onChange={e=>setFromDate(e.target.value)} className="mt-1 block w-full rounded-lg border border-[#dce9e5] p-2 text-sm text-[#315b59]"/></label><label className="text-xs font-semibold text-[#78918e]">End date<input type="date" value={toDate} onChange={e=>setToDate(e.target.value)} className="mt-1 block w-full rounded-lg border border-[#dce9e5] p-2 text-sm text-[#315b59]"/></label><label className="text-xs font-semibold text-[#78918e]">Tank<select value={historyTank} onChange={e=>setHistoryTank(e.target.value)} className="mt-1 block w-full rounded-lg border border-[#dce9e5] p-2 text-sm text-[#315b59]"><option value="">All tanks</option>{tanks.map(t=><option key={t._id} value={t._id}>{t.name}</option>)}</select></label><button onClick={loadHistory} className="self-end rounded-lg bg-[#145d50] px-4 py-2.5 text-sm font-bold text-white">Apply filters</button></div>
          <label className="relative block"><Search size={16} className="absolute left-3 top-3 text-[#8ca4a0]"/><input value={historySearch} onChange={e=>setHistorySearch(e.target.value)} placeholder="Search device or measured value" className="w-full rounded-lg border border-[#dce9e5] bg-white py-2.5 pl-9 pr-3 text-sm"/></label>
          <section className="overflow-hidden rounded-xl border border-[#e0ebe7] bg-white"><div className="border-b border-[#edf3f1] p-4"><h2 className="font-bold text-[#214f4b]">Historical telemetry</h2><p className="mt-1 text-xs text-[#78918e]">Measured sensor data only; irrigation run duration/volume/source are not available in the current history API.</p></div><div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-xs"><thead className="bg-[#f7fbf9] text-[#78918e]"><tr>{["Measured at","Device","Soil moisture","Flow rate","Water volume"].map(h=><th key={h} className="px-3 py-3">{h}</th>)}</tr></thead><tbody>{history.filter(r=>JSON.stringify(r).toLowerCase().includes(historySearch.toLowerCase())).map((r,i)=><tr key={r.timestamp||i} className="border-t border-[#edf3f1] text-[#50726e]"><td className="px-3 py-3">{ago(r.timestamp)}</td><td className="px-3 py-3">{r.deviceId?.name||"—"}</td><td className="px-3 py-3">{formatValue(r.soilMoisture," %")}</td><td className="px-3 py-3">{formatValue(r.flowRate," L/min")}</td><td className="px-3 py-3">{formatValue(r.waterVolume," L")}</td></tr>)}</tbody></table></div>{!history.length&&<p className="p-6 text-center text-sm text-[#78918e]">No historical telemetry in this date range.</p>}</section>
        </section>}
        {!isIrrigation && key === "tanks" && <section className="rounded-xl border border-[#e0ebe7] bg-white p-4"><h2 className="mb-3 font-bold text-[#214f4b]">Tank status</h2>{tanks.length ? <div className="grid gap-3 md:grid-cols-2">{tanks.map(tank=><div key={tank._id} className="rounded-lg border border-[#edf3f1] p-3"><div className="flex justify-between gap-3"><strong className="text-sm text-[#315b59]">{tank.name}</strong><span className="text-xs capitalize text-[#66847e]">{tank.status}</span></div><div className="mt-3 h-2 overflow-hidden rounded-full bg-[#e5f1ee]"><div className="h-full rounded-full bg-[#51bfa2]" style={{width:`${Math.min(100,tank.capacity?tank.currentWaterLevel/tank.capacity*100:0)}%`}}/></div><p className="mt-2 text-xs text-[#78918e]">{formatValue(tank.currentWaterLevel," L")} / {formatValue(tank.capacity," L")} · Updated {ago(tank.lastMeasuredAt)}</p></div>)}</div> : <p className="text-sm text-[#78918e]">No tanks are assigned to this account yet.</p>}</section>}
        {!isIrrigation && key === "sources" && <DeviceList devices={devices}/>}
        {!isIrrigation && key === "quality" && <DeviceList devices={devices}/>}
        {!isIrrigation && <section className="overflow-hidden rounded-xl border border-[#e0ebe7] bg-white"><div className="flex items-center justify-between border-b border-[#edf3f1] px-4 py-3"><h2 className="font-bold text-[#214f4b]">{isHistory?"Historical readings":"Latest telemetry"}</h2><span className="text-xs text-[#8ca4a0]">{isHistory?history.length:relevantReadings.length} point(s)</span></div><div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left text-xs"><thead className="bg-[#f7fbf9] text-[#78918e]"><tr>{["Measured at","Device","Water level / volume","Flow rate","pH","Turbidity","Temperature","Soil moisture"].map(h=><th key={h} className="px-3 py-3">{h}</th>)}</tr></thead><tbody>{(isHistory?history:relevantReadings).map((r,i)=><tr key={r._id||r.timestamp||i} className="border-t border-[#edf3f1] text-[#50726e]"><td className="px-3 py-3">{ago(r.measuredAt||r.timestamp)}</td><td className="px-3 py-3">{r.deviceId?.name||"—"}</td><td className="px-3 py-3">{formatValue(r.waterVolume??r.waterLevel," L")}</td><td className="px-3 py-3">{formatValue(r.flowRate," L/min")}</td><td className="px-3 py-3">{formatValue(r.ph)}</td><td className="px-3 py-3">{formatValue(r.turbidity," NTU")}</td><td className="px-3 py-3">{formatValue(r.temperature," °C")}</td><td className="px-3 py-3">{formatValue(r.soilMoisture," %")}</td></tr>)}</tbody></table></div></section>}
      </>}
    </section>
  </AdminLayout>;
}

function WaterLevelLive() {
  const [reading, setReading] = useState(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const configuredApiUrl = import.meta.env.VITE_API_URL
      || import.meta.env.VITE_API_BASE_URL
      || api.defaults.baseURL
      || window.location.origin;
    const apiOrigin = new URL(configuredApiUrl, window.location.origin).origin;
    const endpoint = new URL("/api/water-level", apiOrigin).toString();
    let disposed = false;
    let inFlight = false;
    let controller;

    const applyReading = (nextReading) => {
      if (!nextReading || ![
        nextReading.distanceCm,
        nextReading.waterLevelCm,
        nextReading.waterPercent,
      ].every((value) => Number.isFinite(Number(value)))) return;
      setReading(nextReading);
      setConnected(true);
    };

    const socket = getDashboardSocket();
    socket.on("water-level:update", applyReading);

    const poll = async () => {
      if (inFlight || disposed) return;
      inFlight = true;
      controller = new AbortController();
      try {
        const response = await fetch(endpoint, {
          method: "GET",
          cache: "no-store",
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Water level endpoint returned ${response.status}`);
        applyReading(await response.json());
      } catch (error) {
        if (!disposed && error.name !== "AbortError") setConnected(false);
      } finally {
        inFlight = false;
      }
    };

    poll();
    const timer = window.setInterval(poll, 10000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      controller?.abort();
      socket.off("water-level:update", applyReading);
    };
  }, []);

  const percentage = Math.max(0, Math.min(100, Number(reading?.waterPercent) || 0));
  const updatedLabel = reading?.updatedAt
    ? new Date(reading.updatedAt).toLocaleTimeString()
    : "Waiting for first update";

  return <section className="space-y-5">
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <p className="dashboard-kicker">HydroOS live telemetry</p>
        <h1 className="text-3xl font-extrabold tracking-tight text-[#173c3d]">Water Level</h1>
        <p className="mt-2 text-sm text-[#78918e]">Live ultrasonic sensor measurements from your Tinkercad bridge.</p>
      </div>
      <span className={`inline-flex items-center rounded-full border px-3 py-1.5 text-xs font-semibold ${connected ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
        {connected ? `Live: ${reading?.source || "Sensor"}` : "Waiting for live sensor data"}
      </span>
    </header>

    <article className="rounded-xl border border-[#e0ebe7] bg-white p-5 shadow-sm">
      {reading ? <>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-[#78918e]">Current water level</p>
            <strong className="mt-2 block text-4xl font-extrabold text-[#145d50]">{Number(reading.waterLevelCm).toFixed(1)} <span className="text-xl">cm</span></strong>
          </div>
          <span className="rounded-lg bg-[#eaf7f1] px-3 py-2 text-lg font-bold text-[#187761]">{percentage.toFixed(1)}%</span>
        </div>
        <div className="mt-5 h-3 overflow-hidden rounded-full bg-[#e5f1ee]" role="progressbar" aria-label="Water level percentage" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percentage}>
          <div className="h-full rounded-full bg-[#51bfa2] transition-[width] duration-500" style={{ width: `${percentage}%` }} />
        </div>
        <div className="mt-2 flex justify-between text-xs text-[#8ca4a0]"><span>0%</span><span>100%</span></div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-[#edf3f1] p-3">
            <span className="text-xs font-semibold text-[#78918e]">Distance to water</span>
            <strong className="mt-1 block text-xl font-bold text-[#315b59]">{Number(reading.distanceCm).toFixed(1)} cm</strong>
          </div>
          <div className="rounded-lg border border-[#edf3f1] p-3">
            <span className="text-xs font-semibold text-[#78918e]">Last updated</span>
            <strong className="mt-1 block text-sm font-bold text-[#315b59]">{updatedLabel}</strong>
          </div>
        </div>
      </> : <p role="status" className="py-8 text-center text-sm text-[#78918e]">Waiting for the first Tinkercad or hardware water-level reading. No sample values are displayed.</p>}
      {!connected && reading && <p role="status" className="mt-3 text-xs text-[#8a7660]">Live updates are temporarily unavailable. The last received reading is being kept on screen while the connection recovers.</p>}
    </article>
  </section>;
}

function DeviceList({ devices }) {
  if (!devices.length) return <p className="text-sm text-[#78918e]">No devices registered for this organization.</p>;
  return <div className="grid gap-2 md:grid-cols-2">{devices.map((device)=><div key={device._id} className="flex items-center justify-between gap-3 rounded-lg border border-[#edf3f1] px-3 py-2.5"><div><strong className="block text-sm text-[#315b59]">{device.name}</strong><small className="text-xs text-[#8ca4a0]">{device.identifier} · Last seen {ago(device.lastSeenAt)}</small></div><span className={`rounded-full px-2 py-1 text-[.65rem] font-bold ${device.connectionStatus === "online" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>{device.connectionStatus || "offline"}</span></div>)}</div>;
}
