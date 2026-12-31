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
    obstacles: [],   // { id, type, x, y, w, h }
    notes: []        // { id, x1, y1, x2, y2, text }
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
  exitDrag: null,
  wallDrag: null,
  noteDrag: null,
  drawingNote: null,
  drawingWall: null, // temporary while drawing
  nextId: 1,
  unit: "in",
  snap: true,
  snapGuides: []
};

const history = { past: [], future: [] };
const HISTORY_LIMIT = 40;
let editBefore = null;

function roomSnapshot() {
  return JSON.stringify({ room: state.room, nextId: state.nextId });
}

function beginEdit() {
  if (!editBefore) editBefore = roomSnapshot();
}

function commitEdit() {
  if (!editBefore) return;
  const now = roomSnapshot();
  if (now !== editBefore) {
    history.past.push(editBefore);
    if (history.past.length > HISTORY_LIMIT) history.past.shift();
    history.future = [];
  }
  editBefore = null;
  updateHistoryButtons();
}

function restoreSnapshot(raw) {
  const data = JSON.parse(raw);
  state.room = data.room;
  state.nextId = data.nextId;
  state.drawingWall = null;
  state.selectedId = null;
  state.selectedType = null;
  state.exitDrag = null;
  state.wallDrag = null;
  state.noteDrag = null;
  state.drawingNote = null;
  const titleEl = document.getElementById("room-title");
  if (titleEl) titleEl.textContent = state.room.name || "New Room";
  document.getElementById("fab-measure").classList.add("hidden");
  updateExitBar();
  updateNoteBar();
  scheduleSave();
  draw();
}

function undo() {
  const drawing = state.drawingWall;
  const dangling = drawing && dist(drawing.x1, drawing.y1, drawing.x2, drawing.y2) < 0.5;
  if (drawing && !dangling) {
    state.drawingWall = null;
    draw();
    updateHistoryButtons();
    showToast("Undone");
    return;
  }
  state.drawingWall = null;
  if (!history.past.length) {
    draw();
    updateHistoryButtons();
    showToast("Nothing to undo");
    return;
  }
  history.future.push(roomSnapshot());
  restoreSnapshot(history.past.pop());
  updateHistoryButtons();
  showToast("Undone");
}

function redo() {
  state.drawingWall = null;
  if (!history.future.length) {
    draw();
    updateHistoryButtons();
    showToast("Nothing to redo");
    return;
  }
  history.past.push(roomSnapshot());
  restoreSnapshot(history.future.pop());
  updateHistoryButtons();
  showToast("Redone");
}

function updateHistoryButtons() {
  const canUndo = history.past.length > 0 || !!state.drawingWall;
  const canRedo = history.future.length > 0;
  document.querySelectorAll(".js-undo").forEach((el) => el.classList.toggle("is-ready", canUndo));
  document.querySelectorAll(".js-redo").forEach((el) => el.classList.toggle("is-ready", canRedo));
}

function gcd(a, b) {
  return b ? gcd(b, a % b) : a;
}

function formatInches(n) {
  if (!isFinite(n)) return "—";
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  if (state.unit === "mm") {
    const mm = Math.round(abs * 25.4 * 10) / 10;
    return sign + String(mm).replace(/\.0$/, "") + " mm";
  }
  const denom = 8;
  const units = Math.round(abs * denom);
  const whole = Math.floor(units / denom);
  let rem = units % denom;
  let d = denom;
  const g = gcd(rem, d) || 1;
  rem /= g;
  d /= g;
  const frac = rem ? rem + "/" + d : "";
  if (state.unit === "ft") {
    const feet = Math.floor(whole / 12);
    const inches = whole % 12;
    let inchPart = frac ? (inches ? inches + " " + frac : frac) : String(inches);
    if (feet > 0 && (inches > 0 || frac)) return sign + feet + "' " + inchPart + '"';
    if (feet > 0) return sign + feet + "'";
    return sign + inchPart + '"';
  }
  return sign + whole + (frac ? " " + frac : "") + '"';
}

