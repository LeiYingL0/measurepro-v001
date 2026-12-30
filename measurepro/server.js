/**
 * MeasurePro – simple Express server
 * Serves the mobile-first Room Editor prototype
 */

const express = require("express");
const path = require("path");
const os = require("os");

const app = express();
const PORT = process.env.PORT || 3000;

// Serve static frontend files
app.use(express.static(path.join(__dirname, "public")));

// Simple health check / API placeholder for future expansion
app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    version: "0.1.0",
    time: new Date().toISOString()
  });
});

// Fallback – always return the app (useful for client-side routing later)
app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, "0.0.0.0", () => {
  const nets = os.networkInterfaces();
  let localIp = "localhost";

  // Try to find a useful LAN IP so you can open it on iPhone/iPad
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === "IPv4" && !net.internal) {
        localIp = net.address;
        break;
      }
    }
  }

  console.log("\n  MeasurePro is running\n");
  console.log(`  Local:   http://localhost:${PORT}`);
  console.log(`  Network: http://${localIp}:${PORT}`);
  console.log("\n  Open the Network URL on your iPhone or iPad (same Wi-Fi)\n");
});
