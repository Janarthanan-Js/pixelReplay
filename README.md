# PixelReplay — 16×16 Pixel Art Studio

A browser-based 16×16 pixel art editor built using **Vanilla HTML, CSS, and JavaScript**. PixelReplay features an interactive DOM-based grid, click-and-drag painting, branching Undo/Redo history, animated time-lapse replay, and automatic localStorage persistence.

Built for **Script Wars 2026 — TASK_02: PIXEL_REPLAY.JS**.

## Live Demo

**Live Website:** [Add your deployed URL here]

## Screenshots

### PixelReplay Studio

![PixelReplay Main Interface](screenshots/pixelreplay-main.png)

### Time-Lapse Replay

![PixelReplay Replay Mode](screenshots/pixelreplay-replay.png)

> Replace these image paths with your actual screenshots. You can also include a short screen recording demonstrating the painting, Undo/Redo, and Replay features.

## Features

### 1. Interactive 16×16 Pixel Grid
- Creates 256 interactive cells using JavaScript and CSS Grid.
- Uses a single parent grid event handler instead of attaching individual listeners to every cell.
- Supports click and continuous click-and-drag painting.
- Uses Pointer Events for mouse and pointer tracking.
- Handles pointer release outside the grid.

### 2. Drawing Tools
- **Pen:** Paint cells using the selected color.
- **Eraser:** Restore cells to the default background color.
- **Paint Bucket:** Flood-fill connected cells with the selected color.

### 3. Color Selection
- Includes a predefined palette with 10 color swatches.
- Supports custom colors using the native HTML color picker.
- Visually indicates the currently selected color.

### 4. Undo and Redo
- Supports Undo and Redo buttons.
- Supports keyboard shortcuts:
  - `Ctrl + Z` — Undo
  - `Ctrl + Y` — Redo
  - `Ctrl + Shift + Z` — Redo
- Groups an entire drag stroke into one history action.
- Clears the redo history whenever a new edit is committed after undoing.

### 5. Time-Lapse Replay
- Replays the recorded artwork from a blank grid.
- Animates individual cell changes in chronological order.
- Supports three playback speeds:
  - 1×
  - 2×
  - 4×
- Disables editing during playback.
- Provides Stop functionality to cancel playback and restore the actual artwork.
- Speed changes during playback apply to the next replay.

### 6. Clear Board
- Clears the entire pixel grid.
- Records the previous artwork so the Clear operation can be undone.
- Safely stops an active replay before clearing the board.

### 7. Auto-Save and Persistence
- Automatically saves artwork and history to browser `localStorage`.
- Restores the saved artwork after refreshing the page.
- Preserves Undo/Redo history across reloads.

### 8. Export PNG
- Exports the completed pixel artwork as a PNG image.
- Uses an offscreen HTML Canvas only for image export.
- The actual drawing editor remains entirely DOM-based.

## Technologies Used

| Technology | Purpose |
|---|---|
| HTML5 | Semantic structure and toolbar controls |
| CSS3 | Grid layout, styling, and responsive design |
| Vanilla JavaScript | Drawing logic and application functionality |
| CSS Grid | 16×16 pixel grid |
| Pointer Events | Click-and-drag painting |
| JavaScript Arrays and Sets | Board state and history management |
| setTimeout | Animated replay |
| localStorage | Persistent artwork and history |
| Canvas API | PNG export only |

No external frameworks or drawing libraries are used.

## Project Structure

```text
PixelReplay/
│
├── index.html
├── styles.css
├── script.js
├── README.md
│
└── screenshots/
    ├── pixelreplay-main.png
    └── pixelreplay-replay.png
```

## How to Run

No installation, build tools, or external dependencies are required.

1. Clone or download the repository.
2. Open the project folder.
3. Open `index.html` in a modern web browser.

Alternatively, use PowerShell from the project directory:

```powershell
start .\index.html
```

## Implementation Details

### 1. Board State

The application maintains a flat JavaScript array containing 256 color values.

```js
const board = Array(256).fill("#f4f1ec");
```

Each index represents one cell in row-major order.

The `paintCell(index, color)` function updates both the board array and the corresponding DOM element.

### 2. Action Data Structure

Every committed edit is represented by an action object.

**Stroke action:**

```js
{
  type: "stroke",
  changes: [
    {
      index: 22,
      before: "#f4f1ec",
      after: "#4f8cff"
    }
  ]
}
```

**Flood-fill action:**

```js
{
  type: "fill",
  changes: [
    {
      index: 23,
      before: "#f4f1ec",
      after: "#4f8cff"
    }
  ]
}
```

**Clear action:**

```js
{
  type: "clear",
  changes: [],
  prevBoard: ["#f4f1ec", "..."]
}
```