function formatEntry(n) {
  if (!n) return "";
  return formatInches(n).replace(/ mm$/, "").replace(/"$/, "");
}

function parseLength(raw) {
  if (raw == null) return NaN;
  let s = String(raw).trim().toLowerCase().replace(/[″”"]/g, "").replace(/[′’]/g, "'");
  if (!s) return NaN;
  if (state.unit === "mm" && s.indexOf("'") === -1 && s.indexOf("/") === -1) {
    const mm = parseFloat(s);
    return isNaN(mm) ? NaN : mm / 25.4;
  }
  let feet = 0;
  const ft = s.match(/^(\d+(?:\.\d+)?)\s*'/);
  if (ft) {
    feet = parseFloat(ft[1]);
    s = s.slice(ft[0].length).trim();
  }
  if (!s) return feet * 12;
  const mixed = s.match(/^(\d+(?:\.\d+)?)(?:\s+|-)(\d+)\s*\/\s*(\d+)$/);
  if (mixed && Number(mixed[3])) {
    return feet * 12 + parseFloat(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  }
  const frac = s.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (frac && Number(frac[2])) return feet * 12 + Number(frac[1]) / Number(frac[2]);
  const n = parseFloat(s);
  return isNaN(n) ? NaN : feet * 12 + n;
}

function snapEnd(x1, y1, x2, y2) {
  const d = dist(x1, y1, x2, y2);
  if (d < 0.5) return { x: x2, y: y2 };
  const snapped = Math.round(d * 8) / 8;
  return {
    x: x1 + ((x2 - x1) / d) * snapped,
    y: y1 + ((y2 - y1) / d) * snapped
  };
}

function snapTol() {
  return 16 / (state.view.scale || 1);
}

function wallCorners(exceptIds) {
  const skip = {};
  (exceptIds || []).forEach(id => { skip[id] = true; });
  const pts = [];
  state.room.walls.forEach(w => {
    if (skip[w.id]) return;
    pts.push({ x: w.x1, y: w.y1 });
    pts.push({ x: w.x2, y: w.y2 });
  });
  return pts;
}

function smartSnap(origin, raw, exceptIds) {
  state.snapGuides = [];
  if (!state.snap) {
    return origin ? snapEnd(origin.x, origin.y, raw.x, raw.y) : { x: raw.x, y: raw.y };
  }
  const tol = snapTol();
  const corners = wallCorners(exceptIds);
  let nearest = null;
  let nearestD = tol;
  corners.forEach(c => {
    if (origin && dist(origin.x, origin.y, c.x, c.y) < 1) return;
    const d = dist(raw.x, raw.y, c.x, c.y);
    if (d < nearestD) {
      nearestD = d;
      nearest = c;
    }
  });
  if (nearest) {
    state.snapGuides = [{ kind: "corner", x: nearest.x, y: nearest.y }];
    return { x: nearest.x, y: nearest.y };
  }
  if (!origin) {
    let x = raw.x;
    let y = raw.y;
    corners.forEach(c => {
      if (Math.abs(raw.x - c.x) < tol) x = c.x;
      if (Math.abs(raw.y - c.y) < tol) y = c.y;
    });
    if (x !== raw.x) state.snapGuides.push({ kind: "align", x1: x, y1: y - 24, x2: x, y2: y + 24 });
    if (y !== raw.y) state.snapGuides.push({ kind: "align", x1: x - 24, y1: y, x2: x + 24, y2: y });
    return { x, y };
  }
  const dx = raw.x - origin.x;
  const dy = raw.y - origin.y;
  const len = Math.hypot(dx, dy);
  if (len >= 2) {
    const ang = Math.atan2(dy, dx);
    const step = Math.PI / 4;
    const nearestAng = Math.round(ang / step) * step;
    const delta = Math.abs(Math.atan2(Math.sin(ang - nearestAng), Math.cos(ang - nearestAng)));
    const right = Math.PI / 2;
    const isOrtho = Math.abs(nearestAng / right - Math.round(nearestAng / right)) < 0.02;
    const limit = (isOrtho ? 12 : 7) * Math.PI / 180;
    if (delta <= limit) {
      const snappedLen = Math.max(1, Math.round(len * 8) / 8);
      const x = origin.x + Math.cos(nearestAng) * snappedLen;
      const y = origin.y + Math.sin(nearestAng) * snappedLen;
      state.snapGuides = [{ kind: isOrtho ? "square" : "angle", x1: origin.x, y1: origin.y, x2: x, y2: y }];
      return { x, y };
    }
  }
  let ax = raw.x;
  let ay = raw.y;
  let lockX = null;
  let lockY = null;
  corners.forEach(c => {
    if (Math.abs(raw.x - c.x) < tol && (lockX === null || Math.abs(raw.x - c.x) < Math.abs(raw.x - lockX))) lockX = c.x;
    if (Math.abs(raw.y - c.y) < tol && (lockY === null || Math.abs(raw.y - c.y) < Math.abs(raw.y - lockY))) lockY = c.y;
  });
  if (lockX !== null) ax = lockX;
  if (lockY !== null) ay = lockY;
  const p = snapEnd(origin.x, origin.y, ax, ay);
  if (lockX !== null) state.snapGuides.push({ kind: "align", x1: lockX, y1: Math.min(origin.y, p.y) - 12, x2: lockX, y2: Math.max(origin.y, p.y) + 12 });
  if (lockY !== null) state.snapGuides.push({ kind: "align", x1: Math.min(origin.x, p.x) - 12, y1: lockY, x2: Math.max(origin.x, p.x) + 12, y2: lockY });
  return p;
}

function snapTranslation(originWall, dx, dy) {
  state.snapGuides = [];
  if (!state.snap) return { dx, dy };
  const tol = snapTol();
  const corners = wallCorners([originWall.id]);
  const ends = [
    { x: originWall.x1 + dx, y: originWall.y1 + dy },
    { x: originWall.x2 + dx, y: originWall.y2 + dy }
  ];
  let best = null;
  let bestD = tol;
  ends.forEach(end => {
    corners.forEach(c => {
      const d = dist(end.x, end.y, c.x, c.y);
      if (d < bestD) {
        bestD = d;
        best = { dx: dx + (c.x - end.x), dy: dy + (c.y - end.y), x: c.x, y: c.y };
      }
    });
  });
  if (best) {
    state.snapGuides = [{ kind: "corner", x: best.x, y: best.y }];
    return { dx: best.dx, dy: best.dy };
  }
  let ndx = dx;
  let ndy = dy;
  const horizontal = Math.abs(originWall.y1 - originWall.y2) < 0.75;
  const vertical = Math.abs(originWall.x1 - originWall.x2) < 0.75;
  if (horizontal) {
    corners.forEach(c => {
      if (Math.abs(originWall.y1 + ndy - c.y) < tol) ndy = c.y - originWall.y1;
    });
    if (ndy !== dy) state.snapGuides.push({ kind: "align", x1: originWall.x1, y1: originWall.y1 + ndy, x2: originWall.x2, y2: originWall.y1 + ndy });
  }
  if (vertical) {
    corners.forEach(c => {
      if (Math.abs(originWall.x1 + ndx - c.x) < tol) ndx = c.x - originWall.x1;
    });
  }
  return { dx: ndx, dy: ndy };
}

// ========== localStorage Save / Load ==========
function saveRoom() {
  try {
    const data = {
      room: state.room,
      nextId: state.nextId,
      unit: state.unit,
      snap: state.snap,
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
    if (!Array.isArray(state.room.notes)) state.room.notes = [];
    if (typeof data.snap === "boolean") state.snap = data.snap;
    syncSnapButton();
    attachSavedExits();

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
  beginEdit();
  localStorage.removeItem(STORAGE_KEY);
  state.room = { name: "New Room", walls: [], windows: [], obstacles: [], notes: [] };
  state.nextId = 1;
  state.selectedId = null;
  state.selectedType = null;
  state.drawingWall = null;
  document.getElementById("room-title").textContent = "New Room";
  document.getElementById("fab-measure").classList.add("hidden");
  commitEdit();
  scheduleSave();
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

function measuredWindowWidth(win) {
  const readings = (win.width && win.width.readings ? win.width.readings : []).map(r => r.value).filter(v => v > 0);
  if (readings.length) return Math.min.apply(null, readings);
  return 0;
}

function trueWindowWidth(win) {
  return measuredWindowWidth(win) || (win.width && win.width.calculated && win.width.calculated.recommended) || 30;
}

function drawWallHandles(wall) {
  [worldToScreen(wall.x1, wall.y1), worldToScreen(wall.x2, wall.y2)].forEach(p => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 12, 0, Math.PI * 2);
    ctx.fillStyle = "#0f172a";
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#38bdf8";
    ctx.stroke();
  });
}

function fingerTol() {
  return 22 / (state.view.scale || 1);
}

function drawSnapGuides() {
  (state.snapGuides || []).forEach(guide => {
    ctx.save();
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    if (guide.kind === "corner") {
      const p = worldToScreen(guide.x, guide.y);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 16, 0, Math.PI * 2);
      ctx.strokeStyle = "#fbbf24";
      ctx.setLineDash([]);
      ctx.stroke();
    } else {
      const a = worldToScreen(guide.x1, guide.y1);
      const b = worldToScreen(guide.x2, guide.y2);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = guide.kind === "square" ? "#86efac" : "#fbbf24";
      ctx.stroke();
    }
    ctx.restore();
  });
}

function syncSnapButton() {
  const btn = document.getElementById("btn-snap");
  if (!btn) return;
  btn.classList.toggle("snap-on", !!state.snap);
  btn.setAttribute("aria-pressed", state.snap ? "true" : "false");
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
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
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

  drawSnapGuides();

  // Obstacles
  state.room.obstacles.forEach(obs => drawObstacle(obs));

  // Windows
  state.room.windows.forEach(win => drawWindow(win));

  (state.room.notes || []).forEach(note => drawNote(note));
  if (state.drawingNote) drawNote(state.drawingNote, true);

  if (state.selectedType === "wall" && state.selectedId) {
    const selectedWall = state.room.walls.find(w => w.id === state.selectedId);
    if (selectedWall) drawWallHandles(selectedWall);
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
  ctx.strokeStyle = isTemp ? "#94a3b8" : (state.selectedType === "wall" && state.selectedId === wall.id ? "#7dd3fc" : "#e2e8f0");
  ctx.lineWidth = isTemp ? 2 : (state.selectedType === "wall" && state.selectedId === wall.id ? 6 : 4);
  ctx.lineCap = "round";
  ctx.stroke();

  // Endpoints
  ctx.fillStyle = isTemp ? "#94a3b8" : "#38bdf8";
  [p1, p2].forEach(p => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
    ctx.fill();
  });

  // Length label, nearest 1/8 inch
  const len = dist(wall.x1, wall.y1, wall.x2, wall.y2);
  if (len >= 0.5) {
    const mx = (p1.x + p2.x) / 2;
    const my = (p1.y + p2.y) / 2;
    ctx.fillStyle = isTemp ? "#cbd5e1" : "#e2e8f0";
    ctx.font = "12px -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(formatInches(len), mx, my - 10);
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

  const halfW = trueWindowWidth(win) / 2;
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
  const measured = measuredWindowWidth(win);
  if (measured) {
    ctx.font = "11px -apple-system, sans-serif";
    ctx.fillStyle = "#bfdbfe";
    ctx.fillText(formatInches(measured), center.x, center.y + 16);
  }

  // Status badge
  if (incomplete) {
    ctx.font = "10px -apple-system, sans-serif";
    ctx.fillStyle = "#f59e0b";
    ctx.fillText(`${Math.min(widthReadings, heightReadings)}/3`, center.x, center.y + (measured ? 30 : 14));
  }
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
  const hx = wall.x1 + ux * along;
  const hy = wall.y1 + uy * along;
  return {
    hx, hy,
    lx: hx + ux * dir * width,
    ly: hy + uy * dir * width,
    ox: hx - uy * swing * width,
    oy: hy + ux * swing * width,
    ux, uy, width, dir, swing
  };
}

function isSwingDoor(obs) {
  return !!obs && (obs.type === "fire_escape" || obs.type === "door");
}

function drawObstacle(obs) {
  if (isSwingDoor(obs)) {
    drawSwingDoor(obs);
    return;
  }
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

  ctx.fillStyle = "#e2e8f0";
  ctx.font = "11px -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(obs.type.replace("_", " "), 0, size / 2 + 14);
  ctx.restore();
}

function drawSwingDoor(obs) {
  const wall = state.room.walls.find(w => w.id === obs.wallId);
  const selected = state.selectedId === obs.id && state.selectedType === "obstacle";
  const exit = obs.type === "fire_escape";
  const color = exit ? (selected ? "#fecaca" : "#ef4444") : (selected ? "#bfdbfe" : "#3b82f6");
  const label = exit ? "EXIT" : "DOOR";
  ctx.save();
  ctx.lineCap = "round";
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = selected ? 2.5 : 2;

  if (!wall) {
    const p = worldToScreen(obs.x, obs.y);
    const r = inchesToPixels(obs.w || 36);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x, p.y - r);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, -Math.PI / 2, 0, false);
    ctx.stroke();
    ctx.font = "700 11px -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, p.x + r * 0.35, p.y - r * 0.4);
    ctx.restore();
    return;
  }

  const g = exitGeom(obs, wall);
  const hinge = worldToScreen(g.hx, g.hy);
  const latch = worldToScreen(g.lx, g.ly);
  const open = worldToScreen(g.ox, g.oy);

  ctx.strokeStyle = "#0b1220";
  ctx.lineWidth = 8;
  ctx.lineCap = "butt";
  ctx.beginPath();
  ctx.moveTo(hinge.x, hinge.y);
  ctx.lineTo(latch.x, latch.y);
  ctx.stroke();

  ctx.strokeStyle = "#94a3b8";
  ctx.lineWidth = 2;
  const tick = inchesToPixels(4);
  const nx = -g.uy * tick;
  const ny = g.ux * tick;
  for (const pt of [hinge, latch]) {
    ctx.beginPath();
    ctx.moveTo(pt.x - nx, pt.y - ny);
    ctx.lineTo(pt.x + nx, pt.y + ny);
    ctx.stroke();
  }

  ctx.strokeStyle = color;
  ctx.lineWidth = selected ? 2.5 : 2;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(hinge.x, hinge.y);
  ctx.lineTo(open.x, open.y);
  ctx.stroke();
  const radius = Math.max(1, inchesToPixels(g.width));
  const closedAng = Math.atan2(latch.y - hinge.y, latch.x - hinge.x);
  const openAng = Math.atan2(open.y - hinge.y, open.x - hinge.x);
  ctx.beginPath();
  ctx.arc(hinge.x, hinge.y, radius, closedAng, openAng, g.swing < 0);
  ctx.stroke();

  if (selected) {
    ctx.beginPath();
    ctx.arc(latch.x, latch.y, 8, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }

  const mid = closedAng + g.swing * (Math.PI / 4);
  ctx.fillStyle = color;
  ctx.font = "700 11px -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, hinge.x + Math.cos(mid) * (radius + 14), hinge.y + Math.sin(mid) * (radius + 14));
  ctx.restore();
}

function drawNote(note, isTemp) {
  const a = worldToScreen(note.x1, note.y1);
  const b = worldToScreen(note.x2, note.y2);
  const len = dist(note.x1, note.y1, note.x2, note.y2);
  const selected = !isTemp && state.selectedId === note.id && state.selectedType === "note";
  ctx.save();
  ctx.strokeStyle = selected ? "#fef3c7" : "#fbbf24";
  ctx.fillStyle = "#fef3c7";
  ctx.lineWidth = selected ? 3 : 2;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const mag = Math.hypot(dx, dy) || 1;
  const px = -dy / mag * 7;
  const py = dx / mag * 7;
  [a, b].forEach(p => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, selected ? 6 : 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(p.x - px, p.y - py);
    ctx.lineTo(p.x + px, p.y + py);
    ctx.stroke();
  });
  if (len >= 0.5) {
    ctx.font = "12px -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(formatInches(len), (a.x + b.x) / 2, (a.y + b.y) / 2 - 6);
    if (note.text) {
      ctx.textBaseline = "top";
      ctx.fillText(note.text, (a.x + b.x) / 2, (a.y + b.y) / 2 + 6);
    }
  }
  ctx.restore();
}

// ========== Tools & Interaction ==========
document.querySelectorAll(".tool-btn[data-tool]").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tool-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    state.tool = btn.dataset.tool;
    state.drawingWall = null;
    state.drawingNote = null;

    if (state.tool === "obstacle") {
      openObstacleSheet();
    }
    if (state.tool === "note") {
      showToast("Drag across a gap, like fire escape to window");
    }
    draw();
  });
});

