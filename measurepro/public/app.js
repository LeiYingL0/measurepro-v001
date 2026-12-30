/**
 * MeasurePro – Room Editor Prototype
 * Mobile-first (iPhone + iPad)
 */

// ========== Data Model ==========
const STORAGE_KEY = "measurepro-room-v1";

const state = {
  room: {
    name: "New Room",
    walls: [],
    windows: [],
    obstacles: []
  },
  view: { scale: 1.5, offsetX: 40, offsetY: 40, isPanning: false, lastPan: { x: 0, y: 0 } },
  tool: "select",
  selectedId: null,
  selectedType: null,
  exitDrag: null,
  drawingWall: null,
  nextId: 1,
  unit: "in"
};

function saveRoom() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ room: state.room, nextId: state.nextId, unit: state.unit, savedAt: new Date().toISOString() }));
  } catch (err) { console.warn(err); }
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
    attachSavedExits();
    const titleEl = document.getElementById("room-title");
    if (titleEl) titleEl.textContent = state.room.name || "New Room";
    return true;
  } catch (err) { return false; }
}
function clearSavedRoom() {
  localStorage.removeItem(STORAGE_KEY);
  state.room = { name: "New Room", walls: [], windows: [], obstacles: [] };
  state.nextId = 1; state.selectedId = null; state.selectedType = null; state.drawingWall = null;
  document.getElementById("room-title").textContent = "New Room";
  document.getElementById("fab-measure").classList.add("hidden");
  draw(); showToast("Room cleared");
}
let saveTimer = null;
function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(saveRoom, 400); }

