// ==UserScript==
// @name         HydroOS Tinkercad Serial Bridge
// @namespace    https://hydroos.app/
// @version      2.0.0
// @description  Forwards HC-SR04 distance readings from Tinkercad Serial Monitor to HydroOS.
// @match        https://www.tinkercad.com/*
// @grant        none
// @run-at       document-idle
// @connect      hydroos-project-wvgd.onrender.com
// ==/UserScript==

(() => {
  "use strict";

  const CONFIG = {
    endpoint: "https://hydroos-project-wvgd.onrender.com/api/tank-readings",
    tankId: "PASTE_TANK_ID_FROM_HYDROOS_HERE",
    bridgeToken: "PASTE_YOUR_TINKERCAD_BRIDGE_TOKEN_HERE",
    tankHeightCm: 120, // Must match the sensor-to-tank-bottom distance saved in HydroOS.
    pollIntervalMs: 2000,
    // Inspect Serial Monitor in DevTools and set a selector if auto-detection fails.
    selector: null,
  };

  let lastSentDistance = null;
  let busy = false;

  function findMonitor() {
    if (CONFIG.selector) return document.querySelector(CONFIG.selector);
    const selectors = [
      '[data-test-id*="serial"]',
      '[aria-label*="Serial Monitor" i]',
      '[class*="serial-monitor" i]',
      '[id*="serial-monitor" i]',
      '[role="log"]',
      "pre",
    ];
    for (const selector of selectors) {
      const elements = [...document.querySelectorAll(selector)];
      const found = elements.find((element) => {
        const text = element.innerText || element.textContent || "";
        return /distance\s*[:=]?\s*\d+(?:\.\d+)?\s*cm/i.test(text);
      });
      if (found) return found;
    }
    return null;
  }

  function parseLatestDistance(text) {
    const lines = String(text || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    for (let index = lines.length - 1; index >= 0; index -= 1) {
      const match = lines[index].match(/^distance\s*[:=]?\s*(\d+(?:\.\d+)?)\s*cm$/i)
        || lines[index].match(/^(\d+(?:\.\d+)?)\s*(?:cm)?$/i);
      if (match) {
        const value = Number(match[1]);
        if (Number.isFinite(value) && value >= 0 && value <= CONFIG.tankHeightCm) return value;
      }
    }
    return null;
  }

  async function sendReading(distanceCm) {
    if (busy || !/^[a-f0-9]{24}$/i.test(CONFIG.tankId) || distanceCm === lastSentDistance) return;
    busy = true;
    try {
      const response = await fetch(CONFIG.endpoint, {
        method: "POST",
        mode: "cors",
        headers: {
          "Content-Type": "application/json",
          "X-HydroOS-Bridge-Token": CONFIG.bridgeToken,
        },
        body: JSON.stringify({
          tank_id: CONFIG.tankId,
          distance_cm: distanceCm,
          tank_height_cm: CONFIG.tankHeightCm,
          source: "Tinkercad Serial Monitor",
        }),
      });
      if (!response.ok) throw new Error("HydroOS API returned HTTP " + response.status);
      lastSentDistance = distanceCm;
      console.info("[HydroOS Bridge] Sent distance:", distanceCm, "cm");
    } catch (error) {
      console.error("[HydroOS Bridge] Send failed:", error.message);
    } finally {
      busy = false;
    }
  }

  function readSerialMonitor() {
    const monitor = findMonitor();
    if (!monitor) {
      console.debug("[HydroOS Bridge] Serial Monitor not found; inspect its DOM and set CONFIG.selector.");
      return;
    }
    const distanceCm = parseLatestDistance(monitor.innerText || monitor.textContent);
    if (distanceCm !== null) void sendReading(distanceCm);
  }

  readSerialMonitor();
  window.setInterval(readSerialMonitor, CONFIG.pollIntervalMs);
  console.info("[HydroOS Bridge] Running; polling Serial Monitor every 2 seconds.");
})();