// Pointer events (touch + mouse)
let pointers = new Map();
let lastPinchDist = null;
let pinchArmedAt = 0;
const coarsePointer = window.matchMedia("(pointer: coarse)").matches;

function rememberPointer(e) {
  pointers.set(e.pointerId, {
    x: e.clientX,
    y: e.clientY,
    type: e.pointerType || "mouse",
    t: Date.now()
  });
}

function hasTouchPointer() {
  for (const p of pointers.values()) {
    if (p.type === "touch" || p.type === "pen") return true;
  }
  return false;
}

function dropGhostPointers(e) {
  const now = Date.now();
  for (const [id, p] of [...pointers]) {
    if (id === e.pointerId) continue;
    const near = dist(p.x, p.y, e.clientX, e.clientY) < 48;
    const stale = now - p.t > 1000;
    const mouseAndTouch = (p.type === "mouse" && (e.pointerType === "touch" || e.pointerType === "pen"))
      || (e.pointerType === "mouse" && (p.type === "touch" || p.type === "pen"));
    if (near || stale || mouseAndTouch) pointers.delete(id);
  }
}

function pinchGap() {
  const pts = [...pointers.values()];
  if (pts.length < 2) return 0;
  return dist(pts[0].x, pts[0].y, pts[1].x, pts[1].y);
}