const canvas = document.getElementById("room-canvas");
const ctx = canvas.getContext("2d");
const container = document.getElementById("canvas-container");
function resizeCanvas() {
  const rect = container.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = rect.width * dpr; canvas.height = rect.height * dpr;
  canvas.style.width = rect.width + "px"; canvas.style.height = rect.height + "px";
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); draw();
}
window.addEventListener("resize", resizeCanvas); resizeCanvas();
function uid() { return "id-" + (state.nextId++); }
function inchesToPixels(inches) { return inches * state.view.scale; }
function screenToWorld(sx, sy) { return { x: (sx - state.view.offsetX) / state.view.scale, y: (sy - state.view.offsetY) / state.view.scale }; }
function worldToScreen(wx, wy) { return { x: wx * state.view.scale + state.view.offsetX, y: wy * state.view.scale + state.view.offsetY }; }
function dist(x1, y1, x2, y2) { return Math.hypot(x2 - x1, y2 - y1); }
function showToast(msg, ms = 2200) {
  const t = document.getElementById("toast"); t.textContent = msg; t.classList.remove("hidden");
  clearTimeout(t._timer); t._timer = setTimeout(() => t.classList.add("hidden"), ms);
}
function draw() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  ctx.clearRect(0, 0, w, h); drawGrid(w, h);
  state.room.walls.forEach(wall => drawWall(wall));
  if (state.drawingWall) drawWall(state.drawingWall, true);
  state.room.obstacles.forEach(obs => drawObstacle(obs));
  state.room.windows.forEach(win => drawWindow(win));
}
function drawGrid(w, h) {
  const step = inchesToPixels(12);
  ctx.strokeStyle = "rgba(148, 163, 184, 0.12)"; ctx.lineWidth = 1;
  const startX = state.view.offsetX % step, startY = state.view.offsetY % step;
  ctx.beginPath();
  for (let x = startX; x < w; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
  for (let y = startY; y < h; y += step) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
  ctx.stroke();
}
function drawWall(wall, isTemp = false) {
  const p1 = worldToScreen(wall.x1, wall.y1), p2 = worldToScreen(wall.x2, wall.y2);
  ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y);
  ctx.strokeStyle = isTemp ? "#94a3b8" : "#e2e8f0"; ctx.lineWidth = isTemp ? 2 : 4; ctx.lineCap = "round"; ctx.stroke();
  ctx.fillStyle = isTemp ? "#94a3b8" : "#38bdf8";
  [p1, p2].forEach(p => { ctx.beginPath(); ctx.arc(p.x, p.y, 6, 0, Math.PI * 2); ctx.fill(); });
  if (!isTemp) {
    const len = dist(wall.x1, wall.y1, wall.x2, wall.y2);
    ctx.fillStyle = "#94a3b8"; ctx.font = "12px -apple-system, sans-serif"; ctx.textAlign = "center";
    ctx.fillText(len.toFixed(1) + '"', (p1.x + p2.x) / 2, (p1.y + p2.y) / 2 - 10);
  }
}
function drawWindow(win) {
  const wall = state.room.walls.find(w => w.id === win.wallId); if (!wall) return;
  const wallLen = dist(wall.x1, wall.y1, wall.x2, wall.y2) || 1;
  const t = Math.min(1, Math.max(0, win.positionOnWall / wallLen));
  const cx = wall.x1 + (wall.x2 - wall.x1) * t, cy = wall.y1 + (wall.y2 - wall.y1) * t;
  const dx = wall.x2 - wall.x1, dy = wall.y2 - wall.y1, len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  const halfW = (win.width?.calculated?.recommended || 30) / 2, depth = win.depth || 4;
  const corners = [
    { x: cx - (dx / len) * halfW, y: cy - (dy / len) * halfW },
    { x: cx + (dx / len) * halfW, y: cy + (dy / len) * halfW },
    { x: cx + nx * depth + (dx / len) * halfW, y: cy + ny * depth + (dy / len) * halfW },
    { x: cx + nx * depth - (dx / len) * halfW, y: cy + ny * depth - (dy / len) * halfW }
  ].map(c => worldToScreen(c.x, c.y));
  const widthReadings = win.width?.readings?.filter(r => r.value > 0).length || 0;
  const heightReadings = win.height?.readings?.filter(r => r.value > 0).length || 0;
  const incomplete = widthReadings < 3 || heightReadings < 3;
  ctx.beginPath(); ctx.moveTo(corners[0].x, corners[0].y); corners.forEach(p => ctx.lineTo(p.x, p.y)); ctx.closePath();
  ctx.fillStyle = incomplete ? "rgba(245, 158, 11, 0.25)" : "rgba(37, 99, 235, 0.25)"; ctx.fill();
  ctx.strokeStyle = incomplete ? "#f59e0b" : "#3b82f6"; ctx.lineWidth = 2;
  ctx.setLineDash(incomplete ? [6, 4] : []); ctx.stroke(); ctx.setLineDash([]);
  const center = worldToScreen(cx + nx * (depth / 2), cy + ny * (depth / 2));
  ctx.fillStyle = "#f8fafc"; ctx.font = "bold 13px -apple-system, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(win.label || "W", center.x, center.y);
  if (incomplete) { ctx.font = "10px -apple-system, sans-serif"; ctx.fillStyle = "#f59e0b"; ctx.fillText(Math.min(widthReadings, heightReadings) + "/3", center.x, center.y + 14); }
}
function wallFrame(wall) {
  const len = dist(wall.x1, wall.y1, wall.x2, wall.y2) || 1;
  return { len, ux: (wall.x2 - wall.x1) / len, uy: (wall.y2 - wall.y1) / len };
}
function exitGeom(obs, wall) {
  const { ux, uy } = wallFrame(wall);
  const width = Math.max(18, obs.w || 36);
  const dir = obs.dir === -1 ? -1 : 1;
  const swing = obs.swing === -1 ? -1 : 1;
  const along = obs.along || 0;
  const hx = wall.x1 + ux * along, hy = wall.y1 + uy * along;
  return { hx, hy, lx: hx + ux * dir * width, ly: hy + uy * dir * width, ox: hx - uy * swing * width, oy: hy + ux * swing * width, ux, uy, width, dir, swing };
}
function drawObstacle(obs) {
  if (obs.type === "fire_escape") { drawFireEscape(obs); return; }
  const p = worldToScreen(obs.x, obs.y), size = inchesToPixels(obs.w || 24);
  ctx.save(); ctx.translate(p.x, p.y);
  if (obs.type === "pillar") {
    ctx.beginPath(); ctx.arc(0, 0, size / 2, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(148, 163, 184, 0.4)"; ctx.fill(); ctx.strokeStyle = "#94a3b8"; ctx.lineWidth = 2; ctx.stroke();
  } else {
    ctx.fillStyle = "rgba(148, 163, 184, 0.35)"; ctx.strokeStyle = "#94a3b8"; ctx.lineWidth = 2;
    ctx.fillRect(-size / 2, -size / 2, size, size * 0.7); ctx.strokeRect(-size / 2, -size / 2, size, size * 0.7);
  }
  ctx.fillStyle = "#e2e8f0"; ctx.font = "11px -apple-system, sans-serif"; ctx.textAlign = "center";
  ctx.fillText(String(obs.type || "").replace("_", " "), 0, size / 2 + 14); ctx.restore();
}
function drawFireEscape(obs) {
  const wall = state.room.walls.find(w => w.id === obs.wallId);
  const selected = state.selectedId === obs.id && state.selectedType === "obstacle";
  const color = selected ? "#fecaca" : "#ef4444";
  ctx.save(); ctx.lineCap = "round"; ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = selected ? 2.5 : 2;
  if (!wall) {
    const p = worldToScreen(obs.x, obs.y), r = inchesToPixels(obs.w || 36);
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, p.y - r); ctx.stroke();
    ctx.beginPath(); ctx.arc(p.x, p.y, r, -Math.PI / 2, 0, false); ctx.stroke();
    ctx.font = "700 11px -apple-system, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("EXIT", p.x + r * 0.35, p.y - r * 0.4); ctx.restore(); return;
  }
  const g = exitGeom(obs, wall);
  const hinge = worldToScreen(g.hx, g.hy), latch = worldToScreen(g.lx, g.ly), open = worldToScreen(g.ox, g.oy);
  ctx.strokeStyle = "#0b1220"; ctx.lineWidth = 8; ctx.lineCap = "butt";
  ctx.beginPath(); ctx.moveTo(hinge.x, hinge.y); ctx.lineTo(latch.x, latch.y); ctx.stroke();
  ctx.strokeStyle = "#94a3b8"; ctx.lineWidth = 2;
  const tick = inchesToPixels(4), nx = -g.uy * tick, ny = g.ux * tick;
  for (const pt of [hinge, latch]) { ctx.beginPath(); ctx.moveTo(pt.x - nx, pt.y - ny); ctx.lineTo(pt.x + nx, pt.y + ny); ctx.stroke(); }
  ctx.strokeStyle = color; ctx.lineWidth = selected ? 2.5 : 2; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(hinge.x, hinge.y); ctx.lineTo(open.x, open.y); ctx.stroke();
  const radius = Math.max(1, inchesToPixels(g.width));
  const closedAng = Math.atan2(latch.y - hinge.y, latch.x - hinge.x);
  const openAng = Math.atan2(open.y - hinge.y, open.x - hinge.x);
  ctx.beginPath(); ctx.arc(hinge.x, hinge.y, radius, closedAng, openAng, g.swing < 0); ctx.stroke();
  if (selected) { ctx.beginPath(); ctx.arc(latch.x, latch.y, 8, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill(); }
  const mid = closedAng + g.swing * (Math.PI / 4);
  ctx.fillStyle = color; ctx.font = "700 11px -apple-system, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText("EXIT", hinge.x + Math.cos(mid) * (radius + 14), hinge.y + Math.sin(mid) * (radius + 14));
  ctx.restore();
}
let pointers = new Map(), lastPinchDist = null;
canvas.addEventListener("pointerdown", onPointerDown);
canvas.addEventListener("pointermove", onPointerMove);
canvas.addEventListener("pointerup", onPointerUp);
canvas.addEventListener("pointercancel", onPointerUp);
document.querySelectorAll(".tool-btn[data-tool]").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tool-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active"); state.tool = btn.dataset.tool; state.drawingWall = null;
    if (state.tool === "obstacle") openObstacleSheet();
    draw();
  });
});
function onPointerDown(e) {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) { const pts = Array.from(pointers.values()); lastPinchDist = dist(pts[0].x, pts[0].y, pts[1].x, pts[1].y); return; }
  const rect = canvas.getBoundingClientRect();
  const world = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
  if (state.tool === "wall") {
    if (!state.drawingWall) state.drawingWall = { id: uid(), x1: world.x, y1: world.y, x2: world.x, y2: world.y };
    else {
      state.drawingWall.x2 = world.x; state.drawingWall.y2 = world.y;
      state.room.walls.push({ ...state.drawingWall });
      state.drawingWall = { id: uid(), x1: world.x, y1: world.y, x2: world.x, y2: world.y };
      scheduleSave(); showToast("Wall added – tap next corner or change tool");
    }
  } else if (state.tool === "window") {
    const wall = findNearestWall(world.x, world.y, 30);
    if (wall) {
      const pos = projectPointOnWall(world.x, world.y, wall);
      const newWin = createWindow(wall.id, pos);
      state.room.windows.push(newWin); state.selectedId = newWin.id; state.selectedType = "window";
      updateFab(); scheduleSave(); showToast("Window added – tap Measure to enter sizes"); setTool("select");
    } else showToast("Tap near a wall to place window");
  } else if (state.tool === "select") {
    const hit = hitTest(world.x, world.y);
    if (hit) {
      state.selectedId = hit.id; state.selectedType = hit.type;
      state.exitDrag = hit.handle === "latch" ? "resize" : "slide";
      if (hit.type === "window") updateFab(); else document.getElementById("fab-measure").classList.add("hidden");
      updateExitBar();
    } else {
      state.selectedId = null; state.selectedType = null; state.exitDrag = null;
      document.getElementById("fab-measure").classList.add("hidden"); updateExitBar();
      state.view.isPanning = true; state.view.lastPan = { x: e.clientX, y: e.clientY };
    }
  }
  draw();
}
function onPointerMove(e) {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) {
    const pts = Array.from(pointers.values());
    const d = dist(pts[0].x, pts[0].y, pts[1].x, pts[1].y);
    if (lastPinchDist) state.view.scale = Math.min(8, Math.max(0.4, state.view.scale * (d / lastPinchDist)));
    lastPinchDist = d; draw(); return;
  }
  const rect = canvas.getBoundingClientRect();
  const world = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
  if (state.tool === "wall" && state.drawingWall) { state.drawingWall.x2 = world.x; state.drawingWall.y2 = world.y; draw(); }
  else if (state.view.isPanning) {
    state.view.offsetX += e.clientX - state.view.lastPan.x; state.view.offsetY += e.clientY - state.view.lastPan.y;
    state.view.lastPan = { x: e.clientX, y: e.clientY }; draw();
  } else if (state.tool === "select" && state.selectedType === "window" && state.selectedId) {
    const win = state.room.windows.find(w => w.id === state.selectedId);
    const wall = win && state.room.walls.find(w => w.id === win.wallId);
    if (win && wall) { win.positionOnWall = projectPointOnWall(world.x, world.y, wall); draw(); }
  } else if (state.tool === "select" && state.selectedType === "obstacle" && state.selectedId) {
    const obs = state.room.obstacles.find(o => o.id === state.selectedId);
    if (obs && obs.type === "fire_escape") { moveFireEscape(obs, world, state.exitDrag || "slide"); updateExitBar(); draw(); }
    else if (obs) { obs.x = world.x; obs.y = world.y; draw(); }
  }
}
function onPointerUp(e) {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) lastPinchDist = null;
  state.view.isPanning = false;
  if (state.selectedType === "window" || state.selectedType === "obstacle") scheduleSave();
}
let lastTap = 0;
canvas.addEventListener("pointerup", () => {
  const now = Date.now();
  if (now - lastTap < 300 && state.tool === "wall" && state.drawingWall) { state.drawingWall = null; scheduleSave(); showToast("Wall drawing finished"); setTool("select"); }
  lastTap = now;
});
function findNearestWall(x, y, maxDistInches) {
  let best = null, bestDist = maxDistInches;
  state.room.walls.forEach(wall => { const d = distToSegment(x, y, wall.x1, wall.y1, wall.x2, wall.y2); if (d < bestDist) { bestDist = d; best = wall; } });
  return best;
}
function distToSegment(px, py, x1, y1, x2, y2) {
  const l2 = (x2 - x1) ** 2 + (y2 - y1) ** 2;
  if (l2 === 0) return dist(px, py, x1, y1);
  let t = ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / l2; t = Math.max(0, Math.min(1, t));
  return dist(px, py, x1 + t * (x2 - x1), y1 + t * (y2 - y1));
}
function projectPointOnWall(px, py, wall) {
  const dx = wall.x2 - wall.x1, dy = wall.y2 - wall.y1, l2 = dx * dx + dy * dy || 1;
  let t = ((px - wall.x1) * dx + (py - wall.y1) * dy) / l2; t = Math.max(0, Math.min(1, t));
  return t * Math.hypot(dx, dy);
}
function hitTest(x, y) {
  for (const obs of state.room.obstacles) {
    if (obs.type !== "fire_escape" || !obs.wallId) continue;
    const wall = state.room.walls.find(w => w.id === obs.wallId); if (!wall) continue;
    const g = exitGeom(obs, wall);
    if (dist(x, y, g.lx, g.ly) < 14) return { id: obs.id, type: "obstacle", handle: "latch" };
    if (distToSegment(x, y, g.hx, g.hy, g.ox, g.oy) < 12) return { id: obs.id, type: "obstacle", handle: "body" };
    if (dist(x, y, g.hx, g.hy) < 14) return { id: obs.id, type: "obstacle", handle: "body" };
  }
  for (const win of state.room.windows) {
    const wall = state.room.walls.find(w => w.id === win.wallId); if (!wall) continue;
    const wallLen = dist(wall.x1, wall.y1, wall.x2, wall.y2) || 1;
    const t = win.positionOnWall / wallLen;
    const cx = wall.x1 + (wall.x2 - wall.x1) * t, cy = wall.y1 + (wall.y2 - wall.y1) * t;
    if (dist(x, y, cx, cy) < 20) return { id: win.id, type: "window" };
  }
  for (const obs of state.room.obstacles) if (dist(x, y, obs.x, obs.y) < 20) return { id: obs.id, type: "obstacle" };
  return null;
}
function createWindow(wallId, positionOnWall) {
  const label = "W" + (state.room.windows.length + 1);
  const readings = (positions) => positions.map((position, i) => ({ value: 0, position, sequence: i + 1 }));
  return { id: uid(), wallId, label, positionOnWall,
    width: { readings: readings(["top", "middle", "bottom"]), calculated: { min: 0, max: 0, average: 0, recommended: 30 } },
    height: { readings: readings(["left", "center", "right"]), calculated: { min: 0, max: 0, average: 0, recommended: 60 } },
    depth: 4, sillHeight: 0, mountType: "inside" };
}
function setTool(tool) {
  state.tool = tool;
  document.querySelectorAll(".tool-btn").forEach(b => b.classList.toggle("active", b.dataset.tool === tool));
}
document.getElementById("btn-zoom-in").addEventListener("click", () => { state.view.scale = Math.min(8, state.view.scale * 1.25); draw(); });
document.getElementById("btn-zoom-out").addEventListener("click", () => { state.view.scale = Math.max(0.4, state.view.scale / 1.25); draw(); });
document.getElementById("btn-fit").addEventListener("click", () => { state.view.scale = 1.5; state.view.offsetX = 40; state.view.offsetY = 40; draw(); });
const sheetMeasure = document.getElementById("sheet-measure");
const fab = document.getElementById("fab-measure");
function updateFab() {
  const win = state.room.windows.find(w => w.id === state.selectedId);
  if (!win) { fab.classList.add("hidden"); return; }
  const status = Math.min(win.width.readings.filter(r => r.value > 0).length, win.height.readings.filter(r => r.value > 0).length);
  document.getElementById("measure-status").textContent = status + "/3"; fab.classList.remove("hidden");
}
fab.addEventListener("click", () => openMeasureSheet());
function openMeasureSheet() {
  const win = state.room.windows.find(w => w.id === state.selectedId); if (!win) return;
  document.getElementById("sheet-window-label").textContent = win.label + " Measurements";
  win.width.readings.forEach((r, i) => { const input = document.querySelector(`#width-readings input[data-seq="${i + 1}"]`); if (input) input.value = r.value || ""; });
  win.height.readings.forEach((r, i) => { const input = document.querySelector(`#height-readings input[data-seq="${i + 1}"]`); if (input) input.value = r.value || ""; });
  document.getElementById("depth-input").value = win.depth || "";
  document.getElementById("sill-input").value = win.sillHeight || "";
  document.getElementById("mount-select").value = win.mountType || "inside";
  recalcGroup("width"); recalcGroup("height"); sheetMeasure.classList.add("open");
}
document.getElementById("btn-close-sheet").addEventListener("click", () => sheetMeasure.classList.remove("open"));
document.getElementById("btn-save-measure").addEventListener("click", () => {
  const win = state.room.windows.find(w => w.id === state.selectedId); if (!win) return;
  document.querySelectorAll("#width-readings input").forEach(input => { const reading = win.width.readings.find(r => r.sequence === parseInt(input.dataset.seq, 10)); if (reading) reading.value = parseFloat(input.value) || 0; });
  document.querySelectorAll("#height-readings input").forEach(input => { const reading = win.height.readings.find(r => r.sequence === parseInt(input.dataset.seq, 10)); if (reading) reading.value = parseFloat(input.value) || 0; });
  win.depth = parseFloat(document.getElementById("depth-input").value) || 4;
  win.sillHeight = parseFloat(document.getElementById("sill-input").value) || 0;
  win.mountType = document.getElementById("mount-select").value;
  calcGroup(win.width); calcGroup(win.height);
  sheetMeasure.classList.remove("open"); updateFab(); scheduleSave(); draw(); showToast("Measurements saved");
});
document.querySelectorAll("#width-readings input, #height-readings input").forEach(input => input.addEventListener("input", () => recalcGroup(input.dataset.group)));
function recalcGroup(groupName) {
  const values = Array.from(document.querySelectorAll(`#${groupName}-readings input`)).map(i => parseFloat(i.value)).filter(v => !isNaN(v) && v > 0);
  const minEl = document.getElementById(groupName + "-min"), maxEl = document.getElementById(groupName + "-max"), avgEl = document.getElementById(groupName + "-avg"), recEl = document.getElementById(groupName + "-rec");
  if (!values.length) { minEl.textContent = maxEl.textContent = avgEl.textContent = recEl.textContent = "—"; return; }
  const min = Math.min(...values), max = Math.max(...values), avg = values.reduce((a, b) => a + b, 0) / values.length;
  const fmt = n => n.toFixed(3).replace(/\.?0+$/, "");
  minEl.textContent = fmt(min); maxEl.textContent = fmt(max); avgEl.textContent = fmt(avg); recEl.textContent = fmt(min);
}
function calcGroup(group) {
  const values = group.readings.map(r => r.value).filter(v => v > 0);
  if (!values.length) { group.calculated = { min: 0, max: 0, average: 0, recommended: 30 }; return; }
  const min = Math.min(...values), max = Math.max(...values), avg = values.reduce((a, b) => a + b, 0) / values.length;
  group.calculated = { min, max, average: avg, recommended: min };
}
document.querySelectorAll(".add-reading-btn").forEach(btn => btn.addEventListener("click", () => {
  const group = btn.dataset.group, box = document.getElementById(group + "-readings"), count = box.querySelectorAll(".reading-row").length + 1;
  const row = document.createElement("div"); row.className = "reading-row";
  row.innerHTML = `<label>${count}</label><input type="number" inputmode="decimal" step="0.0625" placeholder="0" data-group="${group}" data-seq="${count}" /><span class="unit-label">in</span>`;
  box.appendChild(row); row.querySelector("input").addEventListener("input", () => recalcGroup(group));
}));
const sheetObstacle = document.getElementById("sheet-obstacle");
function openObstacleSheet() { sheetObstacle.classList.add("open"); }
document.getElementById("btn-close-obstacle").addEventListener("click", () => { sheetObstacle.classList.remove("open"); setTool("select"); });
document.querySelectorAll(".obstacle-type").forEach(btn => btn.addEventListener("click", () => {
  const type = btn.dataset.type;
  const cx = (canvas.clientWidth / 2 - state.view.offsetX) / state.view.scale;
  const cy = (canvas.clientHeight / 2 - state.view.offsetY) / state.view.scale;
  const obs = { id: uid(), type, x: cx, y: cy, w: type === "pillar" ? 12 : 36, h: 24 };
  if (type === "fire_escape") {
    const wall = findNearestWall(cx, cy, 100000);
    if (!wall) { sheetObstacle.classList.remove("open"); setTool("select"); showToast("Draw a wall first, then add the fire escape"); return; }
    snapExitToWall(obs, wall, cx, cy, 36);
  }
  state.room.obstacles.push(obs); state.selectedId = obs.id; state.selectedType = "obstacle";
  sheetObstacle.classList.remove("open"); setTool("select"); updateExitBar(); scheduleSave(); draw();
  showToast(type === "fire_escape" ? "Fire escape snapped to the wall" : type.replace("_", " ") + " added");
}));
function snapExitToWall(obs, wall, px, py, width) {
  const frame = wallFrame(wall), len = frame.len;
  let along = projectPointOnWall(px, py, wall);
  let dir = len - along >= along ? 1 : -1;
  let avail = dir === 1 ? len - along : along;
  if (avail < 18) { dir = dir === 1 ? -1 : 1; avail = dir === 1 ? len - along : along; }
  const w = Math.min(width || obs.w || 36, Math.max(avail, 0));
  if (avail < 18) { obs.wallId = wall.id; obs.along = Math.min(len, Math.max(0, along)); obs.w = Math.max(18, len); obs.dir = 1; }
  else {
    if (dir === 1) along = Math.min(along, len - w); else along = Math.max(along, w);
    obs.wallId = wall.id; obs.along = along; obs.w = Math.max(18, w); obs.dir = dir;
  }
  const hx = wall.x1 + frame.ux * obs.along, hy = wall.y1 + frame.uy * obs.along;
  obs.swing = frame.ux * (py - hy) - frame.uy * (px - hx) >= 0 ? 1 : -1;
  obs.x = hx; obs.y = hy; obs.h = obs.w;
}
function moveFireEscape(obs, world, mode) {
  const near = findNearestWall(world.x, world.y, 80);
  const wall = (mode === "slide" && near) || state.room.walls.find(w => w.id === obs.wallId) || near;
  if (!wall) return;
  const frame = wallFrame(wall), len = frame.len, finger = projectPointOnWall(world.x, world.y, wall);
  if (mode === "resize" && obs.wallId === wall.id) {
    let dir = finger >= obs.along ? 1 : -1;
    let avail = dir === 1 ? len - obs.along : obs.along;
    if (avail < 18) { dir = dir === 1 ? -1 : 1; avail = dir === 1 ? len - obs.along : obs.along; }
    if (avail < 18) return;
    obs.dir = dir; obs.w = Math.min(avail, Math.round(Math.max(18, Math.abs(finger - obs.along))));
  } else {
    obs.wallId = wall.id;
    const width = Math.min(obs.w || 36, len);
    let dir = obs.dir === -1 ? -1 : 1, along = finger;
    if ((dir === 1 ? len - along : along) < width) dir = dir === 1 ? -1 : 1;
    if (dir === 1) along = Math.max(0, Math.min(along, len - width)); else along = Math.max(width, Math.min(along, len));
    obs.dir = dir; obs.along = along; obs.w = Math.min(width, dir === 1 ? len - along : along);
  }
  obs.x = wall.x1 + frame.ux * obs.along; obs.y = wall.y1 + frame.uy * obs.along; obs.h = obs.w;
}
function selectedExit() {
  if (state.selectedType !== "obstacle") return null;
  const obs = state.room.obstacles.find(o => o.id === state.selectedId);
  return obs && obs.type === "fire_escape" ? obs : null;
}
function updateExitBar() {
  const bar = document.getElementById("exit-bar"); if (!bar) return;
  const obs = selectedExit(); bar.classList.toggle("hidden", !obs);
  const label = document.getElementById("exit-size"); if (obs && label) label.textContent = Math.round(obs.w || 36) + " in";
}
function changeExitWidth(delta) {
  const obs = selectedExit(); const wall = obs && state.room.walls.find(w => w.id === obs.wallId); if (!obs || !wall) return;
  const len = dist(wall.x1, wall.y1, wall.x2, wall.y2);
  const avail = obs.dir === -1 ? obs.along || 0 : len - (obs.along || 0);
  const next = Math.round(Math.min(avail, Math.max(18, (obs.w || 36) + delta)));
  if (next === Math.round(obs.w || 36)) return;
  obs.w = next; obs.h = next; scheduleSave(); updateExitBar(); draw();
}
function flipExitSwing() { const obs = selectedExit(); if (!obs) return; obs.swing = obs.swing === -1 ? 1 : -1; scheduleSave(); draw(); }
function flipExitHinge() {
  const obs = selectedExit(); if (!obs) return;
  const dir = obs.dir === -1 ? -1 : 1;
  obs.along = (obs.along || 0) + dir * (obs.w || 36); obs.dir = dir === 1 ? -1 : 1;
  const wall = state.room.walls.find(w => w.id === obs.wallId);
  if (wall) { const frame = wallFrame(wall); obs.x = wall.x1 + frame.ux * obs.along; obs.y = wall.y1 + frame.uy * obs.along; }
  scheduleSave(); draw();
}
document.getElementById("btn-done").addEventListener("click", () => {
  const incomplete = state.room.windows.filter(w => w.width.readings.filter(r => r.value > 0).length < 3 || w.height.readings.filter(r => r.value > 0).length < 3);
  showToast(incomplete.length ? incomplete.length + " window(s) still need 3+ measurements" : "Room complete");
});
document.getElementById("btn-back").addEventListener("click", () => {
  if (state.room.walls.length || state.room.windows.length || state.room.obstacles.length) { if (confirm("Start a new room? Current room will be cleared.")) clearSavedRoom(); }
  else showToast("Already a new room");
});
document.getElementById("room-title").addEventListener("click", () => {
  const name = prompt("Room name:", state.room.name);
  if (name) { state.room.name = name; document.getElementById("room-title").textContent = name; scheduleSave(); }
});
document.querySelectorAll(".unit-btn").forEach(btn => btn.addEventListener("click", () => {
  document.querySelectorAll(".unit-btn").forEach(b => b.classList.remove("active")); btn.classList.add("active"); state.unit = btn.dataset.unit;
  document.querySelectorAll(".unit-label").forEach(el => { el.textContent = state.unit === "mm" ? "mm" : "in"; }); scheduleSave();
}));
function attachSavedExits() {
  if (!state.room || !state.room.obstacles) return;
  state.room.obstacles.forEach(obs => {
    if (obs.type !== "fire_escape") return;
    const wall = state.room.walls.find(w => w.id === obs.wallId) || findNearestWall(obs.x, obs.y, 100000);
    if (!wall || obs.wallId) return;
    snapExitToWall(obs, wall, obs.x, obs.y, obs.w || 36);
  });
}
document.getElementById("exit-narrow")?.addEventListener("click", () => changeExitWidth(-1));
document.getElementById("exit-wide")?.addEventListener("click", () => changeExitWidth(1));
document.getElementById("exit-swing")?.addEventListener("click", flipExitSwing);
document.getElementById("exit-hinge")?.addEventListener("click", flipExitHinge);
const wasLoaded = loadRoom(); draw();
showToast(wasLoaded ? "Room restored from last session" : "Draw walls first, then add windows", wasLoaded ? 2500 : 3000);