### 3. Undo, Redo, and Replay History

The application maintains three separate history structures:

- `undoStack` — stores actions that can currently be undone.
- `redoStack` — stores actions that have been undone and can be restored.
- `actionLog` — stores the active artwork timeline used by Replay.

When a new action is committed, `pushAction()` adds it to the undo stack and action log and clears the redo stack.

Undo removes the latest action from the active timeline and moves it to the redo stack.

Redo restores the action to the undo stack and active timeline.

This keeps the replay history consistent with the current artwork.

## README Questions and Answers

### Question 01: When I drag across 5 cells in one go, what exact data are you pushing to undoStack? And if my mouse moves over the same cell twice during that drag, how do you make sure you don't overwrite its original color?

**Answer:**

The application records one `stroke` action for the entire drag operation instead of creating a separate history entry for every cell.

When a new stroke begins, `beginStroke()` creates an action object containing a `changes` array and a `changedSet`.

```js
function beginStroke() {
  currentStroke = {
    type: "stroke",
    changes: [],
    changedSet: new Set()
  };

  strokeHadChanges = false;
}
```

As the pointer moves over the grid, `applyPaintToCell(index)` records each modified cell with its index, original color, and new color.

For example, painting five cells creates one action containing five changes:

```js
{
  type: "stroke",
  changes: [
    { index: 22, before: "#f4f1ec", after: "#4f8cff" },
    { index: 23, before: "#f4f1ec", after: "#4f8cff" },
    { index: 24, before: "#f4f1ec", after: "#4f8cff" },
    { index: 25, before: "#f4f1ec", after: "#4f8cff" },
    { index: 26, before: "#f4f1ec", after: "#4f8cff" }
  ]
}
```

The `changedSet` prevents the same cell from being recorded more than once during the same stroke.

```js
if (currentStroke.changedSet.has(index)) return;
```

Before recording a change, the function checks whether the cell has already been visited. If it has, the operation is skipped.

This preserves the original `before` color and prevents duplicate entries.

When the pointer is released, `commitStroke()` pushes the entire stroke into the history using `pushAction()`.

Therefore, a single Undo operation can restore all five cells to their original colors.

### Question 02: For the replay feature, are you reading from undoStack or a separate log? Show me what happens in your code if I change the speed or hit Clear Board while a replay is running.

**Answer:**

The Replay feature reads from a separate `actionLog`, rather than directly iterating over `undoStack`.

The three structures have different responsibilities:

```js
const undoStack = [];
const redoStack = [];
const actionLog = [];
```

The `actionLog` contains the active artwork history used to reconstruct the drawing in chronological order.

New actions are recorded using:

```js
function pushAction(action) {
  undoStack.push(action);
  actionLog.push(action);
  redoStack.length = 0;

  updateHistoryUI();
  scheduleSave();
}
```

When an action is undone, it is removed from the active timeline. When redone, it is added back.

#### Changing Replay Speed

The application supports 1×, 2×, and 4× playback speeds.

When a speed button is selected during an active replay, the selected speed is updated, but the currently scheduled replay is not restarted.

The interface displays `(next)` to indicate that the new speed will apply to the next replay.

This avoids interrupting the current animation or unexpectedly restarting it.

#### Clearing the Board During Replay

If Clear Board is selected while replay is running, the application first stops the replay.

The `clearBoard()` function calls:

```js
if (isReplaying) {
  stopReplay({ restoreBoard: true });
}
```

The `stopReplay()` function:

1. Invalidates pending replay callbacks using `replayToken`.
2. Cancels scheduled timers using `clearReplayTimers()`.
3. Unlocks the editing controls.
4. Restores the actual artwork using `rebuildBoardFromUndoStack()`.

After the replay is stopped, the clear operation records the previous board and clears the grid.

As a result, the board becomes empty, but the previous artwork can still be recovered using Undo.

## Additional Implementation Notes

- The editor uses DOM elements rather than an HTML Canvas drawing surface.
- Pointer capture and a window-level `pointerup` handler help ensure strokes finish correctly when the pointer leaves the grid.
- Flood Fill records its modified cells as one history action.
- During replay, flood-filled cells are animated individually.
- If localStorage is unavailable, the application can still be used during the current browser session.
- The application uses no external UI frameworks or drawing libraries.

## Future Improvements

- Add additional drawing tools and brush sizes.
- Support importing existing pixel art.
- Add more export formats.
- Introduce customizable grid dimensions.

## Author

**Janarthanan JS**

Built with Vanilla HTML, CSS, and JavaScript for Script Wars 2026.

---

**Project:** TASK_02 — PIXEL_REPLAY.JS  
**Category:** EASY  
**Points:** 100