function pinchIsReal() {
  return pointers.size >= 2 && pinchGap() >= 56;
}

canvas.addEventListener("pointerdown", onPointerDown);
canvas.addEventListener("pointermove", onPointerMove);
canvas.addEventListener("pointerup", onPointerUp);
canvas.addEventListener("pointercancel", onPointerUp);
canvas.addEventListener("touchstart", (e) => {
  if (e.touches.length === 1 && e.cancelable) e.preventDefault();
}, { passive: false });
canvas.addEventListener("touchend", (e) => {
  if (e.touches.length === 0) {
    pointers.clear();
    lastPinchDist = null;
    pinchArmedAt = 0;
  }
}, { passive: true });
canvas.addEventListener("touchcancel", () => {
  pointers.clear();
  lastPinchDist = null;
  pinchArmedAt = 0;
}, { passive: true });

function onPointerDown(e) {
  if (coarsePointer && e.pointerType === "mouse") return;
  if (e.pointerType === "mouse" && hasTouchPointer()) return;
  const sameFinger = [...pointers.values()].some(p => dist(p.x, p.y, e.clientX, e.clientY) < 48);
  dropGhostPointers(e);
  rememberPointer(e);
  try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* already captured */ }

  if (pinchIsReal()) {
    lastPinchDist = pinchGap();
    pinchArmedAt = Date.now();
    return;
  }
  lastPinchDist = null;
  pinchArmedAt = 0;
  if (sameFinger) return;

  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  const world = screenToWorld(sx, sy);

  if (state.tool === "wall") {
    if (!state.drawingWall) {
      const start = smartSnap(null, world);
      state.drawingWall = { id: uid(), x1: start.x, y1: start.y, x2: start.x, y2: start.y };
      updateHistoryButtons();
    } else {
      const snapped = smartSnap({ x: state.drawingWall.x1, y: state.drawingWall.y1 }, world);
      state.drawingWall.x2 = snapped.x;
      state.drawingWall.y2 = snapped.y;
      beginEdit();
      state.room.walls.push({ ...state.drawingWall });
      commitEdit();
      state.drawingWall = { id: uid(), x1: world.x, y1: world.y, x2: world.x, y2: world.y };
      scheduleSave();
      showToast("Wall added – tap next corner or change tool");
    }
  } else if (state.tool === "note") {
    const start = snapNotePoint(null, world);
    state.drawingNote = { x1: start.x, y1: start.y, x2: start.x, y2: start.y };
  } else if (state.tool === "window") {
    // Find nearest wall
    const wall = findNearestWall(world.x, world.y, 30);
    if (wall) {
      const wallLen = dist(wall.x1, wall.y1, wall.x2, wall.y2);
      const pos = projectPointOnWall(world.x, world.y, wall);
      const newWin = createWindow(wall.id, pos);
      beginEdit();
      state.room.windows.push(newWin);
      commitEdit();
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
      state.exitDrag = hit.handle === "latch" ? "resize" : "slide";
      state.wallDrag = null;
      state.noteDrag = null;
      if (hit.type === "wall") state.wallDrag = startWallDrag(hit, world);
      if (hit.type === "note") state.noteDrag = { id: hit.id, handle: hit.handle, lastX: world.x, lastY: world.y };
      if (hit.type === "window" || hit.type === "obstacle" || hit.type === "wall" || hit.type === "note") beginEdit();
      if (hit.type === "window") {
        updateFab();
      } else {
        document.getElementById("fab-measure").classList.add("hidden");
      }
      updateExitBar();
      updateNoteBar();
      if (hit.type === "wall") showToast("Drag an end to resize, or the wall to move it");
    } else {
      state.selectedId = null;
      state.selectedType = null;
      state.exitDrag = null;
      state.wallDrag = null;
      state.noteDrag = null;
      document.getElementById("fab-measure").classList.add("hidden");
      updateExitBar();
      updateNoteBar();
      // Start pan
      state.view.isPanning = true;
      state.view.lastPan = { x: e.clientX, y: e.clientY };
    }
  }
  draw();
}

