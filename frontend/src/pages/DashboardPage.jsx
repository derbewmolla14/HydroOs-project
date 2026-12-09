import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  Battery,
  Cpu,
  Droplets,
  Gauge,
  Plus,
  Radio,
  RefreshCw,
  Thermometer,
  UserPlus,
  Waves,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { api } from "../api";
import { getDashboardSocket } from "../realtime/socket";
import { AdminLayout } from "../layouts/AdminLayout";
import { StatCard, icons } from "../components/dashboard/DashboardComponents";
import { TinkercadDemoControl } from "../components/TinkercadDemoControl";

function MetricChart({ points, field, color = "#2c9b82", label }) {
  const values = points
    .map((point) => point[field])
    .filter((value) => value !== null && value !== undefined);
  if (!values.length)
    return (
      <div className="telemetry-empty">
        No stored {label.toLowerCase()} readings in this range.
      </div>
    );
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const width = 560;
  const height = 150;
  const path = values
    .map((value, index) => {
      const x =
        values.length === 1 ? width / 2 : (index / (values.length - 1)) * width;
      const y =
        height - ((value - min) / Math.max(max - min, 1)) * (height - 20) - 10;
      return `${index ? "L" : "M"} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <div className="telemetry-chart">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`${label} trend`}
      >
        <path d={`M 0 ${height - 10} H ${width}`} className="chart-axis" />
        <path
          d={path}
          fill="none"
          stroke={color}
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <div className="chart-range">
        <span>{label}</span>
        <strong>{values[values.length - 1]}</strong>
      </div>
    </div>
  );
}

function dateInputValue(date) {
  return new Date(date).toISOString().slice(0, 10);
}

export function DashboardPage() {
  const { user } = useAuth();
  const isOperator = (user?.systemRole || user?.role) === "OPERATOR";
  const subscriptionCurrent = user?.subscriptionStatus === "active" && user?.monthlyFeePaid === true
    && user?.subscriptionExpiresAt && new Date(user.subscriptionExpiresAt) > new Date();
  const enabledServices = !isOperator ? ["water_tank", "irrigation", "soil_moisture", "water_source", "water_quality"]
    : !subscriptionCurrent ? []
    : (user?.allowedServices || []);
  const hasTankAccess = !isOperator || enabledServices.includes("water_tank");
  const hasFlowAccess = !isOperator || enabledServices.includes("irrigation") || enabledServices.includes("water_source");
  const hasSoilAccess = !isOperator || enabledServices.includes("soil_moisture");
  const hasQualityAccess = !isOperator || enabledServices.includes("water_quality");
  const [overview, setOverview] = useState(null);
  const [tinkercadReading, setTinkercadReading] = useState(null);
  const [tinkercadStatus, setTinkercadStatus] = useState("connecting");
  const [history, setHistory] = useState({
    points: [],
    loading: true,
    error: "",
  });
  const [filters, setFilters] = useState({
    tankId: "",
    granularity: "hour",
    from: dateInputValue(Date.now() - 24 * 60 * 60 * 1000),
    to: dateInputValue(Date.now()),
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function loadTinkercadReading() {
    try {
      const { data } = await api.get("/water-level");
      if (data && Number.isFinite(Number(data.waterPercent))) {
        setTinkercadReading(data);
        setTinkercadStatus("connected");
      } else {
        setTinkercadStatus("unavailable");
      }
    } catch {
      setTinkercadStatus("unavailable");
    }
  }

  useEffect(() => {
    loadTinkercadReading();
    const waterLevelPollTimer = window.setInterval(loadTinkercadReading, 3000);
    return () => window.clearInterval(waterLevelPollTimer);
  }, []);

  async function loadOverview() {
    if (isOperator && !subscriptionCurrent) {
      setOverview(null);
      setLoading(false);
      return;
    }
    try {
      const { data } = await api.get("/monitoring/overview");
      setOverview(data);
      setError("");
    } catch (requestError) {
      setError(
        requestError.response?.data?.message ||
          "Monitoring data could not be loaded.",
      );
    } finally {
      setLoading(false);
    }
  }
  async function loadHistory() {
    if (isOperator && !subscriptionCurrent) {
      setHistory({ points: [], loading: false, error: "" });
      return;
    }
    setHistory((current) => ({ ...current, loading: true, error: "" }));
    try {
      const { data } = await api.get("/monitoring/history", {
        params: filters,
      });
      setHistory({ points: data.points, loading: false, error: "" });
    } catch (requestError) {
      setHistory({
        points: [],
        loading: false,
        error:
          requestError.response?.data?.message ||
          "Historical telemetry could not be loaded.",
      });
    }
  }
  useEffect(() => {
    loadOverview();
    const socket = getDashboardSocket();
    const refresh = () => {
      loadOverview();
      loadHistory();
    };
    const onWaterLevel = (reading) => {
      if (!reading || !Number.isFinite(Number(reading.waterPercent))) return;
      setTinkercadReading(reading);
      setTinkercadStatus("connected");
    };
    socket.on("telemetry:reading", refresh);
    socket.on("tank:water-level", refresh);
    socket.on("device:heartbeat", refresh);
    socket.on("water-level:update", onWaterLevel);
    return () => {
      socket.off("telemetry:reading", refresh);
      socket.off("tank:water-level", refresh);
      socket.off("device:heartbeat", refresh);
      socket.off("water-level:update", onWaterLevel);
    };
  }, []);
  useEffect(() => {
    loadHistory();
  }, [filters.tankId, filters.granularity, filters.from, filters.to]);
  const summary = overview?.summary || {};
  const points = history.points;
  const quality = overview?.latestReadings?.find(
    (reading) =>
      reading.ph !== null ||
      reading.turbidity !== null ||
      reading.electricalConductivity !== null,
  );
  return (
    <AdminLayout title="Dashboard">
      <section className="dashboard-page monitoring-page">
        {isOperator && <TinkercadDemoControl section="Operator Dashboard" />}
        {(user?.systemRole || user?.role) === "SUPER_ADMIN" && (
          <section className="owner-actions" aria-label="Owner controls">
            <div>
              <strong>Owner controls</strong>
              <span>Manage accounts and tank access from one place.</span>
            </div>
            <div>
              <Link className="secondary-button" to="/users">
                <UserPlus size={16} /> Create new user
              </Link>
              <Link className="secondary-button" to="/tanks">
                <Plus size={16} /> Create water tank
              </Link>
              <Link className="owner-control-link" to="/users">
                Manage users
              </Link>
              <Link className="owner-control-link" to="/tanks">
                Manage all tanks
              </Link>
            </div>
          </section>
        )}
        <div className="dashboard-welcome">
          <div>
            <p className="dashboard-kicker">
              <Activity size={16} /> HydroOS live telemetry
            </p>
            <h1>Water monitoring command center</h1>
            <p>
              Live measurements from authenticated devices and registered tanks.
            </p>
          </div>
          <div className="welcome-orbit">
            <Droplets size={46} />
          </div>
        </div>
        {isOperator && <section className="rounded-xl border border-[#e0ebe7] bg-white p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-bold text-[#214f4b]">My active services</h2><p className="text-xs text-[#78918e]">Only paid and linked modules are available in your workspace.</p></div><Link className="secondary-button" to="/services">Manage services</Link></div>
          {enabledServices.length ? <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{[
            ["water_tank","Water Tanks","/tanks"],["irrigation","Irrigation Control","/irrigation"],["soil_moisture","Soil Moisture","/soil-moisture"],["water_source","Water Sources","/water-sources"],["water_quality","Water Quality","/water-quality"]
          ].filter(([key]) => enabledServices.includes(key)).map(([key,label,path]) => <Link key={key} to={path} className="rounded-lg border border-[#e4eeea] p-3 text-sm font-semibold text-[#245d53] hover:bg-[#f3faf6]">{label}<span className="ml-2 text-xs text-emerald-700">Active</span></Link>)}</div> : <p className="text-sm text-amber-800">No service is currently unlocked. Link a service or contact your administrator to activate your monthly subscription.</p>}
        </section>}
        {loading && (
          <div className="dashboard-loading">Loading verified telemetry…</div>
        )}
        {error && (
          <div className="dashboard-error">
            <AlertCircle size={18} />
            {error}
          </div>
        )}
        {hasTankAccess && (
          <section className="chart-card" aria-live="polite">
            <div className="chart-heading">
              <div>
                <h3>Tinkercad live water level</h3>
                <p>Simulation readings received by the HydroOS water-level API</p>
              </div>
              <span className={`connection-dot ${tinkercadStatus === "connected" ? "online" : "offline"}`} />
            </div>
            {tinkercadReading ? (
              <>
                <div className="stats-grid">
                  <StatCard label="Water level" value={`${Number(tinkercadReading.waterLevelCm).toFixed(1)} cm`} detail="Latest simulation reading" icon={<Droplets size={20} />} tone="green" />
                  <StatCard label="Water percentage" value={`${Number(tinkercadReading.waterPercent).toFixed(1)}%`} detail="Tank capacity estimate" icon={<Gauge size={20} />} tone="blue" />
                  <StatCard label="Distance to water" value={`${Number(tinkercadReading.distanceCm).toFixed(1)} cm`} detail="Ultrasonic sensor distance" icon={<Radio size={20} />} tone="cyan" />
                  <StatCard label="Sensor source" value={tinkercadReading.source || "Simulation"} detail={tinkercadReading.updatedAt ? new Date(tinkercadReading.updatedAt).toLocaleTimeString() : "Timestamp unavailable"} icon={<Activity size={20} />} tone="purple" />
                </div>
                <div className="mt-3 h-3 overflow-hidden rounded-full bg-[#e5efec]">
                  <div className="h-full rounded-full bg-[#35b895] transition-all" style={{ width: `${Math.min(100, Math.max(0, Number(tinkercadReading.waterPercent)))}%` }} />
                </div>
              </>
            ) : (
              <p className="telemetry-empty">
                {tinkercadStatus === "connecting" ? "Connecting to the water-level API…" : "The water-level API is unavailable. No live simulation reading has been received."}
              </p>
            )}
            <p className="mt-2 text-xs text-[#78918e]">
              {tinkercadStatus === "connected" ? "API connected · refreshed every 3 seconds" : "Waiting for an API connection"}
            </p>
          </section>
        )}
        {hasTankAccess && <TinkercadDemoPanel />}

        <div className="dashboard-scope-note">
          <Radio size={15} /> Live updates are delivered through
          organization-scoped Socket.IO events.
        </div>
        {hasTankAccess && <div className="stats-grid">
          <StatCard
            label="Monitored tanks"
            value={summary.monitoredTanks ?? "—"}
            detail={`${summary.tanks ?? 0} total tanks`}
            icon={icons.tanks}
          />
          <StatCard
            label="Connected devices"
            value={summary.connectedDevices ?? "—"}
            detail={`${summary.offlineDevices ?? 0} offline`}
            icon={icons.devices}
            tone="cyan"
          />
          <StatCard
            label="Average water level"
            value={
              summary.averageWaterLevel == null
                ? "—"
                : `${summary.averageWaterLevel}%`
            }
            detail="Current stored measurements"
            icon={icons.level}
            tone="blue"
          />
          <StatCard
            label="Water availability"
            value={
              summary.waterAvailabilityLiters == null
                ? "—"
                : `${Math.round(summary.waterAvailabilityLiters).toLocaleString()} L`
            }
            detail="Across monitored tanks"
            icon={icons.usage}
            tone="green"
          />
          <StatCard
            label="24h flow volume"
            value={
              summary.waterConsumptionLiters == null
                ? "—"
                : `${Math.round(summary.waterConsumptionLiters).toLocaleString()} L`
            }
            detail="Calculated from stored flow"
            icon={<Waves size={20} />}
            tone="purple"
          />
          <StatCard
            label="Last communication"
            value={
              summary.lastReadingAt
                ? new Date(summary.lastReadingAt).toLocaleTimeString()
                : "—"
            }
            detail={
              summary.lastReadingAt
                ? new Date(summary.lastReadingAt).toLocaleDateString()
                : "No readings"
            }
            icon={<RefreshCw size={20} />}
            tone="amber"
          />
        </div>}
        <div className="monitoring-toolbar">
          {hasTankAccess && <label>
            Tank
            <select
              value={filters.tankId}
              onChange={(event) =>
                setFilters((current) => ({
                  ...current,
                  tankId: event.target.value,
                }))
              }
            >
              <option value="">All assigned tanks</option>
              {(overview?.tanks || []).map((tank) => (
                <option key={tank._id} value={tank._id}>
                  {tank.name} ({tank.code})
                </option>
              ))}
            </select>
          </label>}
          <label>
            From
            <input
              type="date"
              value={filters.from}
              onChange={(event) =>
                setFilters((current) => ({
                  ...current,
                  from: event.target.value,
                }))
              }
            />
          </label>
          <label>
            To
            <input
              type="date"
              value={filters.to}
              onChange={(event) =>
                setFilters((current) => ({
                  ...current,
                  to: event.target.value,
                }))
              }
            />
          </label>
          <label>
            Grouping
            <select
              value={filters.granularity}
              onChange={(event) =>
                setFilters((current) => ({
                  ...current,
                  granularity: event.target.value,
                }))
              }
            >
              <option value="hour">Hourly</option>
              <option value="day">Daily</option>
              <option value="week">Weekly</option>
              <option value="month">Monthly</option>
            </select>
          </label>
        </div>
        {history.error && (
          <div className="dashboard-error">
            <AlertCircle size={18} />
            {history.error}
          </div>
        )}
        {!isOperator && (history.loading ? (
          <div className="module-empty">Loading historical telemetry…</div>
        ) : (
          <div className="monitoring-chart-grid">
            <article className="chart-card">
              <div className="chart-heading">
                <div>
                  <h3>Water level trend</h3>
                  <p>Actual stored sensor measurements</p>
                </div>
                <Gauge size={20} />
              </div>
              <MetricChart
                points={points}
                field="waterLevel"
                label="Water level"
              />
            </article>
            <article className="chart-card">
              <div className="chart-heading">
                <div>
                  <h3>Flow and consumption</h3>
                  <p>Flow rate and calculated usage</p>
                </div>
                <Waves size={20} />
              </div>
              <MetricChart
                points={points}
                field="flowRate"
                color="#487fc2"
                label="Flow rate"
              />
            </article>
            <article className="chart-card">
              <div className="chart-heading">
                <div>
                  <h3>Temperature</h3>
                  <p>Stored water temperature</p>
                </div>
                <Thermometer size={20} />
              </div>
              <MetricChart
                points={points}
                field="temperature"
                color="#d58b4f"
                label="Temperature"
              />
            </article>
            <article className="chart-card">
              <div className="chart-heading">
                <div>
                  <h3>Water quality</h3>
                  <p>pH, turbidity and conductivity</p>
                </div>
                <Droplets size={20} />
              </div>
              <div className="quality-metrics">
                <span>
                  <strong>{quality?.ph ?? "—"}</strong>pH
                </span>
                <span>
                  <strong>{quality?.turbidity ?? "—"}</strong>Turbidity
                </span>
                <span>
                  <strong>{quality?.electricalConductivity ?? "—"}</strong>µS/cm
                </span>
              </div>
              <MetricChart
                points={points}
                field="ph"
                color="#9b67bf"
                label="pH"
              />
            </article>
          </div>
        ))}

        {hasTankAccess && <div className="monitoring-lower-grid">
          <article className="chart-card">
            <div className="chart-heading">
              <div>
                <h3>Device connection status</h3>
                <p>Online only after a recent heartbeat</p>
              </div>
              <Cpu size={20} />
            </div>
            <div className="monitoring-device-list">
              {(overview?.devices || []).map((device) => (
                <div className="monitoring-device" key={device._id}>
                  <span
                    className={`connection-dot ${device.connectionStatus}`}
                  />
                  <div>
                    <strong>{device.name}</strong>
                    <small>
                      {device.tankId?.name || "Unassigned"} ·{" "}
                      {device.lastSeenAt
                        ? new Date(device.lastSeenAt).toLocaleString()
                        : "Never communicated"}
                    </small>
                  </div>
                  <Battery size={16} />
                </div>
              ))}
            </div>
            {!overview?.devices?.length && (
              <div className="telemetry-empty">
                No devices in the authorized monitoring scope.
              </div>
            )}
          </article>
          <article className="chart-card">
            <div className="chart-heading">
              <div>
                <h3>Latest sensor readings</h3>
                <p>Newest authenticated measurements</p>
              </div>
              <Activity size={20} />
            </div>
            <div className="monitoring-reading-list">
              {(overview?.latestReadings || []).slice(0, 8).map((reading) => (
                <div className="monitoring-device" key={reading._id}>
                  <div>
                    <strong>
                      {reading.waterVolume ?? reading.waterLevel ?? "—"} L
                    </strong>
                    <small>
                      {reading.flowRate == null
                        ? "No flow"
                        : `${reading.flowRate} L/min`}{" "}
                      · {new Date(reading.measuredAt).toLocaleString()}
                    </small>
                  </div>
                  <span>
                    {reading.batteryLevel == null
                      ? "—"
                      : `${reading.batteryLevel}%`}
                  </span>
                </div>
              ))}
            </div>
          </article>
        </div>}
      </section>
    </AdminLayout>
  );
}


function TinkercadDemoPanel() {
  const [draftUrl, setDraftUrl] = useState(() => window.localStorage.getItem("hydroos.tinkercad.url") || "");
  const [circuitUrl, setCircuitUrl] = useState(() => window.localStorage.getItem("hydroos.tinkercad.url") || "");
  const [distanceCm, setDistanceCm] = useState(40);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  function saveCircuitLink(event) {
    event.preventDefault();
    try {
      const parsed = new URL(draftUrl.trim());
      if (parsed.protocol !== "https:" || !/(^|\.)tinkercad\.com$/i.test(parsed.hostname)) {
        throw new Error("Enter a valid HTTPS Tinkercad public circuit link.");
      }
      window.localStorage.setItem("hydroos.tinkercad.url", parsed.toString());
      setCircuitUrl(parsed.toString());
      setMessage("Tinkercad circuit link saved in this browser.");
    } catch (error) {
      setMessage(error.message || "Please enter a valid Tinkercad link.");
    }
  }

  async function syncManualReading() {
    const tankHeightCm = 120;
    const level = Math.max(0, Math.min(tankHeightCm, tankHeightCm - Number(distanceCm)));
    setSaving(true);
    setMessage("");
    try {
      await api.post("/water-level", {
        distanceCm: Number(distanceCm),
        waterLevelCm: level,
        waterPercent: (level / tankHeightCm) * 100,
        tankHeightCm,
        source: "HydroOS Manual Demo",
      });
      setMessage("Manual demo reading sent. The live dashboard will update automatically.");
    } catch (error) {
      setMessage(error.response?.data?.message || "Could not send the manual demo reading.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="chart-card space-y-4" aria-label="Tinkercad live demo">
      <div className="chart-heading">
        <div>
          <h3>Tinkercad Live Demo</h3>
          <p>Connect a public circuit and demonstrate live tank readings without physical hardware.</p>
        </div>
        <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">Demo mode</span>
      </div>

      <form onSubmit={saveCircuitLink} className="flex flex-col gap-2 sm:flex-row">
        <label className="min-w-0 flex-1">
          <span className="mb-1 block text-xs font-semibold text-[#50726e]">Public Tinkercad circuit URL</span>
          <input
            type="url"
            value={draftUrl}
            onChange={(event) => setDraftUrl(event.target.value)}
            placeholder="https://www.tinkercad.com/things/..."
            className="w-full rounded-lg border border-[#dce9e5] px-3 py-2 text-sm"
          />
        </label>
        <button type="submit" className="self-end rounded-lg bg-[#145d50] px-4 py-2.5 text-sm font-bold text-white">Save link</button>
      </form>

      {circuitUrl ? (
        <div className="space-y-2">
          <div className="overflow-hidden rounded-xl border border-[#dce9e5] bg-[#f5faf8]">
            <iframe
              title="Tinkercad circuit preview"
              src={circuitUrl}
              loading="lazy"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
              className="h-[420px] w-full"
            />
          </div>
          <p className="text-xs text-[#78918e]">
            If Tinkercad blocks the embedded preview, open the circuit in a separate tab and run the Serial Monitor there.
            <a className="ml-1 font-bold text-[#187761] underline" href={circuitUrl} target="_blank" rel="noreferrer">Open Tinkercad</a>
          </p>
          <button type="button" onClick={() => { window.localStorage.removeItem("hydroos.tinkercad.url"); setCircuitUrl(""); setDraftUrl(""); }} className="text-xs font-semibold text-[#78918e] underline">Remove saved circuit link</button>
        </div>
      ) : (
        <p className="rounded-lg bg-[#f5faf8] p-4 text-sm text-[#78918e]">Save your public Tinkercad circuit link to show its preview here. Tinkercad may require opening the simulation in a separate tab.</p>
      )}

      <div className="rounded-xl border border-[#dce9e5] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="font-bold text-[#214f4b]">Manual / Simulated Sync</h4>
            <p className="text-xs text-[#78918e]">Backup control for client presentations · tank height: 120 cm</p>
          </div>
          <strong className="text-lg text-[#145d50]">{Number(distanceCm).toFixed(0)} cm</strong>
        </div>
        <label className="mt-3 block">
          <span className="mb-2 block text-xs font-semibold text-[#50726e]">Distance from sensor to water</span>
          <input type="range" min="0" max="120" step="1" value={distanceCm} onChange={(event) => setDistanceCm(Number(event.target.value))} className="w-full accent-emerald-700" />
        </label>
        <div className="flex items-center justify-between gap-3 text-xs text-[#78918e]">
          <span>0 cm (full)</span><span>120 cm (empty)</span>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-[#50726e]">Calculated level: <strong>{(120 - distanceCm).toFixed(0)} cm</strong> · <strong>{((120 - distanceCm) / 120 * 100).toFixed(1)}%</strong></p>
          <button type="button" disabled={saving} onClick={syncManualReading} className="rounded-lg bg-[#a2e8cc] px-4 py-2.5 text-sm font-bold text-[#073a37] disabled:opacity-60">{saving ? "Sending…" : "Sync demo reading"}</button>
        </div>
      </div>
      {message && <p role="status" className="text-xs text-[#50726e]">{message}</p>}
    </section>
  );
}
