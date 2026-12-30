/**
 * MeasurePro – Room Editor Prototype
 * Mobile-first (iPhone + iPad)
 */

// ========== Data Model ==========
const STORAGE_KEY = "measurepro-room-v1";

const state = {
  room: {
    name: "New Room",
    walls: [],       // { id, x1, y1, x2, y2, length }
    windows: [],     // full window objects
    obstacles: []    // { id, type, x, y, w, h }
  },
  view: {
    scale: 1.5,      // pixels per inch
    offsetX: 40,
    offsetY: 40,
    isPanning: false,
    lastPan: { x: 0, y: 0 }
  },
  tool: "select",    // select | wall | window | obstacle
  selectedId: null,
  selectedType: null, // wall | window | obstacle
  drawingWall: null, // temporary while drawing
  nextId: 1,
  unit: "in"
};

// ========== localStorage Save / Load ==========
function saveRoom() {
  try {
    const data = {
      room: state.room,
      nextId: state.nextId,
      unit: state.unit,
      savedAt: new Date().toISOString()
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (err) {
    console.warn("Could not save room:", err);
  }
}

function loadRoom() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;

    const data = JSON.parse(raw);
    if (!data || !data.room) return false;

    state.room = data.room;
    state.nextId = data.nextId || 1;
    state.unit = data.unit || "in";

    // Update title in UI
    const titleEl = document.getElementById("room-title");
    if (titleEl) titleEl.textContent = state.room.name || "New Room";

    return true;
  } catch (err) {
    console.warn("Could not load room:", err);
    return false;
  }
}

function clearSavedRoom() {
  localStorage.removeItem(STORAGE_KEY);
  state.room = { name: "New Room", walls: [], windows: [], obstacles: [] };
  state.nextId = 1;
  state.selectedId = null;
  state.selectedType = null;
  state.drawingWall = null;
  document.getElementById("room-title").textContent = "New Room";
  document.getElementById("fab-measure").classList.add("hidden");
  draw();
  showToast("Room cleared");
}

// Debounced auto-save (avoids writing on every pointer move)
let saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveRoom, 400);
}

// ========== Canvas Setup ==========
const canvas = document.getElementById("room-canvas");
const ctx = canvas.getContext("2d");
const container = document.getElementById("canvas-container");

function resizeCanvas() {
  const rect = container.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  canvas.style.width = rect.width + "px";
  canvas.style.height = rect.height + "px";
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  draw();
}
window.addEventListener("resize", resizeCanvas);
resizeCanvas();

// ========== Helpers ==========
function uid() {
  return "id-" + (state.nextId++);
}

function inchesToPixels(inches) {
  return inches * state.view.scale;
}

function pixelsToInches(px) {
  return px / state.view.scale;
}

function screenToWorld(sx, sy) {
  return {
    x: (sx - state.view.offsetX) / state.view.scale,
    y: (sy - state.view.offsetY) / state.view.scale
  };
}

function worldToScreen(wx, wy) {
  return {
    x: wx * state.view.scale + state.view.offsetX,
    y: wy * state.view.scale + state.view.offsetY
  };
}

function dist(x1, y1, x2, y2) {
  return Math.hypot(x2 - x1, y2 - y1);
}

function showToast(msg, ms = 2200) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.remove("hidden");
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.add("hidden"), ms);
}

// ========== Drawing ==========
function draw() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  ctx.clearRect(0, 0, w, h);

  // Grid
  drawGrid(w, h);

  // Walls
  state.room.walls.forEach(wall => drawWall(wall));

  // Temporary wall being drawn
  if (state.drawingWall) {
    drawWall(state.drawingWall, true);
  }

  // Obstacles
  state.room.obstacles.forEach(obs => drawObstacle(obs));

  // Windows
  state.room.windows.forEach(win => drawWindow(win));

  // Selection highlight
  if (state.selectedId) {
    highlightSelected();
  }
}

function drawGrid(w, h) {
  const step = inchesToPixels(12); // 1 foot grid
  ctx.strokeStyle = "rgba(148, 163, 184, 0.12)";
  ctx.lineWidth = 1;

  const startX = state.view.offsetX % step;
  const startY = state.view.offsetY % step;

  ctx.beginPath();
  for (let x = startX; x < w; x += step) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
  }
  for (let y = startY; y < h; y += step) {
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
  }
  ctx.stroke();
}