function onPointerMove(e) {
  if (coarsePointer && e.pointerType === "mouse") return;
  if (!pointers.has(e.pointerId)) return;
  rememberPointer(e);

  if (pointers.size >= 2 && !pinchIsReal()) {
    const keep = pointers.get(e.pointerId);
    pointers.clear();
    pointers.set(e.pointerId, keep);
    lastPinchDist = null;
    pinchArmedAt = 0;
  }

  if (pinchIsReal()) {
    const gap = pinchGap();
    const armed = Date.now() - pinchArmedAt > 80;
    if (armed && lastPinchDist && Math.abs(gap - lastPinchDist) > 2) {
      const factor = gap / lastPinchDist;
      state.view.scale = Math.min(8, Math.max(0.4, state.view.scale * factor));
    }
    lastPinchDist = gap;
    draw();
    return;
  }

  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  const world = screenToWorld(sx, sy);

  if (state.tool === "wall" && state.drawingWall) {
    const snapped = smartSnap({ x: state.drawingWall.x1, y: state.drawingWall.y1 }, world);
    state.drawingWall.x2 = snapped.x;
    state.drawingWall.y2 = snapped.y;
    draw();
  } else if (state.tool === "note" && state.drawingNote) {
    const snapped = snapNotePoint({ x: state.drawingNote.x1, y: state.drawingNote.y1 }, world);
    state.drawingNote.x2 = snapped.x;
    state.drawingNote.y2 = snapped.y;
    draw();
  } else if (state.tool === "select" && state.wallDrag) {
    applyWallDrag(world);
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
      moveWindow(win, world);
      draw();
    }
  } else if (state.tool === "select" && state.selectedType === "obstacle" && state.selectedId) {
    const obs = state.room.obstacles.find(o => o.id === state.selectedId);
    if (obs && isSwingDoor(obs)) {
      moveFireEscape(obs, world, state.exitDrag || "slide");
      updateExitBar();
      draw();
    } else if (obs) {
      obs.x = world.x;
      obs.y = world.y;
      draw();
    }
  } else if (state.tool === "select" && state.noteDrag) {
    moveNote(world);
    updateNoteBar();
    draw();
  }
}

