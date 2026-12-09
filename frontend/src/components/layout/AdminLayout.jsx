import { useEffect, useState } from "react";
import {
  Activity, Bell, Building2, ChevronDown, ChevronLeft, ChevronRight, ClipboardCheck, Cpu,
  Droplets, FlaskConical, Gauge, History, Leaf, Link2, LogOut, Menu, Radio,
  Settings, ShieldAlert, ShieldCheck, Users, Waves, X,
} from "lucide-react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../auth/AuthContext";
import { api } from "../../api";
import { getDashboardSocket } from "../../realtime/socket";
import { TinkercadDemoControl } from "../TinkercadDemoControl";

const accessRoles = ["SUPER_ADMIN", "ORGANIZATION_ADMIN", "SUB_ADMIN"];
const navigation = [
  { section: "OVERVIEW", label: "Dashboard", path: "/dashboard", icon: Gauge, children: [
    ["General", "/dashboard"], ["System Overview & Metrics", "/dashboard/analytics"],
  ] },
  { section: "OVERVIEW", label: "Assessment", path: "/field-assessment", icon: ClipboardCheck, roles: accessRoles, children: [
    ["Field Assessment", "/field-assessment"], ["Submitted Assessments", "/field-assessment/submitted"], ["Report", "/reports"],
  ] },
  { section: "ADMINISTRATION", label: "Organization", path: "/organizations", icon: Building2, roles: ["SUPER_ADMIN"], children: [
    ["View Organizations", "/organizations"], ["Add New Organization", "/organizations/new"], ["Organization Settings", "/organizations/settings"],
  ] },
  { section: "ADMINISTRATION", label: "Users", path: "/users", icon: Users, roles: accessRoles, children: [
    ["View & Manage Users", "/users"], ["Create New Admin or User", "/users/create-admin"], ["Role & Permission", "/users/roles"],
  ] },
  { section: "ADMINISTRATION", label: "Service Activation", path: "/services", icon: Link2, roles: ["SUPER_ADMIN"] },
  { section: "WATER OPERATIONS", label: "Water Source", path: "/tanks", icon: Droplets, roles: accessRoles, children: [
    ["Water Tank", "/tanks"], ["Water Quality", "/water-quality"],
  ] },
  { section: "WATER OPERATIONS", label: "Irrigation Control", path: "/irrigation", icon: Waves, roles: accessRoles, children: [
    ["Overview", "/irrigation"], ["Zones", "/irrigation/zones"], ["Zone Schedules", "/irrigation/schedules"], ["Valve Control", "/irrigation/valves"], ["Irrigation History", "/irrigation/history"],
    ["Soil Moisture", "/irrigation/soil-moisture"], ["Moisture Sensors", "/irrigation/soil-moisture/sensors"], ["Moisture History", "/irrigation/soil-moisture/history"], ["Moisture Thresholds", "/irrigation/soil-moisture/thresholds"],
  ] },
  { section: "DEVICE & ALERTS", label: "Devices", path: "/devices", icon: Cpu, roles: accessRoles, children: [
    ["Connected Hardware", "/devices"], ["Register New Device", "/devices/register"], ["Device Diagnostics", "/devices/diagnostics"],
  ] },
  { section: "DEVICE & ALERTS", label: "Smart Alerts", path: "/alerts", icon: ShieldAlert, roles: accessRoles, children: [
    ["Active Alerts", "/alerts"], ["Alert History", "/alerts/history"],
  ] },
  { section: "DEVICE & ALERTS", label: "Alert Settings", path: "/alert-settings", icon: Settings, roles: accessRoles },
  { section: "DEVICE & ALERTS", label: "Notifications", path: "/notifications", icon: Bell, roles: accessRoles, children: [
    ["System Broadcasts", "/notifications/broadcasts"], ["User Notifications", "/notifications"], ["Notification Settings", "/notifications/settings"],
  ] },
  { section: "SYSTEM", label: "Audit Logs", path: "/audit-logs", icon: Activity, roles: ["SUPER_ADMIN", "ORGANIZATION_ADMIN"] },
  { section: "SYSTEM", label: "Settings", path: "/settings", icon: Settings, roles: accessRoles },
  { section: "MY ACCOUNT", label: "My Services", path: "/services", icon: Link2, roles: ["OPERATOR"] },
];