function drawWall(wall, isTemp = false) {
  const p1 = worldToScreen(wall.x1, wall.y1);
  const p2 = worldToScreen(wall.x2, wall.y2);

  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.strokeStyle = isTemp ? "#94a3b8" : "#e2e8f0";
  ctx.lineWidth = isTemp ? 2 : 4;
  ctx.lineCap = "round";
  ctx.stroke();

  // Endpoints
  ctx.fillStyle = isTemp ? "#94a3b8" : "#38bdf8";
  [p1, p2].forEach(p => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
    ctx.fill();
  });

  // Length label
  if (!isTemp) {
    const mx = (p1.x + p2.x) / 2;
    const my = (p1.y + p2.y) / 2;
    const len = dist(wall.x1, wall.y1, wall.x2, wall.y2);
    ctx.fillStyle = "#94a3b8";
    ctx.font = "12px -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(len.toFixed(1) + '"', mx, my - 10);
  }
}

function drawWindow(win) {
  // Find parent wall
  const wall = state.room.walls.find(w => w.id === win.wallId);
  if (!wall) return;

  // Position along wall
  const wallLen = dist(wall.x1, wall.y1, wall.x2, wall.y2);
  const t = Math.min(1, Math.max(0, win.positionOnWall / wallLen));
  const cx = wall.x1 + (wall.x2 - wall.x1) * t;
  const cy = wall.y1 + (wall.y2 - wall.y1) * t;

  // Direction perpendicular to wall (inward)
  const dx = wall.x2 - wall.x1;
  const dy = wall.y2 - wall.y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len; // normal
  const ny = dx / len;

  const halfW = (win.width?.calculated?.recommended || 30) / 2;
  const depth = win.depth || 4;

  // Four corners of window rectangle
  const corners = [
    { x: cx - nx * 0 - (dx / len) * halfW, y: cy - ny * 0 - (dy / len) * halfW },
    { x: cx - nx * 0 + (dx / len) * halfW, y: cy - ny * 0 + (dy / len) * halfW },
    { x: cx + nx * depth + (dx / len) * halfW, y: cy + ny * depth + (dy / len) * halfW },
    { x: cx + nx * depth - (dx / len) * halfW, y: cy + ny * depth - (dy / len) * halfW }
  ];

  const screenCorners = corners.map(c => worldToScreen(c.x, c.y));

  // Incomplete?
  const widthReadings = win.width?.readings?.filter(r => r.value > 0).length || 0;
  const heightReadings = win.height?.readings?.filter(r => r.value > 0).length || 0;
  const incomplete = widthReadings < 3 || heightReadings < 3;

  ctx.beginPath();
  ctx.moveTo(screenCorners[0].x, screenCorners[0].y);
  screenCorners.forEach(p => ctx.lineTo(p.x, p.y));
  ctx.closePath();

  ctx.fillStyle = incomplete ? "rgba(245, 158, 11, 0.25)" : "rgba(37, 99, 235, 0.25)";
  ctx.fill();
  ctx.strokeStyle = incomplete ? "#f59e0b" : "#3b82f6";
  ctx.lineWidth = 2;
  ctx.setLineDash(incomplete ? [6, 4] : []);
  ctx.stroke();
  ctx.setLineDash([]);

  // Label
  const center = worldToScreen(cx + nx * (depth / 2), cy + ny * (depth / 2));
  ctx.fillStyle = "#f8fafc";
  ctx.font = "bold 13px -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(win.label || "W", center.x, center.y);

  // Status badge
  if (incomplete) {
    ctx.font = "10px -apple-system, sans-serif";
    ctx.fillStyle = "#f59e0b";
    ctx.fillText(`${Math.min(widthReadings, heightReadings)}/3`, center.x, center.y + 14);
  }
}

