import { io } from "socket.io-client";
import { api } from "../api";

// One authenticated Socket.IO connection shared by the dashboard and modules.
// Keep it alive across route/component changes; only AuthContext closes it on logout.
let dashboardSocket;

export function getDashboardSocket() {
  if (!dashboardSocket) {
    const socketOrigin = new URL(api.defaults.baseURL, window.location.origin).origin;
    dashboardSocket = io(socketOrigin, {
      withCredentials: true,
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
      timeout: 20000,
    });
  } else if (!dashboardSocket.connected && !dashboardSocket.active) {
    dashboardSocket.connect();
  }

  return dashboardSocket;
}

export function disconnectDashboardSocket() {
  if (!dashboardSocket) return;
  dashboardSocket.removeAllListeners();
  dashboardSocket.disconnect();
  dashboardSocket = undefined;
}