function onPointerUp(e) {
  pointers.delete(e.pointerId);
  if (!pinchIsReal()) {
    lastPinchDist = null;
    pinchArmedAt = 0;
  }
  state.view.isPanning = false;
  if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
  finishNote();
  commitEdit();
  // Persist position changes after drag
  if (state.selectedType === "window" || state.selectedType === "obstacle" || state.selectedType === "wall" || state.selectedType === "note") {
    scheduleSave();
  }
  state.snapGuides = [];
  state.wallDrag = null;
  state.noteDrag = null;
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

function featurePoints() {
  const pts = [];
  state.room.walls.forEach(w => {
    pts.push({ x: w.x1, y: w.y1 });
    pts.push({ x: w.x2, y: w.y2 });
  });
  state.room.windows.forEach(win => {
    const wall = state.room.walls.find(w => w.id === win.wallId);
    if (!wall) return;
    const len = dist(wall.x1, wall.y1, wall.x2, wall.y2) || 1;
    const t = Math.min(1, Math.max(0, win.positionOnWall / len));
    const cx = wall.x1 + (wall.x2 - wall.x1) * t;
    const cy = wall.y1 + (wall.y2 - wall.y1) * t;
    const ux = (wall.x2 - wall.x1) / len;
    const uy = (wall.y2 - wall.y1) / len;
    const half = trueWindowWidth(win) / 2;
    pts.push({ x: cx, y: cy });
    pts.push({ x: cx - ux * half, y: cy - uy * half });
    pts.push({ x: cx + ux * half, y: cy + uy * half });
  });
  state.room.obstacles.forEach(obs => {
    if (!isSwingDoor(obs) || !obs.wallId) return;
    const wall = state.room.walls.find(w => w.id === obs.wallId);
    if (!wall) return;
    const g = exitGeom(obs, wall);
    pts.push({ x: g.hx, y: g.hy });
    pts.push({ x: g.lx, y: g.ly });
  });
  return pts;
}

function snapNotePoint(origin, raw) {
  if (state.snap) {
    const tol = snapTol();
    let best = null;
    let bestD = tol;
    featurePoints().forEach(p => {
      if (origin && dist(origin.x, origin.y, p.x, p.y) < 1) return;
      const d = dist(raw.x, raw.y, p.x, p.y);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    });
    if (best) {
      state.snapGuides = [{ kind: "corner", x: best.x, y: best.y }];
      return { x: best.x, y: best.y };
    }
  }
  return smartSnap(origin, raw);
}

function hitNote(x, y) {
  const notes = state.room.notes || [];
  const tol = fingerTol();
  for (let i = notes.length - 1; i >= 0; i--) {
    const note = notes[i];
    if (dist(x, y, note.x1, note.y1) < tol) return { id: note.id, type: "note", handle: "end1" };
    if (dist(x, y, note.x2, note.y2) < tol) return { id: note.id, type: "note", handle: "end2" };
    if (distToSegment(x, y, note.x1, note.y1, note.x2, note.y2) < tol * 0.7) {
      return { id: note.id, type: "note", handle: "body" };
    }
  }
  return null;
}

function finishNote() {
  const n = state.drawingNote;
  if (!n) return;
  state.drawingNote = null;
  const len = dist(n.x1, n.y1, n.x2, n.y2);
  if (len < 1) {
    state.snapGuides = [];
    draw();
    showToast("Drag across the gap you want to measure");
    return;
  }
  if (!state.room.notes) state.room.notes = [];
  const note = { id: uid(), x1: n.x1, y1: n.y1, x2: n.x2, y2: n.y2, text: "" };
  beginEdit();
  state.room.notes.push(note);
  commitEdit();
  state.selectedId = note.id;
  state.selectedType = "note";
  state.tool = "select";
  setTool("select");
  updateNoteBar();
  scheduleSave();
  draw();
  const input = document.getElementById("note-text");
  if (input) setTimeout(() => input.focus(), 60);
}

function moveNote(world) {
  const drag = state.noteDrag;
  const note = drag && (state.room.notes || []).find(n => n.id === drag.id);
  if (!note) return;
  if (drag.handle === "end1" || drag.handle === "end2") {
    const origin = drag.handle === "end1" ? { x: note.x2, y: note.y2 } : { x: note.x1, y: note.y1 };
    const p = snapNotePoint(origin, world);
    if (drag.handle === "end1") {
      note.x1 = p.x;
      note.y1 = p.y;
    } else {
      note.x2 = p.x;
      note.y2 = p.y;
    }
    return;
  }
  const dx = world.x - drag.lastX;
  const dy = world.y - drag.lastY;
  note.x1 += dx;
  note.y1 += dy;
  note.x2 += dx;
  note.y2 += dy;
  drag.lastX = world.x;
  drag.lastY = world.y;
}

function updateNoteBar() {
  const bar = document.getElementById("note-bar");
  if (!bar) return;
  const note = state.selectedType === "note" && (state.room.notes || []).find(n => n.id === state.selectedId);
  bar.classList.toggle("hidden", !note);
  if (!note) return;
  const size = document.getElementById("note-size");
  const input = document.getElementById("note-text");
  if (size) size.textContent = formatInches(dist(note.x1, note.y1, note.x2, note.y2));
  if (input && document.activeElement !== input) input.value = note.text || "";
}

function hitTest(x, y) {
  const tol = fingerTol();
  const noteHit = hitNote(x, y);
  if (noteHit) return noteHit;
  for (const obs of state.room.obstacles) {
    if (!isSwingDoor(obs) || !obs.wallId) continue;
    const wall = state.room.walls.find(w => w.id === obs.wallId);
    if (!wall) continue;
    const g = exitGeom(obs, wall);
    if (dist(x, y, g.lx, g.ly) < 14) return { id: obs.id, type: "obstacle", handle: "latch" };
    if (distToSegment(x, y, g.hx, g.hy, g.ox, g.oy) < 12) return { id: obs.id, type: "obstacle", handle: "body" };
    if (dist(x, y, g.hx, g.hy) < 14) return { id: obs.id, type: "obstacle", handle: "body" };
  }
  for (const win of state.room.windows) {
    if (hitWindow(win, x, y)) return { id: win.id, type: "window" };
  }
  let bestEnd = null;
  let bestEndD = tol;
  state.room.walls.forEach(wall => {
    [{ which: "end1", x: wall.x1, y: wall.y1 }, { which: "end2", x: wall.x2, y: wall.y2 }].forEach(end => {
      const d = dist(x, y, end.x, end.y);
      if (d < bestEndD) {
        bestEndD = d;
        bestEnd = { id: wall.id, type: "wall", handle: end.which };
      }
    });
  });
  if (bestEnd) return bestEnd;
  let bestWall = null;
  let bestWallD = tol;
  state.room.walls.forEach(wall => {
    const d = distToSegment(x, y, wall.x1, wall.y1, wall.x2, wall.y2);
    if (d < bestWallD) {
      bestWallD = d;
      bestWall = { id: wall.id, type: "wall", handle: "body" };
    }
  });
  if (bestWall) return bestWall;
  for (const obs of state.room.obstacles) {
    if (dist(x, y, obs.x, obs.y) < 20) {
      return { id: obs.id, type: "obstacle" };
    }
  }
  return null;
}

function hitWindow(win, x, y) {
  const wall = state.room.walls.find(w => w.id === win.wallId);
  if (!wall) return false;
  const len = dist(wall.x1, wall.y1, wall.x2, wall.y2) || 1;
  const t = Math.min(1, Math.max(0, win.positionOnWall / len));
  const cx = wall.x1 + (wall.x2 - wall.x1) * t;
  const cy = wall.y1 + (wall.y2 - wall.y1) * t;
  const along = projectPointOnWall(x, y, wall);
  const centerAlong = t * len;
  const half = trueWindowWidth(win) / 2;
  const off = distToSegment(x, y, wall.x1, wall.y1, wall.x2, wall.y2);
  return Math.abs(along - centerAlong) <= half + fingerTol() && off <= (win.depth || 4) + fingerTol();
}

function moveWindow(win, world) {
  const width = trueWindowWidth(win);
  const height = win.height;
  const depth = win.depth;
  const sill = win.sillHeight;
  const mount = win.mountType;
  const near = findNearestWall(world.x, world.y, 30);
  const wall = near || state.room.walls.find(w => w.id === win.wallId);
  if (!wall) return;
  const len = dist(wall.x1, wall.y1, wall.x2, wall.y2);
  let pos = Math.round(projectPointOnWall(world.x, world.y, wall) * 8) / 8;
  pos = Math.max(0, Math.min(len, pos));
  win.wallId = wall.id;
  win.positionOnWall = pos;
  win.width = win.width;
  win.height = height;
  win.depth = depth;
  win.sillHeight = sill;
  win.mountType = mount;
  if (measuredWindowWidth(win) && Math.abs(trueWindowWidth(win) - width) > 0.001) {
    win.width = win.width;
  }
}

function startWallDrag(hit, world) {
  const wall = state.room.walls.find(w => w.id === hit.id);
  if (!wall) return null;
  if (hit.handle === "body") {
    return {
      mode: "body",
      id: wall.id,
      origin: { id: wall.id, x1: wall.x1, y1: wall.y1, x2: wall.x2, y2: wall.y2 },
      startX: world.x,
      startY: world.y
    };
  }
  const x = hit.handle === "end1" ? wall.x1 : wall.x2;
  const y = hit.handle === "end1" ? wall.y1 : wall.y2;
  const points = [];
  state.room.walls.forEach(w => {
    if (dist(w.x1, w.y1, x, y) <= 2) points.push({ id: w.id, which: "end1" });
    if (dist(w.x2, w.y2, x, y) <= 2) points.push({ id: w.id, which: "end2" });
  });
  return { mode: "end", id: wall.id, which: hit.handle, points, anchors: captureAnchors() };
}

function applyWallDrag(world) {
  const drag = state.wallDrag;
  if (!drag) return;
  if (drag.mode === "body") {
    const wall = state.room.walls.find(w => w.id === drag.id);
    if (!wall) return;
    const shift = snapTranslation(drag.origin, world.x - drag.startX, world.y - drag.startY);
    wall.x1 = drag.origin.x1 + shift.dx;
    wall.y1 = drag.origin.y1 + shift.dy;
    wall.x2 = drag.origin.x2 + shift.dx;
    wall.y2 = drag.origin.y2 + shift.dy;
    return;
  }
  const wall = state.room.walls.find(w => w.id === drag.id);
  if (!wall) return;
  const other = drag.which === "end1" ? { x: wall.x2, y: wall.y2 } : { x: wall.x1, y: wall.y1 };
  let pt = smartSnap(other, world, drag.points.map(p => p.id));
  if (dist(other.x, other.y, pt.x, pt.y) < 1) {
    const vx = world.x - other.x || 1;
    const vy = world.y - other.y || 0;
    const mag = Math.hypot(vx, vy) || 1;
    pt = { x: other.x + vx / mag, y: other.y + vy / mag };
  }
  drag.points.forEach(p => {
    const w = state.room.walls.find(item => item.id === p.id);
    if (!w) return;
    if (p.which === "end1") {
      w.x1 = pt.x;
      w.y1 = pt.y;
    } else {
      w.x2 = pt.x;
      w.y2 = pt.y;
    }
  });
  reanchor(drag.anchors);
}

function captureAnchors() {
  const anchors = [];
  state.room.windows.forEach(win => {
    const wall = state.room.walls.find(w => w.id === win.wallId);
    if (!wall) return;
    const len = dist(wall.x1, wall.y1, wall.x2, wall.y2) || 1;
    const t = Math.min(1, Math.max(0, win.positionOnWall / len));
    anchors.push({
      kind: "window",
      id: win.id,
      x: wall.x1 + (wall.x2 - wall.x1) * t,
      y: wall.y1 + (wall.y2 - wall.y1) * t
    });
  });
  state.room.obstacles.forEach(obs => {
    if (!isSwingDoor(obs) || !obs.wallId) return;
    const wall = state.room.walls.find(w => w.id === obs.wallId);
    if (!wall) return;
    const frame = wallFrame(wall);
    anchors.push({
      kind: "exit",
      id: obs.id,
      x: wall.x1 + frame.ux * (obs.along || 0),
      y: wall.y1 + frame.uy * (obs.along || 0)
    });
  });
  return anchors;
}

function reanchor(anchors) {
  (anchors || []).forEach(a => {
    if (a.kind === "window") {
      const win = state.room.windows.find(w => w.id === a.id);
      const wall = win && state.room.walls.find(w => w.id === win.wallId);
      if (!win || !wall) return;
      const before = measuredWindowWidth(win);
      const len = dist(wall.x1, wall.y1, wall.x2, wall.y2);
      const pos = Math.max(0, Math.min(len, projectPointOnWall(a.x, a.y, wall)));
      win.positionOnWall = pos;
      if (measuredWindowWidth(win) !== before) win.width = win.width;
    } else {
      const obs = state.room.obstacles.find(o => o.id === a.id);
      const wall = obs && state.room.walls.find(w => w.id === obs.wallId);
      if (!obs || !wall) return;
      const width = obs.w;
      const frame = wallFrame(wall);
      const len = frame.len;
      obs.along = Math.max(0, Math.min(len, projectPointOnWall(a.x, a.y, wall)));
      obs.w = width;
      obs.h = width;
      obs.x = wall.x1 + frame.ux * obs.along;
      obs.y = wall.y1 + frame.uy * obs.along;
    }
  });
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
document.getElementById("btn-snap").addEventListener("click", () => {
  state.snap = !state.snap;
  state.snapGuides = [];
  syncSnapButton();
  scheduleSave();
  draw();
  showToast(state.snap ? "Snap on: corners, square, and 45°" : "Snap off");
});
syncSnapButton();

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
    if (input) input.value = r.value ? formatEntry(r.value) : "";
  });
  win.height.readings.forEach((r, i) => {
    const input = document.querySelector(`#height-readings input[data-seq="${i + 1}"]`);
    if (input) input.value = r.value ? formatEntry(r.value) : "";
  });

  document.getElementById("depth-input").value = win.depth ? formatEntry(win.depth) : "";
  document.getElementById("sill-input").value = win.sillHeight ? formatEntry(win.sillHeight) : "";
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
  beginEdit();

  document.querySelectorAll("#width-readings input").forEach(input => {
    const seq = parseInt(input.dataset.seq, 10);
    const val = parseLength(input.value);
    const reading = win.width.readings.find(r => r.sequence === seq);
    if (reading) reading.value = isNaN(val) ? 0 : val;
  });
  document.querySelectorAll("#height-readings input").forEach(input => {
    const seq = parseInt(input.dataset.seq, 10);
    const val = parseLength(input.value);
    const reading = win.height.readings.find(r => r.sequence === seq);
    if (reading) reading.value = isNaN(val) ? 0 : val;
  });

  const depth = parseLength(document.getElementById("depth-input").value);
  const sill = parseLength(document.getElementById("sill-input").value);
  win.depth = isNaN(depth) ? 4 : depth;
  win.sillHeight = isNaN(sill) ? 0 : sill;
  win.mountType = document.getElementById("mount-select").value;

  // Recalculate
  calcGroup(win.width);
  calcGroup(win.height);
  commitEdit();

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
  const values = Array.from(inputs).map(i => parseLength(i.value)).filter(v => !isNaN(v) && v > 0);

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
  minEl.textContent = formatInches(min);
  maxEl.textContent = formatInches(max);
  avgEl.textContent = formatInches(avg);
  recEl.textContent = formatInches(min);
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
      <input type="text" inputmode="text" placeholder="0" data-group="${group}" data-seq="${count}" />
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
    if (type === "fire_escape" || type === "door") {
      const wall = findNearestWall(cx, cy, 100000);
      if (!wall) {
        sheetObstacle.classList.remove("open");
        setTool("select");
        showToast(type === "door" ? "Draw a wall first, then add the door" : "Draw a wall first, then add the fire escape");
        return;
      }
      snapExitToWall(obs, wall, cx, cy, 36);
    }
    beginEdit();
    state.room.obstacles.push(obs);
    commitEdit();
    state.selectedId = obs.id;
    state.selectedType = "obstacle";
    sheetObstacle.classList.remove("open");
    setTool("select");
    updateExitBar();
    scheduleSave();
    draw();
    showToast(type === "fire_escape" ? "Fire escape snapped to the wall" : type === "door" ? "Door snapped to the wall" : type.replace("_", " ") + " added – drag to position");
  });
});

