# MeasurePro

Mobile-first room & window measurement prototype for drapery and blinds.

Works well on **iPhone and iPad** (Safari).  
Built as a simple Node.js + Express app so you can run it locally and open it on your devices.

---

## Quick Start

```bash
# 1. Go into the project folder
cd measurepro

# 2. Install dependencies
npm install

# 3. Start the server
npm start
```

Then open one of the URLs shown in the terminal:

- `http://localhost:3000` → on your computer
- `http://YOUR-LAN-IP:3000` → on your iPhone or iPad (must be on the same Wi-Fi)

### Add to Home Screen (iOS)

1. Open the Network URL in Safari on your iPhone/iPad  
2. Tap the Share button  
3. Choose **Add to Home Screen**  
4. It will launch full-screen like a native app

---

## Project Structure

```
measurepro/
├── package.json
├── server.js               ← Express server
├── public/
│   ├── index.html          ← Main page
│   ├── styles.css          ← Mobile-first styles
│   └── app.js              ← Room Editor logic + data model
└── README.md
```

---

## Current Features (v0.1)

- Draw walls by tapping corners
- Place windows on walls and drag them along the wall
- Multi-measurement form (minimum 3 readings for Width & Height)
- Live Min / Max / Average / Recommended values
- Visual warning (orange dashed) when a window still needs measurements
- Add obstacles (Door, Pillar, Stage, Table, Fire Escape, etc.)
- Pinch-to-zoom + pan
- Bottom toolbar + bottom sheets optimized for thumbs
- Inches as default unit

---

## Development

```bash
# Auto-restart on file changes (Node 18+)
npm run dev
```

Edit files in `public/` and refresh the browser.

---

## Next Steps You Can Build

- Save / load jobs (localStorage or a real database)
- PDF report generation
- Photo attachments
- Undo / redo stack
- Better wall closing & snapping
- Export measurements as CSV/JSON
- Pair with Bluetooth laser measures

---

## Requirements

- Node.js 18 or newer
- Modern browser (Safari on iOS 15+ recommended)
