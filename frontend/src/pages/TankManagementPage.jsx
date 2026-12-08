import { useEffect, useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Droplets,
  Eye,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth/AuthContext";
import { AdminLayout } from "../layouts/AdminLayout";
import SatelliteLocationPicker from "../components/location/SatelliteLocationPicker";
import { LocationSummary } from "../components/location/LocationSummary";
import TankSatelliteViewer from "../components/location/TankSatelliteViewer";
import { ExportDialog } from "../components/exports/ExportDialog";

const emptyForm = {
  organizationId: "",
  name: "",
  code: "",
  shape: "cylindrical",
  dimensions: { diameter: "", length: "", width: "", height: "" },
  tankType: "ground",
  capacity: "",
  location: "",
  latitude: "",
  longitude: "",
  coordinates: { latitude: "", longitude: "" },
  adminLocation: { country: "Ethiopia", region: "Amhara", zone: "South Wollo", woreda: "", kebele: "" },
  mapAdded: false,
  installationDate: "",
  assignedOperatorId: "",
  status: "active",
  description: "",
  currentWaterLevel: 0,
  minimumWaterLevel: 0,
  maximumWaterLevel: "",
};
const tankTypes = ["ground", "overhead", "underground", "reservoir", "other"];
const tankShapes = [
  {
    value: "cylindrical",
    label: "Cylindrical",
    description: "Diameter and height",
  },
  {
    value: "rectangular",
    label: "Rectangular",
    description: "Length, width and height",
  },
  { value: "spherical", label: "Spherical", description: "Diameter" },
  {
    value: "custom",
    label: "Custom",
    description: "Enter the capacity directly",
  },
];
const managerRoles = ["SUPER_ADMIN", "ORGANIZATION_ADMIN", "SUB_ADMIN"];

export function TankManagementPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const canManage =
    managerRoles.includes((user?.systemRole || user?.role)) &&
    ((user?.systemRole || user?.role) !== "SUB_ADMIN" ||
      (user.permissions || []).some((permission) =>
        ["tanks:manage", "manage_tanks", "tanks"].includes(permission),
      ));
  const [state, setState] = useState({
    tanks: [],
    pagination: { page: 1, pages: 1, total: 0 },
    loading: true,
    error: "",
  });
  const [query, setQuery] = useState({
    search: "",
    status: "",
    tankType: "",
    zone: "",
    woreda: "",
    page: 1,
  });
  const [operators, setOperators] = useState([]);
  const [organizations, setOrganizations] = useState([]);
  const [form, setForm] = useState(null);
  const [formStep, setFormStep] = useState(1);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  async function loadTanks() {
    setState((current) => ({ ...current, loading: true, error: "" }));
    try {
      const { data } = await api.get("/tanks", {
        params: { ...query, limit: 10 },
      });
      setState({
        tanks: data.tanks,
        pagination: data.pagination,
        loading: false,
        error: "",
      });
    } catch (error) {
      setState((current) => ({
        ...current,
        loading: false,
        error: error.response?.data?.message || "Tanks could not be loaded.",
      }));
    }
  }
  useEffect(() => {
    loadTanks();
  }, [query.search, query.status, query.tankType, query.zone, query.woreda, query.page]);
  useEffect(() => {
    if (canManage)
      api
        .get("/tanks/operators")
        .then(({ data }) => setOperators(data.operators))
        .catch(() => setOperators([]));
    if ((user?.systemRole || user?.role) === "SUPER_ADMIN")
      api
        .get("/dashboard/overview")
        .then(({ data }) => setOrganizations(data.organizations))
        .catch(() => setOrganizations([]));
  }, [canManage, (user?.systemRole || user?.role)]);

  const summary = useMemo(
    () => ({
      active: state.tanks.filter((tank) => tank.status === "active").length,
      capacity: state.tanks.reduce(
        (total, tank) => total + (tank.capacity || 0),
        0,
      ),
    }),
    [state.tanks],
  );
  function updateQuery(key, value) {
    setQuery((current) => ({
      ...current,
      [key]: value,
      ...(key !== "page" ? { page: 1 } : {}),
    }));
  }
  function openForm(tank = null) {
    setForm(
      tank
        ? {
            ...emptyForm,
            ...tank,
            dimensions: { ...emptyForm.dimensions, ...(tank.dimensions || {}) },
            installationDate: tank.installationDate?.slice(0, 10) || "",
            assignedOperatorId:
              tank.assignedOperatorId?._id || tank.assignedOperatorId || "",
            coordinates: tank.coordinates || { latitude: tank.latitude ?? "", longitude: tank.longitude ?? "" },
            adminLocation: tank.adminLocation || { country: "Ethiopia", region: "Amhara", zone: "South Wollo", woreda: "", kebele: "" },
            mapAdded: Boolean(tank.mapAdded),
          }
        : { ...emptyForm, dimensions: { ...emptyForm.dimensions } },
    );
    setFormStep(tank ? 2 : 1);
    setFormError("");
  }
  useEffect(() => {
    if (location.pathname.endsWith("/new")) openForm();
  }, [location.pathname]);
  function updateForm(event) {
    setForm((current) => ({
      ...current,
      [event.target.name]: event.target.value,
    }));
  }
  function updateDimension(event) {
    setForm((current) => ({
      ...current,
      dimensions: {
        ...current.dimensions,
        [event.target.name]: event.target.value,
      },
    }));
  }
  function calculatedCapacity() {
    const values = Object.fromEntries(
      Object.entries(form.dimensions).map(([key, value]) => [
        key,
        Number(value),
      ]),
    );
    if (
      form.shape === "cylindrical" &&
      values.diameter > 0 &&
      values.height > 0
    )
      return Math.round(
        Math.PI * (values.diameter / 2) ** 2 * values.height * 1000,
      );
    if (
      form.shape === "rectangular" &&
      values.length > 0 &&
      values.width > 0 &&
      values.height > 0
    )
      return Math.round(values.length * values.width * values.height * 1000);
    if (form.shape === "spherical" && values.diameter > 0)
      return Math.round((4 / 3) * Math.PI * (values.diameter / 2) ** 3 * 1000);
    return "";
  }
  async function saveTank(event) {
    event.preventDefault();
    setSaving(true);
    setFormError("");
    try {
      const capacity =
        form.shape === "custom" ? form.capacity : calculatedCapacity();
      const latitudeValue = form.coordinates?.latitude ?? form.latitude;
      const longitudeValue = form.coordinates?.longitude ?? form.longitude;
      const latitude = latitudeValue === "" || latitudeValue == null ? null : Number(latitudeValue);
      const longitude = longitudeValue === "" || longitudeValue == null ? null : Number(longitudeValue);
      const payload = {
        ...form,
        capacity: Number(capacity),
        dimensions: Object.fromEntries(
          Object.entries(form.dimensions).map(([key, value]) => [
            key,
            value === "" ? null : Number(value),
          ]),
        ),
        currentWaterLevel: Number(form.currentWaterLevel || 0),
        minimumWaterLevel: Number(form.minimumWaterLevel || 0),
        maximumWaterLevel: Number(form.maximumWaterLevel || capacity),
        latitude,
        longitude,
        coordinates: { latitude, longitude },
        adminLocation: form.adminLocation,
        mapAdded: Boolean(form.mapAdded || (latitude !== null && longitude !== null)),
        assignedOperatorId: form.assignedOperatorId || null,
      };
      if ((user.systemRole || user.role) === "SUPER_ADMIN" && !form._id)
        payload.organizationId = form.organizationId;
      if (form._id) await api.patch(`/tanks/${form._id}`, payload);
      else await api.post("/tanks", payload);
      setForm(null);
      await loadTanks();
    } catch (error) {
      setFormError(error.response?.data?.message || "Tank could not be saved.");
    } finally {
      setSaving(false);
    }
  }
  async function deactivate(tank) {
    if (!window.confirm(`Deactivate ${tank.name}? This preserves its history.`))
      return;
    try {
      await api.delete(`/tanks/${tank._id}`);
      await loadTanks();
    } catch (error) {
      setState((current) => ({
        ...current,
        error:
          error.response?.data?.message || "Tank could not be deactivated.",
      }));
    }
  }

  return (
    <AdminLayout title="Water Tanks">
      <section className="module-page tank-page">
        <div className="module-header">
          <div>
            <p className="dashboard-kicker">HydroOS infrastructure</p>
            <h1>Water tank management</h1>
            <p>
              Register, monitor and maintain tanks within your authorized scope.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ExportDialog endpoint="/exports/assets" title="Export products and assets" filename="products-assets-export" label="Download assets" />
            {canManage && (
              <button className="module-action-button" onClick={() => openForm()}>
                <Plus size={17} /> Register tank
              </button>
            )}
          </div>
        </div>
        <div className="tank-stat-grid">
          <div>
            <span>Total records</span>
            <strong>{state.pagination.total}</strong>
            <small>Authorized tanks</small>
          </div>
          <div>
            <span>Active on this page</span>
            <strong>{summary.active}</strong>
            <small>Operational tanks</small>
          </div>
          <div>
            <span>Listed capacity</span>
            <strong>{summary.capacity.toLocaleString()} L</strong>
            <small>Current page</small>
          </div>
        </div>
        <div className="tank-toolbar">
          <label className="tank-search">
            <Search size={17} />
            <input
              value={query.search}
              onChange={(event) => updateQuery("search", event.target.value)}
              placeholder="Search name, ID or location"
            />
          </label>
          <select
            value={query.status}
            onChange={(event) => updateQuery("status", event.target.value)}
          >
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="deactivated">Deactivated</option>
          </select>
          <select
            value={query.tankType}
            onChange={(event) => updateQuery("tankType", event.target.value)}
          >
            <option value="">All types</option>
            {tankTypes.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
          <input
            value={query.zone}
            onChange={(event) => updateQuery("zone", event.target.value)}
            placeholder="Filter by zone"
            aria-label="Filter tanks by zone"
          />
          <input
            value={query.woreda}
            onChange={(event) => updateQuery("woreda", event.target.value)}
            placeholder="Filter by woreda"
            aria-label="Filter tanks by woreda"
          />
        </div>
        <TankSatelliteViewer />
        {state.error && <p className="form-message error">{state.error}</p>}
        {state.loading ? (
          <div className="module-empty">Loading verified tank records…</div>
        ) : (
          <div className="tank-table-wrap">
            <table className="tank-management-table">
              <thead>
                <tr>
                  <th>Tank</th>
                  <th>Type</th>
                  <th>Capacity</th>
                  <th>Water level</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {state.tanks.map((tank) => (
                  <tr key={tank._id}>
                    <td>
                      <strong>{tank.name}</strong>
                      <small>{tank.code}</small>
                      <div className="mt-1"><LocationSummary value={tank}/></div>
                    </td>
                    <td>{tank.tankType}</td>
                    <td>{tank.capacity.toLocaleString()} L</td>
                    <td>
                      <div className="level-cell">
                        <div>
                          <span
                            style={{
                              width: `${Math.min(tank.waterLevelPercentage, 100)}%`,
                            }}
                          />
                        </div>
                        <small>
                          {tank.waterLevelPercentage}% ·{" "}
                          {tank.remainingWaterVolume.toLocaleString()} L
                        </small>
                      </div>
                    </td>
                    <td>
                      <span className={`status-pill ${tank.status}`}>
                        {tank.status}
                      </span>
                    </td>
                    <td>
                      <div className="table-actions">
                        <ExportDialog endpoint="/exports/tank-data" params={{ tankId: tank._id }} title={`Export ${tank.name}`} filename={`tank-${tank.code}-data`} label="Download" />
                        <button
                          title="View details"
                          onClick={() => navigate(`/tanks/${tank._id}`)}
                        >
                          <Eye size={16} />
                        </button>
                        {canManage && (
                          <>
                            <button
                              title="Edit tank"
                              onClick={() => openForm(tank)}
                            >
                              <Pencil size={16} />
                            </button>
                            {tank.status !== "deactivated" && (
                              <button
                                title="Deactivate tank"
                                onClick={() => deactivate(tank)}
                              >
                                <Trash2 size={16} />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!state.tanks.length && (
              <div className="module-empty">
                No tanks match the selected filters.
              </div>
            )}
          </div>
        )}
        <div className="tank-pagination">
          <span>{state.pagination.total} records</span>
          <div>
            <button
              disabled={query.page <= 1}
              onClick={() => updateQuery("page", query.page - 1)}
            >
              <ChevronLeft size={16} />
            </button>
            <span>
              Page {query.page} of {Math.max(state.pagination.pages, 1)}
            </span>
            <button
              disabled={query.page >= state.pagination.pages}
              onClick={() => updateQuery("page", query.page + 1)}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
        {form && (
          <div className="modal-backdrop" role="presentation">
            <div className="tank-modal" role="dialog" aria-modal="true">
              <div className="modal-heading">
                <div>
                  <p className="dashboard-kicker">
                    Tank registry · Step {formStep} of 2
                  </p>
                  <h2>{form._id ? "Edit tank" : "Register tank"}</h2>
                </div>
                <button onClick={() => setForm(null)} aria-label="Close">
                  ×
                </button>
              </div>
              <form className="tank-form" onSubmit={saveTank}>
                {formStep === 1 ? (
                  <>
                    <p className="shape-instruction">
                      Select the tank shape first. The measurements and capacity
                      fields will match your selection.
                    </p>
                    <div className="shape-selection">
                      {tankShapes.map((shape) => (
                        <button
                          type="button"
                          className={`shape-option ${form.shape === shape.value ? "selected" : ""}`}
                          key={shape.value}
                          onClick={() =>
                            setForm((current) => ({
                              ...current,
                              shape: shape.value,
                            }))
                          }
                        >
                          <span className={`shape-preview ${shape.value}`} />
                          <strong>{shape.label}</strong>
                          <small>{shape.description}</small>
                        </button>
                      ))}
                    </div>
                    <div className="modal-actions">
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => setForm(null)}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="module-action-button"
                        onClick={() => setFormStep(2)}
                      >
                        Continue
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="form-grid">
                      {(user.systemRole || user.role) === "SUPER_ADMIN" && !form._id && (
                        <label>
                          Organization
                          <select
                            required
                            name="organizationId"
                            value={form.organizationId}
                            onChange={updateForm}
                          >
                            <option value="">Select organization</option>
                            {organizations.map((organization) => (
                              <option
                                key={organization._id}
                                value={organization._id}
                              >
                                {organization.name} ({organization.code})
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      <label>
                        Tank name
                        <input
                          required
                          name="name"
                          value={form.name}
                          onChange={updateForm}
                        />
                      </label>
                      <label>
                        Identification number
                        <input
                          required
                          name="code"
                          value={form.code}
                          onChange={updateForm}
                        />
                      </label>
                      <div className="shape-summary">
                        <span>Selected shape</span>
                        <strong>
                          {
                            tankShapes.find(
                              (shape) => shape.value === form.shape,
                            )?.label
                          }
                        </strong>
                        <button type="button" onClick={() => setFormStep(1)}>
                          Change shape
                        </button>
                      </div>
                      {form.shape === "cylindrical" && (
                        <>
                          <label>
                            Diameter (m)
                            <input
                              required
                              min="0.01"
                              step="any"
                              type="number"
                              name="diameter"
                              value={form.dimensions.diameter}
                              onChange={updateDimension}
                            />
                          </label>
                          <label>
                            Height (m)
                            <input
                              required
                              min="0.01"
                              step="any"
                              type="number"
                              name="height"
                              value={form.dimensions.height}
                              onChange={updateDimension}
                            />
                          </label>
                        </>
                      )}
                      {form.shape === "rectangular" && (
                        <>
                          <label>
                            Length (m)
                            <input
                              required
                              min="0.01"
                              step="any"
                              type="number"
                              name="length"
                              value={form.dimensions.length}
                              onChange={updateDimension}
                            />
                          </label>
                          <label>
                            Width (m)
                            <input
                              required
                              min="0.01"
                              step="any"
                              type="number"
                              name="width"
                              value={form.dimensions.width}
                              onChange={updateDimension}
                            />
                          </label>
                          <label>
                            Height (m)
                            <input
                              required
                              min="0.01"
                              step="any"
                              type="number"
                              name="height"
                              value={form.dimensions.height}
                              onChange={updateDimension}
                            />
                          </label>
                        </>
                      )}
                      {form.shape === "spherical" && (
                        <label>
                          Diameter (m)
                          <input
                            required
                            min="0.01"
                            step="any"
                            type="number"
                            name="diameter"
                            value={form.dimensions.diameter}
                            onChange={updateDimension}
                          />
                        </label>
                      )}
                      <label>
                        Capacity (liters)
                        <input
                          required
                          min="1"
                          type="number"
                          name="capacity"
                          value={
                            form.shape === "custom"
                              ? form.capacity
                              : calculatedCapacity()
                          }
                          onChange={updateForm}
                          readOnly={form.shape !== "custom"}
                        />
                      </label>
                      <label>
                        Tank type
                        <select
                          name="tankType"
                          value={form.tankType}
                          onChange={updateForm}
                        >
                          {tankTypes.map((type) => (
                            <option key={type} value={type}>
                              {type}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Location
                        <input
                          name="location"
                          value={form.location}
                          onChange={updateForm}
                        />
                      </label>
                      <label>
                        Installation date
                        <input
                          type="date"
                          name="installationDate"
                          value={form.installationDate}
                          onChange={updateForm}
                        />
                      </label>
                      <div className="form-span-two">
                        <SatelliteLocationPicker
                          value={{ coordinates: form.coordinates, adminLocation: form.adminLocation, mapAdded: form.mapAdded }}
                          onChange={(value) => setForm((current) => ({ ...current, ...value, latitude: value.coordinates.latitude, longitude: value.coordinates.longitude }))}
                        />
                      </div>
                      <label>
                        Assigned operator
                        <select
                          name="assignedOperatorId"
                          value={form.assignedOperatorId}
                          onChange={updateForm}
                        >
                          <option value="">Unassigned</option>
                          {operators.map((operator) => (
                            <option key={operator._id} value={operator._id}>
                              {operator.firstname} {operator.lastname} (
                              {operator.email})
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Status
                        <select
                          name="status"
                          value={form.status}
                          onChange={updateForm}
                        >
                          <option value="active">Active</option>
                          <option value="suspended">Suspended</option>
                          <option value="deactivated">Deactivated</option>
                        </select>
                      </label>
                      <label>
                        Current water level (L)
                        <input
                          min="0"
                          type="number"
                          name="currentWaterLevel"
                          value={form.currentWaterLevel}
                          onChange={updateForm}
                        />
                      </label>
                      <label>
                        Minimum water level (L)
                        <input
                          min="0"
                          type="number"
                          name="minimumWaterLevel"
                          value={form.minimumWaterLevel}
                          onChange={updateForm}
                        />
                      </label>
                      <label>
                        Maximum water level (L)
                        <input
                          min="0"
                          type="number"
                          name="maximumWaterLevel"
                          value={form.maximumWaterLevel}
                          onChange={updateForm}
                        />
                      </label>
                    </div>
                    <label>
                      Description
                      <textarea
                        name="description"
                        rows="3"
                        value={form.description}
                        onChange={updateForm}
                      />
                    </label>
                    {formError && (
                      <p className="form-message error">{formError}</p>
                    )}
                    <div className="modal-actions">
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => setFormStep(1)}
                      >
                        Back
                      </button>
                      <button
                        className="module-action-button"
                        disabled={saving}
                      >
                        {saving ? "Saving…" : "Save tank"}
                      </button>
                    </div>
                  </>
                )}
              </form>
            </div>
          </div>
        )}
      </section>
    </AdminLayout>
  );
}

export function TankDetailsPage() {
  const { user } = useAuth();
  const [state, setState] = useState({ tank: null, loading: true, error: "" });
  const [readings, setReadings] = useState([]);
  const [connection, setConnection] = useState({ circuitUrl: "", savedCircuits: [], sensorHeightCm: "", enabled: false });
  const [circuitName, setCircuitName] = useState("");
  const [simulationEnabled, setSimulationEnabled] = useState(false);
  const [simulationRate, setSimulationRate] = useState(2500);
  const [simulationValue, setSimulationValue] = useState(62);
  const [savingSimulation, setSavingSimulation] = useState(false);
  const [simulationMessage, setSimulationMessage] = useState("");
  const [savingConnection, setSavingConnection] = useState(false);
  const [connectionMessage, setConnectionMessage] = useState("");
  const [historyError, setHistoryError] = useState("");
  const id = window.location.pathname.split("/").pop();
  const canManage = ["SUPER_ADMIN", "ORGANIZATION_ADMIN", "SUB_ADMIN"].includes(user?.systemRole || user?.role);

  async function loadReadings() {
    try {
      const { data } = await api.get(`/tanks/${id}/tinkercad/readings`, { params: { limit: 100 } });
      setReadings(data.readings || []);
      setHistoryError("");
    } catch (error) {
      setHistoryError(error.response?.data?.message || "Could not load sensor history.");
    }
  }

  useEffect(() => {
    api.get(`/tanks/${id}`)
      .then(({ data }) => {
        const currentTank = data.tank;
        setState({ tank: currentTank, loading: false, error: "" });
        const config = currentTank.tinkercadConnection || {};
        setConnection({ circuitUrl: config.circuitUrl || "", savedCircuits: config.savedCircuits || [], sensorHeightCm: config.sensorHeightCm || "", enabled: Boolean(config.enabled) });
      })
      .catch((error) => setState({ tank: null, loading: false, error: error.response?.data?.message || "Tank could not be loaded." }));
    loadReadings();
    const timer = window.setInterval(loadReadings, 5000);
    return () => window.clearInterval(timer);
  }, [id]);

  async function saveConnection(event) {
    event.preventDefault();
    setSavingConnection(true);
    setConnectionMessage("");
    try {
      const { data } = await api.patch(`/tanks/${id}/tinkercad`, {
        ...connection,
        savedCircuits: connection.savedCircuits || [],
        sensorHeightCm: Number(connection.sensorHeightCm),
      });
      setConnection(data.tinkercadConnection);
      setConnectionMessage("Tinkercad settings saved.");
      setState((current) => ({ ...current, tank: { ...current.tank, tinkercadConnection: data.tinkercadConnection } }));
    } catch (error) {
      setConnectionMessage(error.response?.data?.message || "Could not save Tinkercad settings.");
    } finally {
      setSavingConnection(false);
    }
  }

  useEffect(() => {
    if (!simulationEnabled || !state.tank) return undefined;
    const timer = window.setInterval(async () => {
      setSimulationValue(current => {
        const next = Math.max(0, Math.min(100, current + (Math.random() * 12 - 6)));
        api.post('/tanks/' + id + '/tinkercad/simulate', { waterPercent: Number(next.toFixed(1)), tankHeightCm: Number(connection.sensorHeightCm || state.tank.dimensions?.height * 100 || 0) })
          .then(() => loadReadings())
          .catch(error => setSimulationMessage(error.response?.data?.message || 'Simulation bridge error.'));
        return Number(next.toFixed(1));
      });
    }, simulationRate);
    return () => window.clearInterval(timer);
  }, [simulationEnabled, simulationRate, id, state.tank?._id, connection.sensorHeightCm]);

  const tank = state.tank;
  const dimensions = tank?.dimensions || {};
  const dimensionLabels = { diameter: "Diameter", length: "Length", width: "Width", height: "Height" };
  const dimensionText = Object.entries(dimensionLabels).filter(([key]) => dimensions[key]).map(([key, label]) => `${label}: ${dimensions[key]} m`).join(" · ");
  const latest = readings[readings.length - 1];
  const percent = Number(latest?.waterPercent ?? 0);
  const chartPoints = readings.map((reading, index) => {
    const x = readings.length > 1 ? index / (readings.length - 1) * 100 : 50;
    return `${x},${100 - Number(reading.waterPercent || 0)}`;
  }).join(" ");
  const chartBars = readings.slice(-8);
  const pieStyle = { background: `conic-gradient(#0d9488 ${percent}%, #e2e8f0 0)` };

  return (
    <AdminLayout title="Tank details">
      <section className="module-page tank-page">
        <button className="back-link" onClick={() => window.history.back()}>← Back to tanks</button>
        {state.loading && <div className="module-empty">Loading tank details…</div>}
        {state.error && <p className="form-message error">{state.error}</p>}
        {tank && (
          <>
            <div className="module-header">
              <div>
                <p className="dashboard-kicker"><Droplets size={15} /> Tank registry</p>
                <h1>{tank.name}</h1>
                <p>{tank.code} · {tank.location || "Location not specified"}</p>
              </div>
              <span className={`status-pill ${tank.status}`}>{tank.status}</span>
            </div>
            <div className="tank-detail-grid">
              <div className="water-level-card">
                <div className="water-level-visual"><div style={{ height: `${Math.min(tank.waterLevelPercentage || 0, 100)}%` }} /></div>
                <div>
                  <span>Current water level</span>
                  <strong>{Number(tank.remainingWaterVolume || 0).toLocaleString()} L</strong>
                  <small>{tank.waterLevelPercentage || 0}% of {(tank.maximumWaterLevel || tank.capacity || 0).toLocaleString()} L maximum</small>
                </div>
              </div>
              <div className="detail-card">
                <h3>Tank information</h3>
                <dl>
                  <dt>Shape</dt><dd>{tank.shape || "Not specified"}</dd>
                  <dt>Measurements</dt><dd>{dimensionText || "Not specified"}</dd>
                  <dt>Tank type</dt><dd>{tank.tankType}</dd>
                  <dt>Capacity</dt><dd>{Number(tank.capacity || 0).toLocaleString()} L</dd>
                  <dt>Minimum level</dt><dd>{Number(tank.minimumWaterLevel || 0).toLocaleString()} L</dd>
                  <dt>Installation date</dt><dd>{tank.installationDate ? new Date(tank.installationDate).toLocaleDateString() : "Not specified"}</dd>
                  <dt>Assigned operator</dt><dd>{tank.assignedOperatorId ? `${tank.assignedOperatorId.firstname} ${tank.assignedOperatorId.lastname}` : "Unassigned"}</dd>
                  <dt>Coordinates</dt><dd>{tank.latitude ?? "—"}, {tank.longitude ?? "—"}</dd>
                </dl>
              </div>
            </div>
            {tank.mapAdded && <SatelliteLocationPicker readOnly value={{ coordinates: tank.coordinates || { latitude: tank.latitude, longitude: tank.longitude }, adminLocation: tank.adminLocation, mapAdded: true }} />}
            <div className="detail-card">
              <h3>Tinkercad sensor connection</h3>
              <p>HC-SR04 ultrasonic sensor · readings are stored for this tank only.</p>
              <form onSubmit={saveConnection} className="tank-tinkercad-form">
                <label>Circuit URL
                  <input type="url" value={connection.circuitUrl} placeholder="https://www.tinkercad.com/things/…" disabled={!canManage} onChange={(event) => setConnection((current) => ({ ...current, circuitUrl: event.target.value }))} />
                </label>
                <label>Sensor measurement height (cm)
                  <input type="number" min="1" step="any" value={connection.sensorHeightCm} placeholder="Measure sensor to tank bottom" disabled={!canManage} onChange={(event) => setConnection((current) => ({ ...current, sensorHeightCm: event.target.value }))} />
                </label>
                <label className="tank-tinkercad-toggle">
                  <input type="checkbox" checked={connection.enabled} disabled={!canManage} onChange={(event) => setConnection((current) => ({ ...current, enabled: event.target.checked }))} />
                  Enable sensor connection
                </label>
                {canManage && <button className="module-action-button" type="submit" disabled={savingConnection}>{savingConnection ? "Saving…" : "Save connection"}</button>}
                {connection.circuitUrl && <a href={connection.circuitUrl} target="_blank" rel="noreferrer">Open circuit in Tinkercad ↗</a>}
                {connectionMessage && <p className="form-message">{connectionMessage}</p>}
              </form>
              <div className="mt-4 rounded-xl border border-dashed border-teal-300 bg-teal-50/60 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2"><div><h4 className="font-bold text-teal-950">Public Tinkercad Circuit mode</h4><p className="text-sm text-teal-800">Save multiple public circuits and switch the active preview without changing the physical-hardware path.</p></div><span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-teal-800">Simulation</span></div>
                <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
                  <input value={circuitName} onChange={e=>setCircuitName(e.target.value)} placeholder="Circuit name" aria-label="Circuit name" className="rounded-lg border border-teal-200 bg-white px-3 py-2 text-sm"/>
                  <input value={connection.circuitUrl} onChange={e=>setConnection(v=>({...v,circuitUrl:e.target.value}))} placeholder="https://www.tinkercad.com/things/…" aria-label="Public Tinkercad circuit URL" className="rounded-lg border border-teal-200 bg-white px-3 py-2 text-sm"/>
                  <button type="button" className="module-action-button" disabled={!canManage || !/^https:\/\/www\.tinkercad\.com\/things\//i.test(connection.circuitUrl)} onClick={()=>{const item={name:circuitName.trim()||'Public circuit '+(connection.savedCircuits.length+1),url:connection.circuitUrl.trim()};setConnection(v=>({...v,savedCircuits:[...v.savedCircuits.filter(x=>x.url!==item.url),item]}));setCircuitName('');setConnectionMessage('Circuit added. Save connection to persist it.');}}>Add circuit</button>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {(connection.savedCircuits||[]).map((item,index)=><div key={item.url} className="flex items-center gap-2 rounded-lg border border-teal-200 bg-white px-3 py-2 text-sm"><button type="button" className="font-semibold text-teal-900" onClick={()=>setConnection(v=>({...v,circuitUrl:item.url}))}>{item.name||'Circuit '+(index+1)}</button><button type="button" aria-label={'Remove '+item.name} disabled={!canManage} onClick={()=>setConnection(v=>({...v,savedCircuits:v.savedCircuits.filter(x=>x.url!==item.url)}))}>×</button></div>)}
                </div>
                {connection.circuitUrl && <div className="mt-3 overflow-hidden rounded-xl border border-teal-200 bg-white"><div className="flex flex-wrap items-center justify-between gap-2 p-3"><strong className="text-sm text-teal-950">Active public circuit preview</strong><a className="text-sm font-semibold text-teal-700 underline" href={connection.circuitUrl} target="_blank" rel="noreferrer">Open in Tinkercad ↗</a></div><iframe title="Public Tinkercad circuit" src={connection.circuitUrl} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-forms allow-popups" className="h-80 w-full border-0" onError={()=>setSimulationMessage('Tinkercad may block embedding. Use Open in Tinkercad instead.')}/><p className="px-3 pb-3 text-xs text-slate-500">If Tinkercad blocks embedding, open the circuit in a new tab. The share URL itself does not provide raw telemetry.</p></div>}
                <div className="mt-4 rounded-lg border border-teal-200 bg-white p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2"><div><strong className="text-sm text-teal-950">HydroOS simulated telemetry bridge</strong><p className="text-xs text-slate-500">Automatic test values are sent to the authorized tank telemetry API.</p></div><label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={simulationEnabled} onChange={e=>setSimulationEnabled(e.target.checked)}/>Auto cycle</label></div>
                  <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto]"><label className="text-xs font-semibold text-slate-600">Water level (%)<input type="number" min="0" max="100" value={simulationValue} onChange={e=>setSimulationValue(Math.max(0,Math.min(100,Number(e.target.value))))} className="mt-1 w-full rounded-lg border p-2 text-sm"/></label><label className="text-xs font-semibold text-slate-600">Update interval<select value={simulationRate} onChange={e=>setSimulationRate(Number(e.target.value))} className="mt-1 w-full rounded-lg border p-2 text-sm"><option value="1000">1 second</option><option value="2500">2.5 seconds</option><option value="5000">5 seconds</option></select></label><button type="button" disabled={savingSimulation} onClick={async()=>{setSavingSimulation(true);setSimulationMessage('');try{await api.post('/tanks/'+id+'/tinkercad/simulate',{waterPercent:Number(simulationValue),tankHeightCm:Number(connection.sensorHeightCm||tank?.dimensions?.height*100||0)});await loadReadings();setSimulationMessage('Simulation reading sent and charts refreshed.');}catch(error){setSimulationMessage(error.response?.data?.message||'Could not send simulation reading. Check tank height and access.');}finally{setSavingSimulation(false);}}} className="module-action-button self-end">{savingSimulation?'Sending…':'Send test reading'}</button></div>
                  {simulationMessage && <p role="status" className="mt-2 text-xs text-teal-800">{simulationMessage}</p>}
                </div>
              </div>
              <p className="tank-tinkercad-help">Physical sensor hardware and its bridge remain available independently. Public circuit previews may be blocked by Tinkercad browser embedding policy; telemetry is delivered through the authenticated HydroOS bridge.</p>
            </div>
            <div className="detail-card">
              <div className="module-header"><div><h3>Live water monitoring</h3><p>{latest ? `Last reading: ${new Date(latest.measuredAt).toLocaleString()}` : "Waiting for the first Tinkercad reading…"}</p></div><span className={`status-pill ${latest ? "active" : "suspended"}`}>{latest ? "Receiving data" : "No readings"}</span></div>
              <div className="tank-analytics-grid">
                <div className="tank-analytics-metric"><span>Water level</span><strong>{latest ? `${Number(latest.waterPercent).toFixed(1)}%` : "—"}</strong></div>
                <div className="tank-analytics-metric"><span>Distance</span><strong>{latest ? `${Number(latest.distanceCm).toFixed(1)} cm` : "—"}</strong></div>
                <div className="tank-analytics-metric"><span>Water depth</span><strong>{latest ? `${Number(latest.waterLevelCm).toFixed(1)} cm` : "—"}</strong></div>
                <div className="tank-analytics-metric"><span>Estimated volume</span><strong>{latest ? `${Number(latest.waterVolumeLiters || 0).toLocaleString()} L` : "—"}</strong></div>
              </div>
              <div className="tank-analytics-grid">
                <div className="tank-chart-card"><h4>Water level trend</h4>
                  {readings.length ? <svg viewBox="0 0 100 100" role="img" aria-label="Water level percentage area trend" preserveAspectRatio="none"><polygon points={`0,100 ${chartPoints} 100,100`} fill="#0d9488" fillOpacity="0.16"/><polyline points={chartPoints} fill="none" stroke="#0d9488" strokeWidth="2.5" vectorEffect="non-scaling-stroke" /></svg> : <p>No history yet.</p>}
                </div>
                <div className="tank-chart-card tank-pie-card"><h4>Filled vs. empty</h4><div className="tank-pie" style={pieStyle}><span>{latest ? `${percent.toFixed(1)}%` : "—"}</span></div><small>Filled {latest ? percent.toFixed(1) : 0}% · Empty {latest ? (100 - percent).toFixed(1) : 100}%</small></div>
                <div className="tank-chart-card"><h4>Recent reading comparison</h4>{chartBars.length ? <div className="flex h-36 items-end gap-2 border-b border-slate-200 px-2 pt-3">{chartBars.map((reading,index)=><div key={reading._id||index} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1"><span className="text-[10px] font-semibold text-slate-600">{Number(reading.waterPercent).toFixed(0)}%</span><div title={new Date(reading.measuredAt).toLocaleString()} className="w-full max-w-8 rounded-t bg-teal-600" style={{height:Math.max(4,Number(reading.waterPercent||0)*1.05)+'px'}}/><small className="text-[9px] text-slate-400">{new Date(reading.measuredAt).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}</small></div>)}</div> : <p>No history yet.</p>}</div>
              </div>
              <div className="tank-chart-card"><h4>Recent readings</h4>
                {historyError && <p className="form-message error">{historyError}</p>}
                {readings.length ? <div className="tank-reading-list">{readings.slice(-12).reverse().map((reading) => <div key={reading._id}><span>{new Date(reading.measuredAt).toLocaleString()}</span><strong>{Number(reading.waterPercent).toFixed(1)}%</strong><small>{Number(reading.distanceCm).toFixed(1)} cm · {reading.source || "Sensor"}</small></div>)}</div> : <p>Connect the sensor to populate live analytics.</p>}
              </div>
            </div>
            <div className="detail-card">
              <h3>Description</h3><p>{tank.description || "No description provided."}</p>
              <small>Last measured: {tank.lastMeasuredAt ? new Date(tank.lastMeasuredAt).toLocaleString() : "Not recorded"}</small>
            </div>
          </>
        )}
      </section>
    </AdminLayout>
  );
}
