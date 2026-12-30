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
  exitDrag: null,
  drawingWall: null, // temporary while drawing
  nextId: 1,
  unit: "in"
};

// The rest of the file is uploaded in the following commit if this call is truncated.
function drawFireEscape(){ throw new Error('incomplete upload'); }