function snapExitToWall(obs, wall, px, py, width) {
  const frame = wallFrame(wall);
  const len = frame.len;
  let along = projectPointOnWall(px, py, wall);
  let dir = len - along >= along ? 1 : -1;
  let avail = dir === 1 ? len - along : along;
  if (avail < 18) {
    dir = dir === 1 ? -1 : 1;
    avail = dir === 1 ? len - along : along;
  }
  const w = Math.min(width || obs.w || 36, Math.max(avail, 0));
  if (avail < 18) {
    obs.wallId = wall.id;
    obs.along = Math.min(len, Math.max(0, along));
    obs.w = Math.max(18, len);
    obs.dir = 1;
  } else {
    if (dir === 1) along = Math.min(along, len - w);
    else along = Math.max(along, w);
    obs.wallId = wall.id;
    obs.along = along;
    obs.w = Math.max(18, w);
    obs.dir = dir;
  }
  const hx = wall.x1 + frame.ux * obs.along;
  const hy = wall.y1 + frame.uy * obs.along;
  const cross = frame.ux * (py - hy) - frame.uy * (px - hx);
  obs.swing = cross >= 0 ? 1 : -1;
  obs.x = hx;
  obs.y = hy;
  obs.h = obs.w;
}

function moveFireEscape(obs, world, mode) {
  const near = findNearestWall(world.x, world.y, 80);
  const wall = (mode === "slide" && near) || state.room.walls.find(w => w.id === obs.wallId) || near;
  if (!wall) return;
  const frame = wallFrame(wall);
  const len = frame.len;
  const finger = projectPointOnWall(world.x, world.y, wall);
  if (mode === "resize" && obs.wallId === wall.id) {
    let dir = finger >= obs.along ? 1 : -1;
    let avail = dir === 1 ? len - obs.along : obs.along;
    if (avail < 18) {
      dir = dir === 1 ? -1 : 1;
      avail = dir === 1 ? len - obs.along : obs.along;
    }
    if (avail < 18) return;
    const want = Math.max(18, Math.abs(finger - obs.along));
    obs.dir = dir;
    obs.w = Math.min(avail, Math.round(want));
  } else {
    obs.wallId = wall.id;
    const width = Math.min(obs.w || 36, len);
    let dir = obs.dir === -1 ? -1 : 1;
    let along = finger;
    const avail = dir === 1 ? len - along : along;
    if (avail < width) dir = dir === 1 ? -1 : 1;
    if (dir === 1) along = Math.max(0, Math.min(along, len - width));
    else along = Math.max(width, Math.min(along, len));
    obs.dir = dir;
    obs.along = along;
    obs.w = Math.min(width, dir === 1 ? len - along : along);
  }
  obs.x = wall.x1 + frame.ux * obs.along;
  obs.y = wall.y1 + frame.uy * obs.along;
  obs.h = obs.w;
}