function drawObstacle(obs) {
  const p = worldToScreen(obs.x, obs.y);
  const size = inchesToPixels(obs.w || 24);

  ctx.save();
  ctx.translate(p.x, p.y);

  if (obs.type === "pillar") {
    ctx.beginPath();
    ctx.arc(0, 0, size / 2, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(148, 163, 184, 0.4)";
    ctx.fill();
    ctx.strokeStyle = "#94a3b8";
    ctx.lineWidth = 2;
    ctx.stroke();
  } else {
    ctx.fillStyle = "rgba(148, 163, 184, 0.35)";
    ctx.strokeStyle = "#94a3b8";
    ctx.lineWidth = 2;
    ctx.fillRect(-size / 2, -size / 2, size, size * 0.7);
    ctx.strokeRect(-size / 2, -size / 2, size, size * 0.7);
  }

  // Label
  ctx.fillStyle = "#e2e8f0";
  ctx.font = "11px -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(obs.type.replace("_", " "), 0, size / 2 + 14);
  ctx.restore();
}

function highlightSelected() {
  // Simple glow – already handled by selection logic in draw calls if needed
}

// ========== Tools & Interaction ==========
document.querySelectorAll(".tool-btn[data-tool]").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tool-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    state.tool = btn.dataset.tool;
    state.drawingWall = null;

    if (state.tool === "obstacle") {
      openObstacleSheet();
    }
    draw();
  });
});

// Pointer events (touch + mouse)
let pointers = new Map();
let lastPinchDist = null;

canvas.addEventListener("pointerdown", onPointerDown);
canvas.addEventListener("pointermove", onPointerMove);
canvas.addEventListener("pointerup", onPointerUp);
canvas.addEventListener("pointercancel", onPointerUp);

function onPointerDown(e) {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (pointers.size === 2) {
    // Start pinch
    const pts = Array.from(pointers.values());
    lastPinchDist = dist(pts[0].x, pts[0].y, pts[1].x, pts[1].y);
    return;
  }

  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  const world = screenToWorld(sx, sy);

  if (state.tool === "wall") {
    if (!state.drawingWall) {
      state.drawingWall = { id: uid(), x1: world.x, y1: world.y, x2: world.x, y2: world.y };
    } else {
      // Finish current segment and start next
      state.drawingWall.x2 = world.x;
      state.drawingWall.y2 = world.y;
      state.room.walls.push({ ...state.drawingWall });
      state.drawingWall = { id: uid(), x1: world.x, y1: world.y, x2: world.x, y2: world.y };
      scheduleSave();
      showToast("Wall added – tap next corner or change tool");
    }
  } else if (state.tool === "window") {
    // Find nearest wall
    const wall = findNearestWall(world.x, world.y, 30);
    if (wall) {
      const wallLen = dist(wall.x1, wall.y1, wall.x2, wall.y2);
      const pos = projectPointOnWall(world.x, world.y, wall);
      const newWin = createWindow(wall.id, pos);
      state.room.windows.push(newWin);
      state.selectedId = newWin.id;
      state.selectedType = "window";
      updateFab();
      scheduleSave();
      showToast("Window added – tap Measure to enter sizes");
      // Switch back to select
      setTool("select");
    } else {
      showToast("Tap near a wall to place window");
    }
  } else if (state.tool === "select") {
    // Hit test
    const hit = hitTest(world.x, world.y);
    if (hit) {
      state.selectedId = hit.id;
      state.selectedType = hit.type;
      if (hit.type === "window") {
        updateFab();
      } else {
        document.getElementById("fab-measure").classList.add("hidden");
      }
    } else {
      state.selectedId = null;
      state.selectedType = null;
      document.getElementById("fab-measure").classList.add("hidden");
      // Start pan
      state.view.isPanning = true;
      state.view.lastPan = { x: e.clientX, y: e.clientY };
    }
  }
  draw();
}

function onPointerMove(e) {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (pointers.size === 2) {
    // Pinch zoom
    const pts = Array.from(pointers.values());
    const d = dist(pts[0].x, pts[0].y, pts[1].x, pts[1].y);
    if (lastPinchDist) {
      const factor = d / lastPinchDist;
      state.view.scale = Math.min(8, Math.max(0.4, state.view.scale * factor));
    }
    lastPinchDist = d;
    draw();
    return;
  }

  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  const world = screenToWorld(sx, sy);

  if (state.tool === "wall" && state.drawingWall) {
    state.drawingWall.x2 = world.x;
    state.drawingWall.y2 = world.y;
    draw();
  } else if (state.view.isPanning) {
    const dx = e.clientX - state.view.lastPan.x;
    const dy = e.clientY - state.view.lastPan.y;
    state.view.offsetX += dx;
    state.view.offsetY += dy;
    state.view.lastPan = { x: e.clientX, y: e.clientY };
    draw();
  } else if (state.tool === "select" && state.selectedType === "window" && state.selectedId) {
    // Drag window along wall
    const win = state.room.windows.find(w => w.id === state.selectedId);
    if (win) {
      const wall = state.room.walls.find(w => w.id === win.wallId);
      if (wall) {
        const pos = projectPointOnWall(world.x, world.y, wall);
        win.positionOnWall = pos;
        draw();
      }
    }
  } else if (state.tool === "select" && state.selectedType === "obstacle" && state.selectedId) {
    const obs = state.room.obstacles.find(o => o.id === state.selectedId);
    if (obs) {
      obs.x = world.x;
      obs.y = world.y;
      draw();
    }
  }
}