const roleLabels = {
  SUPER_ADMIN: "Super Admin",
  ORGANIZATION_ADMIN: "Organization Admin",
  SUB_ADMIN: "Sub-Admin",
  OPERATOR: "Operator",
};

export function AdminLayout({ children, title = "Dashboard" }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [unread, setUnread] = useState(0);
  const [headerNotifications, setHeaderNotifications] = useState([]);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [notificationBusy, setNotificationBusy] = useState("");
  const [expanded, setExpanded] = useState({});
  const systemRole = user?.systemRole || user?.role;
  const dashboardPath = systemRole === "OPERATOR" || systemRole === "user" ? "/home" : "/dashboard";
  const subscriptionCurrent = user?.subscriptionStatus === "active"
    && user?.monthlyFeePaid === true
    && user?.subscriptionExpiresAt && new Date(user.subscriptionExpiresAt) > new Date();
  const allowedNavigation = navigation
    .filter((item) => {
      if (systemRole === "OPERATOR") {
        if (item.label === "Dashboard" || item.label === "My Services") return true;
        if (item.label === "Water Source") return subscriptionCurrent && ["water_tank", "water_quality", "water_source"].some((service) => (user?.allowedServices || []).includes(service));
        if (item.label === "Irrigation Control") return subscriptionCurrent && ["irrigation", "soil_moisture"].some((service) => (user?.allowedServices || []).includes(service));
        if (!item.serviceType || !subscriptionCurrent) return false;
        return (user?.allowedServices || []).includes(item.serviceType);
      }
      return !item.roles || item.roles.includes(systemRole);
    })
    .map((item) => {
      if (item.label === "Dashboard") return {
        ...item,
        path: dashboardPath,
        children: systemRole === "OPERATOR" ? [["General", dashboardPath]] : item.children.map(([label, path]) => [label, path === "/dashboard" ? dashboardPath : path]),
      };
      if (item.label === "Irrigation Control" && systemRole === "OPERATOR") {
        const allowed = user?.allowedServices || [];
        return { ...item, path: allowed.includes("irrigation") ? "/irrigation" : "/irrigation/soil-moisture", children: item.children.filter(([, path]) => !path.includes("soil-moisture") || allowed.includes("soil_moisture")) };
      }
      if (item.label === "Water Source" && systemRole === "OPERATOR") {
        return { ...item, children: item.children.filter(([, path]) => {
          if (path.startsWith("/water-quality")) return (user?.allowedServices || []).includes("water_quality");
          return true;
        }) };
      }
      return item;
    });
  const activePath = location.pathname;
  const activeGroups = new Set(allowedNavigation
    .filter((item) => item.children?.some(([, path]) => activePath === path || (path !== item.path && activePath.startsWith(path + "/"))))
    .map((item) => item.path));

  useEffect(() => {
    const updateViewport = () => setIsMobile(window.innerWidth < 800);
    updateViewport();
    window.addEventListener("resize", updateViewport);
    return () => window.removeEventListener("resize", updateViewport);
  }, []);

  async function loadHeaderNotifications() {
    try {
      const { data } = await api.get("/notifications", { params: { page: 1, limit: 8 } });
      setUnread(Number(data.unread || 0));
      setHeaderNotifications(data.items || []);
    } catch {}
  }

  async function decideHeaderRequest(notification, decision) {
    const alert = notification.alertId;
    if (!alert?._id || notificationBusy) return;
    setNotificationBusy(alert._id);
    try {
      await api.patch("/tinkercad-demo/requests/" + alert._id + "/decision", { decision, note: decision === "APPROVED" ? "Full read-only Tinkercad display approved." : "Request dismissed by administrator." });
      await loadHeaderNotifications();
    } catch (error) { window.alert(error.response?.data?.message || "Could not update this Tinkercad request."); }
    finally { setNotificationBusy(""); }
  }

  useEffect(() => {
    loadHeaderNotifications();
    const socket = getDashboardSocket();
    const onNotification = () => loadHeaderNotifications();
    socket.on("notification:new", onNotification);
    socket.on("connect", onNotification);
    const timer = window.setInterval(loadHeaderNotifications, 10000);
    return () => { window.clearInterval(timer); socket.off("notification:new", onNotification); socket.off("connect", onNotification); };
  }, []);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!mobileOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileOpen]);

  const organizationName = user?.organizationId ? "Your organization" : "Platform overview";
  async function signOut() {
    await logout();
    navigate("/login", { replace: true });
  }

  return (
    <div className={`admin-shell min-h-screen bg-[#f2f9f7]${collapsed ? " sidebar-collapsed" : ""}`}>
      <aside aria-label="Main sidebar" aria-hidden={isMobile && !mobileOpen} className={`admin-sidebar fixed inset-y-0 left-0 z-30 flex w-[246px] flex-col bg-[#0d3b36] text-[#d3ebe5] transition-transform duration-200${mobileOpen ? " mobile-open" : ""}`}>
        <div className="sidebar-brand flex h-[76px] items-center gap-2.5 px-[22px] text-[1.28rem] font-extrabold tracking-[-.05em]">
          <span className="sidebar-logo grid h-[33px] w-[33px] place-items-center rounded-[10px] bg-[#7ce0be] text-[1.18rem] text-[#063d37]">H</span>
          {!collapsed && <span>Hydro<span className="text-[#6de2c0]">OS</span></span>}
          <button className="mobile-close ml-auto grid h-10 w-10 shrink-0 place-items-center rounded-lg border-0 bg-transparent text-[#c3e6dc]" onClick={() => setMobileOpen(false)} aria-label="Close menu"><X size={20}/></button>
        </div>
        <div className="sidebar-section-label px-[23px] pb-2.5 pt-[19px] text-[.64rem] tracking-[.14em] text-[#74ada0]">{!collapsed && "WORKSPACE"}</div>
        <nav className="admin-nav grid flex-1 content-start gap-1 overflow-y-auto px-[11px] pb-3" aria-label="Admin navigation">
          {(() => {
            let previousSection = "";
            return allowedNavigation.map((item) => {
              const sectionHeading = item.section !== previousSection;
              previousSection = item.section;
              const Icon = item.icon;
              const activeChild = item.children?.some(([, path]) => activePath === path || (path !== item.path && activePath.startsWith(path + "/")));
              const isExpanded = Boolean(expanded[item.path] || activeGroups.has(item.path));
              return (
                <div key={item.path}>
                  {sectionHeading && !collapsed && <p className="px-3 pb-1 pt-4 text-[.59rem] font-bold tracking-[.16em] text-[#6fa397]">{item.section}</p>}
                  <div className={`flex items-center rounded-xl transition-colors ${activeChild || activePath === item.path ? "bg-white/10" : "hover:bg-white/[.06]"}`}>
                    <NavLink to={item.path} end={item.path === dashboardPath}
                      onClick={() => { setMobileOpen(false); if (item.children) setExpanded((current) => ({ ...current, [item.path]: true })); }}
                      className={({ isActive }) => `flex min-w-0 flex-1 items-center gap-3 rounded-xl px-3 py-[10px] text-[.76rem] font-semibold transition-colors ${isActive || activeChild ? "text-[#9af0cf]" : "text-[#b2d1c8]"}`}
                      title={collapsed ? item.label : undefined}>
                      <Icon size={17} strokeWidth={1.9} className="shrink-0"/>
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </NavLink>
                    {item.children && !collapsed && <button type="button" aria-label={`Toggle ${item.label} submenu`} aria-expanded={isExpanded}
                      onClick={() => setExpanded((current) => ({ ...current, [item.path]: !current[item.path] }))}
                      className="mr-2 grid h-7 w-7 shrink-0 place-items-center rounded-lg text-[#9bc7bb] hover:bg-white/10 hover:text-white">
                      {isExpanded ? <ChevronDown size={15}/> : <ChevronRight size={15}/>}
                    </button>}
                  </div>
                  {item.children && !collapsed && <div aria-hidden={!isExpanded} inert={!isExpanded} className={"sidebar-submenu ml-[22px] grid gap-1 border-l border-[#47766c] pl-3 " + (isExpanded ? "sidebar-submenu-open" : "")}>
                    {item.children.map(([childLabel, childPath]) => <NavLink key={childLabel} to={childPath}
                      onClick={() => setMobileOpen(false)}
                      className={({isActive}) => `min-h-11 rounded-lg px-3 py-3 text-[.72rem] font-medium leading-snug transition-colors ${isActive ? "bg-[#114b44] text-[#a2e8cc]" : "text-[#91b9ae] hover:bg-white/5 hover:text-white"}`}>{childLabel}</NavLink>)}
                  </div>}
                </div>
              );
            });
          })()}
        </nav>
        <div className="sidebar-footer mt-auto px-[13px] pb-[22px] pt-4">
          {!collapsed && <div className="sidebar-help mb-[17px] ml-[7px] mr-[7px] flex gap-[9px] text-[.7rem] leading-[1.4] text-[#7eb8ab]">
            <ShieldCheck size={17}/><span>Secure workspace<br/><small className="text-[#5e9489]">Protected by HydroOS</small></span>
          </div>}
          <button className="sidebar-logout flex w-full items-center justify-center gap-[9px] rounded-lg border border-[rgba(164,226,204,.16)] bg-transparent p-2.5 text-[.75rem] text-[#a9cec3]" onClick={signOut}>
            <LogOut size={17}/>{!collapsed && "Sign out"}
          </button>
        </div>
      </aside>
      {mobileOpen && <button className="mobile-overlay" onClick={() => setMobileOpen(false)} aria-label="Close navigation"/>}
      <div className="admin-content ml-[246px] w-[calc(100%-246px)] transition-[margin,width] duration-200">
        <header className="admin-topbar flex h-[76px] items-center border-b border-[#e4ece9] bg-white px-[clamp(20px,3vw,42px)]">
          <button className="sidebar-toggle grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-[#dfeae6] bg-white text-[#587a77]"
            onClick={() => isMobile ? setMobileOpen(true) : setCollapsed((value) => !value)} aria-label={isMobile ? "Open navigation menu" : "Toggle sidebar"} aria-expanded={isMobile ? mobileOpen : undefined}>
            {isMobile ? <Menu size={21}/> : collapsed ? <ChevronRight size={21}/> : <ChevronLeft size={21}/>}
          </button>
          <div className="topbar-title ml-[18px] flex flex-col gap-[3px] text-[1.08rem] font-extrabold">
            <span>{title}</span><small className="text-[.67rem] font-medium text-[#86a19d]">{organizationName}</small>
          </div>
          <div className="topbar-actions ml-auto flex items-center gap-[22px]">
            {accessRoles.includes(systemRole) && <div className="relative">
              <button type="button" className="topbar-icon relative grid h-10 w-10 place-items-center text-[#65807d]" onClick={() => { setNotificationOpen(value => !value); if (!notificationOpen) loadHeaderNotifications(); }} aria-label="Admin notifications" aria-expanded={notificationOpen}>
                <Bell size={19}/>{unread > 0 && <i>{unread > 99 ? "99+" : unread}</i>}
              </button>
              {notificationOpen && <div className="absolute right-0 top-12 z-50 w-[min(92vw,420px)] overflow-hidden rounded-xl border border-[#dce9e5] bg-white text-left shadow-xl">
                <div className="flex items-center justify-between border-b border-[#edf3f1] px-4 py-3"><strong className="text-sm text-[#214f4b]">Notifications ({unread} unread)</strong><NavLink to="/notifications" onClick={() => setNotificationOpen(false)} className="text-xs font-bold text-teal-700">View all</NavLink></div>
                <div className="max-h-[min(65vh,520px)] overflow-y-auto">
                  {headerNotifications.length ? headerNotifications.map(item => {
                    const isRequest = item.alertId?.conditionKey?.startsWith("TINKERCAD_DISPLAY_REQUEST:");
                    const actionable = isRequest && ["ACTIVE", "ACKNOWLEDGED", "SNOOZED"].includes(item.alertId.status);
                    return <article key={item._id} className="border-b border-[#edf3f1] px-4 py-3">
                      <div className="flex items-start justify-between gap-2"><strong className="text-xs text-[#214f4b]">{item.title}</strong><span className="shrink-0 text-[10px] text-[#91a6a1]">{new Date(item.createdAt).toLocaleString()}</span></div>
                      <p className="mt-1 text-xs leading-5 text-[#617b75]">{item.message}</p>
                      {actionable && <div className="mt-2 flex gap-2">
                        <button type="button" disabled={notificationBusy === item.alertId._id} onClick={() => decideHeaderRequest(item, "APPROVED")} className="rounded-md bg-teal-700 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50">{notificationBusy === item.alertId._id ? "Saving…" : "Display for Training"}</button>
                        <button type="button" disabled={notificationBusy === item.alertId._id} onClick={() => decideHeaderRequest(item, "DISMISSED")} className="rounded-md border border-slate-300 px-3 py-1.5 text-[11px] font-bold text-slate-700 disabled:opacity-50">Dismiss</button>
                      </div>}
                    </article>;
                  }) : <p className="px-4 py-8 text-center text-xs text-slate-500">No notifications yet.</p>}
                </div>
              </div>}
            </div>}
            {systemRole === "SUPER_ADMIN" && <NavLink className="topbar-icon relative grid place-items-center text-[#65807d]" to="/change-password" aria-label="Change password"><Settings size={18}/></NavLink>}
            <div className="profile-menu flex items-center gap-[9px]">
              <span className="profile-avatar grid h-[34px] w-[34px] place-items-center rounded-full bg-[#b6ecda] font-extrabold text-[#08604f]">{(user?.firstname || user?.email || "H").charAt(0).toUpperCase()}</span>
              <div className="profile-copy flex min-w-[95px] flex-col gap-[3px]">
                <strong className="text-[.74rem]">{user?.firstname || user?.email?.split("@")[0]}</strong>
                <small className="text-[.63rem] text-[#8ca4a0]">{roleLabels[systemRole] || user?.role}</small>
              </div>
              <button className="profile-button grid place-items-center border-0 bg-transparent text-[#819692]" onClick={signOut} aria-label="Sign out"><LogOut size={16}/></button>
            </div>
          </div>
        </header>
        <main className="admin-main min-h-[calc(100vh-76px)] min-w-0 px-[clamp(14px,4vw,54px)] py-[clamp(20px,4vw,45px)]">
          <div className={["/home", "/dashboard", "/irrigation", "/irrigation/soil-moisture", "/irrigation/valves", "/tanks", "/water-quality"].some((path) => activePath === path || activePath.startsWith(path + "/")) ? "" : "hidden"}>
            <TinkercadDemoControl section={activePath.startsWith("/irrigation") ? "Irrigation Control" : activePath.startsWith("/water-quality") ? "Water Quality" : activePath.startsWith("/home") || activePath.startsWith("/dashboard") ? "Dashboard" : "Water Tank"} />
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