function selectedExit() {
  if (state.selectedType !== "obstacle") return null;
  const obs = state.room.obstacles.find(o => o.id === state.selectedId);
  return obs && isSwingDoor(obs) ? obs : null;
}

function updateExitBar() {
  const bar = document.getElementById("exit-bar");
  if (!bar) return;
  const obs = selectedExit();
  bar.classList.toggle("hidden", !obs);
  bar.classList.toggle("is-door", !!(obs && obs.type === "door"));
  const label = document.getElementById("exit-size");
  if (obs && label) label.textContent = formatInches(obs.w || 36);
}

function changeExitWidth(delta) {
  const obs = selectedExit();
  const wall = obs && state.room.walls.find(w => w.id === obs.wallId);
  if (!obs || !wall) return;
  const len = dist(wall.x1, wall.y1, wall.x2, wall.y2);
  const avail = (obs.dir === -1 ? -1 : 1) === 1 ? len - (obs.along || 0) : obs.along || 0;
  const next = Math.round(Math.min(avail, Math.max(18, (obs.w || 36) + delta)));
  if (next === Math.round(obs.w || 36)) return;
  beginEdit();
  obs.w = next;
  obs.h = next;
  commitEdit();
  scheduleSave();
  updateExitBar();
  draw();
}

function flipExitSwing() {
  const obs = selectedExit();
  if (!obs) return;
  beginEdit();
  obs.swing = obs.swing === -1 ? 1 : -1;
  commitEdit();
  scheduleSave();
  draw();
}

function flipExitHinge() {
  const obs = selectedExit();
  if (!obs) return;
  beginEdit();
  const dir = obs.dir === -1 ? -1 : 1;
  obs.along = (obs.along || 0) + dir * (obs.w || 36);
  obs.dir = dir === 1 ? -1 : 1;
  const wall = state.room.walls.find(w => w.id === obs.wallId);
  if (wall) {
    const frame = wallFrame(wall);
    obs.x = wall.x1 + frame.ux * obs.along;
    obs.y = wall.y1 + frame.uy * obs.along;
  }
  commitEdit();
  scheduleSave();
  draw();
}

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
      el.textContent = state.unit === "mm" ? "mm" : state.unit === "ft" ? "ft-in" : "in";
    });
    if (document.getElementById("sheet-measure").classList.contains("open")) {
      recalcGroup("width");
      recalcGroup("height");
    }
    updateExitBar();
    scheduleSave();
    draw();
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

function attachSavedExits() {
  if (!state.room || !state.room.obstacles) return;
  state.room.obstacles.forEach(obs => {
    if (!isSwingDoor(obs)) return;
    const wall = state.room.walls.find(w => w.id === obs.wallId) || findNearestWall(obs.x, obs.y, 100000);
    if (!wall) return;
    if (!obs.wallId) snapExitToWall(obs, wall, obs.x, obs.y, obs.w || 36);
  });
}

document.getElementById("exit-narrow")?.addEventListener("click", () => changeExitWidth(-1));
document.getElementById("exit-wide")?.addEventListener("click", () => changeExitWidth(1));
document.getElementById("exit-swing")?.addEventListener("click", flipExitSwing);
document.getElementById("exit-hinge")?.addEventListener("click", flipExitHinge);
const noteInput = document.getElementById("note-text");
if (noteInput) {
  noteInput.addEventListener("focus", () => beginEdit());
  noteInput.addEventListener("input", () => {
    const note = state.selectedType === "note" && (state.room.notes || []).find(n => n.id === state.selectedId);
    if (!note) return;
    note.text = noteInput.value;
    scheduleSave();
    draw();
  });
  noteInput.addEventListener("blur", () => commitEdit());
}
function bindHistory(selector, fn) {
  document.querySelectorAll(selector).forEach((el) => {
    let lock = 0;
    const fire = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const now = Date.now();
      if (now - lock < 400) return;
      lock = now;
      fn();
    };
    el.addEventListener("pointerup", fire);
    el.addEventListener("click", fire);
  });
}
bindHistory(".js-undo", undo);
bindHistory(".js-redo", redo);
document.addEventListener("keydown", (e) => {
  const tag = e.target && e.target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
  if (!(e.metaKey || e.ctrlKey)) return;
  const key = e.key.toLowerCase();
  if (key === "z") {
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
  } else if (key === "y") {
    e.preventDefault();
    redo();
  }
});
updateHistoryButtons();