function onPointerUp(e) {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) lastPinchDist = null;
  state.view.isPanning = false;
  // Persist position changes after drag
  if (state.selectedType === "window" || state.selectedType === "obstacle") {
    scheduleSave();
  }
}

// Double-tap to finish wall loop
let lastTap = 0;
canvas.addEventListener("pointerup", e => {
  const now = Date.now();
  if (now - lastTap < 300 && state.tool === "wall" && state.drawingWall) {
    // Finish
    state.drawingWall = null;
    scheduleSave();
    showToast("Wall drawing finished");
    setTool("select");
  }
  lastTap = now;
});

// ========== Geometry helpers ==========
function findNearestWall(x, y, maxDistInches) {
  let best = null;
  let bestDist = maxDistInches;
  state.room.walls.forEach(wall => {
    const d = distToSegment(x, y, wall.x1, wall.y1, wall.x2, wall.y2);
    if (d < bestDist) {
      bestDist = d;
      best = wall;
    }
  });
  return best;
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const l2 = (x2 - x1) ** 2 + (y2 - y1) ** 2;
  if (l2 === 0) return dist(px, py, x1, y1);
  let t = ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / l2;
  t = Math.max(0, Math.min(1, t));
  return dist(px, py, x1 + t * (x2 - x1), y1 + t * (y2 - y1));
}

