# HydroOS Tinkercad-to-Backend Live Demo

## 1. Configure Render
Add this environment variable to the HydroOS backend service:
- TINKERCAD_BRIDGE_TOKEN = a long random secret (at least 32 random characters)

Redeploy the backend after adding it. Keep the token private and paste it only into your local Tampermonkey script. Do not publish it in GitHub, a public Tinkercad circuit, screenshots, or shared browser profiles.

## 2. Build the Tinkercad circuit
Use an Arduino Uno and HC-SR04:
- VCC -> 5V
- GND -> GND
- TRIG -> D7
- ECHO -> D6

Paste examples/tinkercad/hydroos-ultrasonic.ino into the Arduino editor. Start the simulation and open Serial Monitor at 9600 baud. It prints a numeric distance in centimeters every 2 seconds.

## 3. Install the browser bridge
Install Tampermonkey. Create a userscript and paste scripts/tinkercad/hydroos-tinkercad-bridge.user.js. Replace PASTE_YOUR_TINKERCAD_BRIDGE_TOKEN_HERE with the Render secret. Save and reload the Tinkercad tab.

The script attempts to find the Serial Monitor DOM and polls it every 2 seconds. Tinkercad may change its internal DOM, so automatic detection is best-effort. If no readings are found, inspect the Serial Monitor element in browser DevTools and set CONFIG.selector to its actual CSS selector. The userscript must run on the same Tinkercad tab where the Serial Monitor is visible.

## 4. Dashboard
Open the HydroOS dashboard. Save your public circuit URL in the Tinkercad Live Demo panel. Some Tinkercad pages block iframe embedding; use Open Tinkercad and keep the dashboard open in a second tab/window if the preview is blocked. Use Manual / Simulated Sync as the presentation fallback.

## 5. API
POST https://hydroos-project-wvgd.onrender.com/api/tank-readings
Headers:
- Content-Type: application/json
- X-HydroOS-Bridge-Token: your configured token

Body:
{"distance_cm":35.5,"tank_height_cm":120,"source":"Tinkercad Serial Monitor"}

The API calculates waterLevelCm = tankHeightCm - distanceCm and waterPercent = waterLevelCm / tankHeightCm * 100, stores the latest reading in the existing in-memory water-level state, and broadcasts water-level:update through Socket.IO. It does not write to a registered Tank document or permanent telemetry history because a specific tank has not been selected for this demo.

## 6. Verify
After deployment, use the dashboard Manual / Simulated Sync control. Then run the Tinkercad simulation and check the browser console for "[HydroOS Bridge] Sent distance". Confirm Current water level, percentage, Distance to water, and Last updated update without refreshing the dashboard.