function projectPointOnWall(px, py, wall) {
  const dx = wall.x2 - wall.x1;
  const dy = wall.y2 - wall.y1;
  const l2 = dx * dx + dy * dy || 1;
  let t = ((px - wall.x1) * dx + (py - wall.y1) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  return t * Math.hypot(dx, dy); // distance from start
}

function hitTest(x, y) {
  // Windows first
  for (const win of state.room.windows) {
    const wall = state.room.walls.find(w => w.id === win.wallId);
    if (!wall) continue;
    const wallLen = dist(wall.x1, wall.y1, wall.x2, wall.y2);
    const t = win.positionOnWall / wallLen;
    const cx = wall.x1 + (wall.x2 - wall.x1) * t;
    const cy = wall.y1 + (wall.y2 - wall.y1) * t;
    if (dist(x, y, cx, cy) < 20) {
      return { id: win.id, type: "window" };
    }
  }
  // Obstacles
  for (const obs of state.room.obstacles) {
    if (dist(x, y, obs.x, obs.y) < 20) {
      return { id: obs.id, type: "obstacle" };
    }
  }
  return null;
}

function createWindow(wallId, positionOnWall) {
  const label = "W" + (state.room.windows.length + 1);
  return {
    id: uid(),
    wallId,
    label,
    positionOnWall,
    width: {
      readings: [
        { value: 0, position: "top", sequence: 1 },
        { value: 0, position: "middle", sequence: 2 },
        { value: 0, position: "bottom", sequence: 3 }
      ],
      calculated: { min: 0, max: 0, average: 0, recommended: 30 }
    },
    height: {
      readings: [
        { value: 0, position: "left", sequence: 1 },
        { value: 0, position: "center", sequence: 2 },
        { value: 0, position: "right", sequence: 3 }
      ],
      calculated: { min: 0, max: 0, average: 0, recommended: 60 }
    },
    depth: 4,
    sillHeight: 0,
    mountType: "inside"
  };
}

function setTool(tool) {
  state.tool = tool;
  document.querySelectorAll(".tool-btn").forEach(b => {
    b.classList.toggle("active", b.dataset.tool === tool);
  });
}

// ========== Zoom buttons ==========
document.getElementById("btn-zoom-in").addEventListener("click", () => {
  state.view.scale = Math.min(8, state.view.scale * 1.25);
  draw();
});
document.getElementById("btn-zoom-out").addEventListener("click", () => {
  state.view.scale = Math.max(0.4, state.view.scale / 1.25);
  draw();
});
document.getElementById("btn-fit").addEventListener("click", () => {
  // Simple fit
  state.view.scale = 1.5;
  state.view.offsetX = 40;
  state.view.offsetY = 40;
  draw();
});

// ========== Measurement Sheet ==========
const sheetMeasure = document.getElementById("sheet-measure");
const fab = document.getElementById("fab-measure");

function updateFab() {
  const win = state.room.windows.find(w => w.id === state.selectedId);
  if (!win) {
    fab.classList.add("hidden");
    return;
  }
  const wCount = win.width.readings.filter(r => r.value > 0).length;
  const hCount = win.height.readings.filter(r => r.value > 0).length;
  const status = Math.min(wCount, hCount);
  document.getElementById("measure-status").textContent = status + "/3";
  fab.classList.remove("hidden");
}

fab.addEventListener("click", () => openMeasureSheet());

function openMeasureSheet() {
  const win = state.room.windows.find(w => w.id === state.selectedId);
  if (!win) return;

  document.getElementById("sheet-window-label").textContent = win.label + " Measurements";

  // Populate width
  win.width.readings.forEach((r, i) => {
    const input = document.querySelector(`#width-readings input[data-seq="${i + 1}"]`);
    if (input) input.value = r.value || "";
  });
  // Height
  win.height.readings.forEach((r, i) => {
    const input = document.querySelector(`#height-readings input[data-seq="${i + 1}"]`);
    if (input) input.value = r.value || "";
  });

  document.getElementById("depth-input").value = win.depth || "";
  document.getElementById("sill-input").value = win.sillHeight || "";
  document.getElementById("mount-select").value = win.mountType || "inside";

  recalcGroup("width");
  recalcGroup("height");
  sheetMeasure.classList.add("open");
}

document.getElementById("btn-close-sheet").addEventListener("click", () => {
  sheetMeasure.classList.remove("open");
});

document.getElementById("btn-save-measure").addEventListener("click", () => {
  const win = state.room.windows.find(w => w.id === state.selectedId);
  if (!win) return;

  // Read width inputs
  document.querySelectorAll("#width-readings input").forEach(input => {
    const seq = parseInt(input.dataset.seq, 10);
    const val = parseFloat(input.value) || 0;
    const reading = win.width.readings.find(r => r.sequence === seq);
    if (reading) reading.value = val;
  });
  // Height
  document.querySelectorAll("#height-readings input").forEach(input => {
    const seq = parseInt(input.dataset.seq, 10);
    const val = parseFloat(input.value) || 0;
    const reading = win.height.readings.find(r => r.sequence === seq);
    if (reading) reading.value = val;
  });

  win.depth = parseFloat(document.getElementById("depth-input").value) || 4;
  win.sillHeight = parseFloat(document.getElementById("sill-input").value) || 0;
  win.mountType = document.getElementById("mount-select").value;

  // Recalculate
  calcGroup(win.width);
  calcGroup(win.height);

  sheetMeasure.classList.remove("open");
  updateFab();
  scheduleSave();
  draw();
  showToast("Measurements saved");
});

// Live recalc while typing
document.querySelectorAll("#width-readings input, #height-readings input").forEach(input => {
  input.addEventListener("input", () => {
    const group = input.dataset.group;
    recalcGroup(group);
  });
});

function recalcGroup(groupName) {
  const inputs = document.querySelectorAll(`#${groupName}-readings input`);
  const values = Array.from(inputs).map(i => parseFloat(i.value)).filter(v => !isNaN(v) && v > 0);

  const minEl = document.getElementById(`${groupName}-min`);
  const maxEl = document.getElementById(`${groupName}-max`);
  const avgEl = document.getElementById(`${groupName}-avg`);
  const recEl = document.getElementById(`${groupName}-rec`);

  if (values.length === 0) {
    minEl.textContent = maxEl.textContent = avgEl.textContent = recEl.textContent = "—";
    return;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const avg = values.reduce((a, b) => a + b, 0) / values.length;
  minEl.textContent = min.toFixed(3).replace(/\.?0+$/, "");
  maxEl.textContent = max.toFixed(3).replace(/\.?0+$/, "");
  avgEl.textContent = avg.toFixed(3).replace(/\.?0+$/, "");
  recEl.textContent = min.toFixed(3).replace(/\.?0+$/, ""); // recommend smallest
}

function calcGroup(group) {
  const values = group.readings.map(r => r.value).filter(v => v > 0);
  if (values.length === 0) {
    group.calculated = { min: 0, max: 0, average: 0, recommended: 30 };
    return;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const avg = values.reduce((a, b) => a + b, 0) / values.length;
  group.calculated = { min, max, average: avg, recommended: min };
}

// Add extra reading
document.querySelectorAll(".add-reading-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    const group = btn.dataset.group;
    const container = document.getElementById(`${group}-readings`);
    const count = container.querySelectorAll(".reading-row").length + 1;
    const row = document.createElement("div");
    row.className = "reading-row";
    row.innerHTML = `
      <label>${count}</label>
      <input type="number" inputmode="decimal" step="0.0625" placeholder="0" data-group="${group}" data-seq="${count}" />
      <span class="unit-label">in</span>
    `;
    container.appendChild(row);
    row.querySelector("input").addEventListener("input", () => recalcGroup(group));
  });
});

// ========== Obstacle Sheet ==========
const sheetObstacle = document.getElementById("sheet-obstacle");

function openObstacleSheet() {
  sheetObstacle.classList.add("open");
}
document.getElementById("btn-close-obstacle").addEventListener("click", () => {
  sheetObstacle.classList.remove("open");
  setTool("select");
});

document.querySelectorAll(".obstacle-type").forEach(btn => {
  btn.addEventListener("click", () => {
    const type = btn.dataset.type;
    // Place in center of current view
    const cx = (canvas.clientWidth / 2 - state.view.offsetX) / state.view.scale;
    const cy = (canvas.clientHeight / 2 - state.view.offsetY) / state.view.scale;
    const obs = {
      id: uid(),
      type,
      x: cx,
      y: cy,
      w: type === "pillar" ? 12 : 36,
      h: 24
    };
    state.room.obstacles.push(obs);
    state.selectedId = obs.id;
    state.selectedType = "obstacle";
    sheetObstacle.classList.remove("open");
    setTool("select");
    scheduleSave();
    draw();
    showToast(type.replace("_", " ") + " added – drag to position");
  });
});

// ========== Misc UI ==========
document.getElementById("btn-done").addEventListener("click", () => {
  const incomplete = state.room.windows.filter(w => {
    const wc = w.width.readings.filter(r => r.value > 0).length;
    const hc = w.height.readings.filter(r => r.value > 0).length;
    return wc < 3 || hc < 3;
  });
  if (incomplete.length) {
    showToast(`${incomplete.length} window(s) still need 3+ measurements`);
  } else {
    showToast("Room complete – ready for report (prototype)");
  }
});

// Back / New Room button
document.getElementById("btn-back").addEventListener("click", () => {
  if (state.room.walls.length || state.room.windows.length || state.room.obstacles.length) {
    if (confirm("Start a new room? Current room will be cleared.")) {
      clearSavedRoom();
    }
  } else {
    showToast("Already a new room");
  }
});

document.getElementById("room-title").addEventListener("click", () => {
  const name = prompt("Room name:", state.room.name);
  if (name) {
    state.room.name = name;
    document.getElementById("room-title").textContent = name;
    scheduleSave();
  }
});

// Unit toggle (visual only in prototype)
document.querySelectorAll(".unit-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".unit-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    state.unit = btn.dataset.unit;
    document.querySelectorAll(".unit-label").forEach(el => {
      el.textContent = state.unit === "mm" ? "mm" : "in";
    });
    scheduleSave();
  });
});

// Prevent default touch behaviors that interfere
document.addEventListener("gesturestart", e => e.preventDefault());
document.addEventListener("gesturechange", e => e.preventDefault());

// ========== Startup: load saved room if any ==========
const wasLoaded = loadRoom();
draw();
if (wasLoaded) {
  showToast("Room restored from last session", 2500);
} else {
  showToast("Draw walls first, then add windows", 3000);
}
