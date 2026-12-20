/**
 * PixelReplay — 16x16 Pixel Art Studio
 * Vanilla JS: DOM grid + event delegation + undo/redo + time-lapse replay + localStorage
 */
(() => {
  "use strict";

  // ------------------------------------------------------------
  // Constants & DOM
  // ------------------------------------------------------------
  const GRID_SIZE = 16;
  const TOTAL_CELLS = GRID_SIZE * GRID_SIZE;
  const DEFAULT_COLOR = "#4f8cff";
  const BG_COLOR = "#f4f1ec"; // empty cell color
  const STORAGE_KEY = "pixelreplay_v1";

  const grid = document.getElementById("pixelGrid");
  const gridWrap = document.getElementById("gridWrap");
  const paletteEl = document.getElementById("palette");
  const colorPicker = document.getElementById("colorPicker");
  const pickerSwatch = document.getElementById("pickerSwatch");
  const colorValueEl = document.getElementById("colorValue");
  const penToolBtn = document.getElementById("penTool");
  const eraserToolBtn = document.getElementById("eraserTool");
  const fillToolBtn = document.getElementById("fillTool");
  const undoBtn = document.getElementById("undoBtn");
  const redoBtn = document.getElementById("redoBtn");
  const replayBtn = document.getElementById("replayBtn");
  const stopReplayBtn = document.getElementById("stopReplayBtn");
  const clearBtn = document.getElementById("clearBtn");
  const exportBtn = document.getElementById("exportBtn");
  const speedControls = document.getElementById("speedControls");
  const statusPill = document.getElementById("statusPill");
  const statusText = document.getElementById("statusText");
  const coordReadout = document.getElementById("coordReadout");
  const paintCountEl = document.getElementById("paintCount");
  const historyHint = document.getElementById("historyHint");
  const saveDot = document.getElementById("saveDot");
  const saveText = document.getElementById("saveText");
  const replayOverlay = document.getElementById("replayOverlay");
  const replayBadgeText = document.getElementById("replayBadgeText");
  const canvasSub = document.getElementById("canvasSub");

  // ------------------------------------------------------------
  // State
  // ------------------------------------------------------------
  /** @type {string[]} */
  let board = new Array(TOTAL_CELLS).fill(BG_COLOR);
  /** @type {HTMLElement[]} */
  const cells = [];

  let currentColor = DEFAULT_COLOR;
  let currentTool = "pen"; // 'pen' | 'eraser' | 'fill'
  let replaySpeed = 2; // 1 | 2 | 4

  // Undo/redo stacks store actions.
  // Action shape:
  // { type: 'stroke'|'fill'|'clear', changes: [{index, before, after}], prevBoard?: string[] }
  const undoStack = [];
  const redoStack = [];

  // Action log for replay (chronological). We keep it in sync with the undo stack
  // so replay shows the current artwork timeline (actions that were undone are removed).
  const actionLog = [];

  // Pointer/drag state
  let isPointerDown = false;
  let activePointerId = null;
  let currentStroke = null; // { type:'stroke', changes:[], changedSet: Set<number> }
  let strokeHadChanges = false;

  // Replay state
  let isReplaying = false;
  let replayToken = 0; // increment to cancel running replay
  let replayTimers = [];

  // Save debounce
  let saveTimer = null;

  // ------------------------------------------------------------
  // Utilities
  // ------------------------------------------------------------
  function normalizeHex(color) {
    if (typeof color !== "string") return BG_COLOR;
    const c = color.trim().toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(c)) return c;
    if (/^#[0-9a-f]{3}$/.test(c)) {
      return "#" + c[1] + c[1] + c[2] + c[2] + c[3] + c[3];
    }
    return c;
  }

  function indexFromCoords(row, col) {
    return row * GRID_SIZE + col;
  }

  function coordsFromIndex(index) {
    return { row: Math.floor(index / GRID_SIZE), col: index % GRID_SIZE };
  }

  function getCellFromEventTarget(target) {
    if (!(target instanceof Element)) return null;
    const cell = target.closest(".cell");
    if (!cell || !grid.contains(cell)) return null;
    return cell;
  }

  function getCellFromPointerEvent(event) {
    // With pointer capture, event.target may be the grid container.
    // elementFromPoint gives the actual cell under the pointer.
    let el = null;
    if (typeof document.elementFromPoint === "function") {
      el = document.elementFromPoint(event.clientX, event.clientY);
    }
    if (!(el instanceof Element)) {
      el = event.target instanceof Element ? event.target : null;
    }
    if (!(el instanceof Element)) return null;
    const cell = el.closest(".cell");
    if (!cell || !grid.contains(cell)) return null;
    return cell;
  }

  function getCellIndex(cell) {
    const raw = cell.getAttribute("data-index");
    const idx = Number(raw);
    return Number.isInteger(idx) && idx >= 0 && idx < TOTAL_CELLS ? idx : -1;
  }

  function setStatus(text, mode) {
    statusText.textContent = text;
    statusPill.classList.toggle("is-replaying", mode === "replay");
    statusPill.classList.toggle("is-drawing", mode === "drawing");
  }

  function updateHistoryUI() {
    undoBtn.disabled = undoStack.length === 0 || isReplaying;
    redoBtn.disabled = redoStack.length === 0 || isReplaying;
    historyHint.textContent = undoStack.length + " undo · " + redoStack.length + " redo";
    const strokes = actionLog.filter((a) => a.type !== "clear").length;
    paintCountEl.textContent = strokes + (strokes === 1 ? " action recorded" : " actions recorded");
  }

  function updateColorUI(color) {
    const normalized = normalizeHex(color);
    currentColor = normalized;
    pickerSwatch.style.background = normalized;
    colorValueEl.textContent = normalized.toUpperCase();
    // sync picker (it only accepts #rrggbb)
    if (/^#[0-9a-f]{6}$/.test(normalized)) {
      colorPicker.value = normalized;
    }
    // sync palette selection
    const swatches = paletteEl.querySelectorAll(".swatch");
    swatches.forEach((btn) => {
      const swatchColor = normalizeHex(btn.getAttribute("data-color") || "");
      const match = swatchColor === normalized;
      btn.classList.toggle("selected", match);
      btn.setAttribute("aria-pressed", String(match));
    });
  }

  function setTool(tool) {
    currentTool = tool;
    const map = { pen: penToolBtn, eraser: eraserToolBtn, fill: fillToolBtn };
    Object.keys(map).forEach((key) => {
      const btn = map[key];
      const active = key === tool;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    });
    if (tool === "eraser") {
      canvasSub.textContent = "Eraser active — click or drag to erase";
    } else if (tool === "fill") {
      canvasSub.textContent = "Paint bucket — click a cell to fill a region";
    } else {
      canvasSub.textContent = "Click or drag to paint";
    }
  }

  function flashSave(message) {
    saveText.textContent = message || "Auto-saved locally";
    saveDot.classList.add("saved");
    window.setTimeout(() => saveDot.classList.remove("saved"), 350);
  }

  function scheduleSave() {
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      saveToLocalStorage();
      flashSave("Auto-saved locally");
    }, 250);
  }

  function saveToLocalStorage() {
    try {
      const payload = {
        version: 1,
        gridSize: GRID_SIZE,
        board: board,
        actionLog: actionLog,
        undoStack: undoStack,
        redoStack: redoStack,
        currentColor: currentColor,
        currentTool: currentTool,
        replaySpeed: replaySpeed
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (err) {
      // localStorage may be unavailable/full; fail silently but keep app usable
      saveText.textContent = "Save unavailable";
    }
  }

  function isValidColor(value) {
    return typeof value === "string" && /^#[0-9a-f]{6}$/.test(normalizeHex(value));
  }

  function sanitizeChange(change) {
    if (!change || typeof change !== "object") return null;
    const index = Number(change.index);
    if (!Number.isInteger(index) || index < 0 || index >= TOTAL_CELLS) return null;
    if (typeof change.before !== "string" || typeof change.after !== "string") return null;
    const before = normalizeHex(change.before);
    const after = normalizeHex(change.after);
    if (!isValidColor(before) || !isValidColor(after)) return null;
    return { index: index, before: before, after: after };
  }

  function sanitizeAction(action) {
    if (!action || typeof action !== "object") return null;
    const type = action.type;
    if (type !== "stroke" && type !== "fill" && type !== "clear") return null;

    if (type === "clear") {
      if (!Array.isArray(action.prevBoard) || action.prevBoard.length !== TOTAL_CELLS) return null;
      const prevBoard = action.prevBoard.map((c) => {
        if (typeof c !== "string") return null;
        const n = normalizeHex(c);
        return isValidColor(n) ? n : null;
      });
      if (prevBoard.some((c) => c === null)) return null;
      return { type: "clear", changes: [], prevBoard: prevBoard };
    }

    if (!Array.isArray(action.changes)) return null;
    const changes = [];
    for (const raw of action.changes) {
      const clean = sanitizeChange(raw);
      if (clean) changes.push(clean);
    }
    // Keep valid stroke/fill actions even if empty changes were dropped? No: drop empty.
    if (changes.length === 0) return null;
    return { type: type, changes: changes };
  }

  function sanitizeActionList(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const item of list) {
      const clean = sanitizeAction(item);
      if (clean) out.push(clean);
    }
    return out;
  }

  function loadFromLocalStorage() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return false;
      const data = JSON.parse(raw);
      if (!data || data.version !== 1 || !Array.isArray(data.board) || data.board.length !== TOTAL_CELLS) {
        return false;
      }

      const nextBoard = data.board.map((c) => {
        if (typeof c !== "string") return BG_COLOR;
        const n = normalizeHex(c);
        return isValidColor(n) ? n : BG_COLOR;
      });

      // Restore history with validation. Undo stack represents currently applied actions.
      let safeUndo = sanitizeActionList(data.undoStack);
      const safeRedo = sanitizeActionList(data.redoStack);
      // Legacy fallback: older saves may not have undoStack but do have actionLog.
      if (safeUndo.length === 0 && Array.isArray(data.actionLog) && !Array.isArray(data.undoStack)) {
        safeUndo = sanitizeActionList(data.actionLog);
      }

      board = nextBoard;
      undoStack.length = 0;
      redoStack.length = 0;
      actionLog.length = 0;
      safeUndo.forEach((a) => undoStack.push(a));
      safeRedo.forEach((a) => redoStack.push(a));
      // Keep actionLog consistent with the currently applied timeline.
      safeUndo.forEach((a) => actionLog.push(a));

      // Rebuild canonical board from validated undo history to keep board/history/replay consistent.
      if (undoStack.length > 0) {
        const fresh = new Array(TOTAL_CELLS).fill(BG_COLOR);
        for (let i = 0; i < TOTAL_CELLS; i++) board[i] = fresh[i];
        for (const action of undoStack) {
          if (action.type === "clear") {
            for (let i = 0; i < TOTAL_CELLS; i++) board[i] = BG_COLOR;
          } else if (Array.isArray(action.changes)) {
            for (const change of action.changes) {
              if (change && change.index >= 0 && change.index < TOTAL_CELLS) {
                board[change.index] = change.after;
              }
            }
          }
        }
      }

      if (typeof data.currentColor === "string") {
        const n = normalizeHex(data.currentColor);
        if (isValidColor(n)) currentColor = n;
      }
      if (data.currentTool === "pen" || data.currentTool === "eraser" || data.currentTool === "fill") {
        currentTool = data.currentTool;
      }
      if (data.replaySpeed === 1 || data.replaySpeed === 2 || data.replaySpeed === 4) {
        replaySpeed = data.replaySpeed;
      }
      return true;
    } catch (err) {
      return false;
    }
  }

  // ------------------------------------------------------------
  // Grid rendering
  // ------------------------------------------------------------
  function buildGrid() {
    grid.innerHTML = "";
    cells.length = 0;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < TOTAL_CELLS; i++) {
      const cell = document.createElement("div");
      cell.className = "cell";
      cell.dataset.index = String(i);
      cell.setAttribute("role", "gridcell");
      cell.setAttribute("aria-label", "Pixel " + (i + 1));
      cell.style.backgroundColor = board[i];
      frag.appendChild(cell);
      cells.push(cell);
    }
    grid.appendChild(frag);
  }

  function renderBoard() {
    for (let i = 0; i < TOTAL_CELLS; i++) {
      cells[i].style.backgroundColor = board[i];
    }
  }

  function paintCell(index, color) {
    if (index < 0 || index >= TOTAL_CELLS) return;
    board[index] = color;
    const cell = cells[index];
    if (cell) cell.style.backgroundColor = color;
  }

  function setBoard(nextBoard) {
    for (let i = 0; i < TOTAL_CELLS; i++) {
      board[i] = nextBoard[i];
    }
    renderBoard();
  }

  // ------------------------------------------------------------
  // History / actions
  // ------------------------------------------------------------
  function pushAction(action) {
    undoStack.push(action);
    actionLog.push(action);
    // New edit after undo clears redo branch
    redoStack.length = 0;
    updateHistoryUI();
    scheduleSave();
  }

  function applyAction(action) {
    if (!action) return;
    if (action.type === "clear") {
      for (let i = 0; i < TOTAL_CELLS; i++) {
        board[i] = BG_COLOR;
        cells[i].style.backgroundColor = BG_COLOR;
      }
      return;
    }
    if (!Array.isArray(action.changes)) return;
    for (const change of action.changes) {
      paintCell(change.index, change.after);
    }
  }

  function revertAction(action) {
    if (!action) return;
    if (action.type === "clear" && Array.isArray(action.prevBoard)) {
      setBoard(action.prevBoard);
      return;
    }
    if (!Array.isArray(action.changes)) return;
    // revert in reverse order for correctness on overlapping cases
    for (let i = action.changes.length - 1; i >= 0; i--) {
      const change = action.changes[i];
      paintCell(change.index, change.before);
    }
  }

  function undo() {
    if (isReplaying || undoStack.length === 0) return;
    const action = undoStack.pop();
    redoStack.push(action);
    // Keep replay log in sync with the active timeline.
    if (actionLog.length > 0) actionLog.pop();
    revertAction(action);
    updateHistoryUI();
    scheduleSave();
    setStatus("Undo", "idle");
  }

  function redo() {
    if (isReplaying || redoStack.length === 0) return;
    const action = redoStack.pop();
    undoStack.push(action);
    // Re-append so replay includes the redone action.
    actionLog.push(action);
    applyAction(action);
    updateHistoryUI();
    scheduleSave();
    setStatus("Redo", "idle");
  }

  // ------------------------------------------------------------
  // Painting (stroke + fill)
  // ------------------------------------------------------------
  function getPaintColor() {
    return currentTool === "eraser" ? BG_COLOR : normalizeHex(currentColor);
  }

  function beginStroke() {
    currentStroke = { type: "stroke", changes: [], changedSet: new Set() };
    strokeHadChanges = false;
  }

  function applyPaintToCell(index) {
    if (index < 0 || index >= TOTAL_CELLS) return;
    if (!currentStroke) beginStroke();
    // If this cell was already changed during this same drag, skip.
    // This preserves the original "before" color for the whole stroke.
    if (currentStroke.changedSet.has(index)) return;

    const before = board[index];
    const after = getPaintColor();
    if (before === after) return;

    currentStroke.changedSet.add(index);
    currentStroke.changes.push({ index: index, before: before, after: after });
    paintCell(index, after);
    strokeHadChanges = true;
  }

  function commitStroke() {
    if (!currentStroke) return;
    if (currentStroke.changes.length > 0) {
      const action = { type: "stroke", changes: currentStroke.changes.slice() };
      pushAction(action);
      setStatus("Painted " + action.changes.length + " px", "idle");
    }
    currentStroke = null;
    strokeHadChanges = false;
  }

  function floodFill(startIndex, targetColor) {
    const beforeColor = board[startIndex];
    const afterColor = normalizeHex(targetColor);
    if (beforeColor === afterColor) return null;

    const changes = [];
    const visited = new Uint8Array(TOTAL_CELLS);
    const stack = [startIndex];
    visited[startIndex] = 1;

    while (stack.length > 0) {
      const idx = stack.pop();
      if (board[idx] !== beforeColor) continue;
      changes.push({ index: idx, before: beforeColor, after: afterColor });

      const row = Math.floor(idx / GRID_SIZE);
      const col = idx % GRID_SIZE;
      // 4-neighborhood
      if (row > 0) {
        const n = idx - GRID_SIZE;
        if (!visited[n]) { visited[n] = 1; stack.push(n); }
      }
      if (row < GRID_SIZE - 1) {
        const n = idx + GRID_SIZE;
        if (!visited[n]) { visited[n] = 1; stack.push(n); }
      }
      if (col > 0) {
        const n = idx - 1;
        if (!visited[n]) { visited[n] = 1; stack.push(n); }
      }
      if (col < GRID_SIZE - 1) {
        const n = idx + 1;
        if (!visited[n]) { visited[n] = 1; stack.push(n); }
      }
    }

    if (changes.length === 0) return null;
    return { type: "fill", changes: changes };
  }

  function handleFill(index) {
    const action = floodFill(index, getPaintColor());
    if (!action) return;
    applyAction(action);
    pushAction(action);
    setStatus("Filled " + action.changes.length + " px", "idle");
  }

  // ------------------------------------------------------------
  // Pointer events (event delegation on grid container)
  // ------------------------------------------------------------
  function onGridPointerDown(event) {
    if (isReplaying) return;
    // Only primary button for mouse
    if (event.pointerType === "mouse" && event.button !== 0) return;

    const cell = getCellFromPointerEvent(event);
    if (!cell) return;
    const index = getCellIndex(cell);
    if (index < 0) return;

    event.preventDefault();
    grid.setPointerCapture(event.pointerId);
    isPointerDown = true;
    activePointerId = event.pointerId;
    setStatus("Drawing…", "drawing");

    if (currentTool === "fill") {
      handleFill(index);
      // fill is a single action, no drag
      isPointerDown = false;
      activePointerId = null;
      try {
        if (grid.hasPointerCapture(event.pointerId)) grid.releasePointerCapture(event.pointerId);
      } catch (err) {
        // ignore
      }
      return;
    }

    beginStroke();
    applyPaintToCell(index);
  }

  function onGridPointerMove(event) {
    const hoverCell = getCellFromPointerEvent(event);
    if (hoverCell) {
      const idx = getCellIndex(hoverCell);
      if (idx >= 0) {
        const { row, col } = coordsFromIndex(idx);
        coordReadout.textContent = "r" + (row + 1) + " · c" + (col + 1);
      }
    } else {
      coordReadout.textContent = "—";
    }

    if (!isPointerDown || isReplaying) return;
    if (event.pointerId !== activePointerId) return;
    if (currentTool === "fill") return;

    if (!hoverCell) return;
    const index = getCellIndex(hoverCell);
    if (index < 0) return;
    applyPaintToCell(index);
  }

  function finishPointerInteraction(event) {
    if (!isPointerDown) return;
    if (event && activePointerId !== null && event.pointerId !== activePointerId) return;

    if (currentTool !== "fill") {
      commitStroke();
    }

    isPointerDown = false;
    activePointerId = null;
    if (!isReplaying) {
      setStatus("Ready", "idle");
    }
  }

  function onGridPointerUp(event) {
    finishPointerInteraction(event);
  }

  function onGridPointerCancel(event) {
    finishPointerInteraction(event);
  }

  function onGridPointerLeave() {
    coordReadout.textContent = "—";
  }

  // Safety: if pointer is released outside the grid, stop the stroke cleanly.
  function onWindowPointerUp(event) {
    if (!isPointerDown) return;
    if (activePointerId !== null && event.pointerId !== activePointerId) return;
    finishPointerInteraction(event);
  }

  function onGridLostPointerCapture(event) {
    // If capture is lost unexpectedly, finalize any in-progress stroke.
    if (!isPointerDown) return;
    if (event && activePointerId !== null && event.pointerId !== activePointerId) return;
    if (currentTool !== "fill") commitStroke();
    isPointerDown = false;
    activePointerId = null;
    if (!isReplaying) setStatus("Ready", "idle");
  }

  // ------------------------------------------------------------
  // Clear board
  // ------------------------------------------------------------
  function clearBoard() {
    if (isReplaying) {
      // Stop playback, restore the real board state, then clear it.
      // This ensures undo can restore the pre-clear artwork.
      stopReplay({ restoreBoard: true });
    }
    // If mid-stroke (unlikely), discard it (do not commit partial stroke).
    if (isPointerDown) {
      isPointerDown = false;
      activePointerId = null;
      currentStroke = null;
      strokeHadChanges = false;
    }

    const prevBoard = board.slice();
    const hasInk = prevBoard.some((c) => c !== BG_COLOR);
    if (!hasInk) {
      // Ensure UI reflects an actually clear board.
      for (let i = 0; i < TOTAL_CELLS; i++) {
        board[i] = BG_COLOR;
        cells[i].style.backgroundColor = BG_COLOR;
      }
      setStatus("Board already clear", "idle");
      return;
    }

    // Build a clear action (store prevBoard for undo). For replay we treat as "clear".
    const clearAction = { type: "clear", changes: [], prevBoard: prevBoard };
    // Apply clear
    for (let i = 0; i < TOTAL_CELLS; i++) {
      board[i] = BG_COLOR;
      cells[i].style.backgroundColor = BG_COLOR;
    }
    pushAction(clearAction);
    setStatus("Board cleared", "idle");
  }

  // ------------------------------------------------------------
  // Replay
  // ------------------------------------------------------------
  function clearReplayTimers() {
    replayTimers.forEach((t) => window.clearTimeout(t));
    replayTimers = [];
  }

  function setReplayUI(active) {
    isReplaying = active;
    grid.classList.toggle("replay-locked", active);
    replayOverlay.classList.toggle("visible", active);
    replayBtn.disabled = active;
    stopReplayBtn.disabled = !active;
    clearBtn.disabled = false; // clear is allowed (it stops replay)
    exportBtn.disabled = active;
    penToolBtn.disabled = active;
    eraserToolBtn.disabled = active;
    fillToolBtn.disabled = active;
    colorPicker.disabled = active;
    // palette & speed still clickable? speed yes (affects next replay), palette no during replay
    paletteEl.querySelectorAll(".swatch").forEach((s) => { s.disabled = active; });
    updateHistoryUI();
  }

  function stopReplay(options) {
    if (!isReplaying) return;
    const restoreBoard = !options || options.restoreBoard !== false;
    replayToken += 1;
    clearReplayTimers();
    setReplayUI(false);
    replayBadgeText.textContent = "REPLAYING";
    setStatus("Replay stopped", "idle");
    // Restore the actual current board (the true state) from undoStack.
    // During replay we mutate the visible board, so rebuild unless caller will handle it.
    if (restoreBoard) {
      rebuildBoardFromUndoStack();
      scheduleSave();
    }
  }

  function rebuildBoardFromUndoStack() {
    // Recompute current board by replaying undoStack from an empty board.
    const fresh = new Array(TOTAL_CELLS).fill(BG_COLOR);
    for (let i = 0; i < TOTAL_CELLS; i++) {
      board[i] = fresh[i];
    }
    // Apply actions in undoStack order
    for (const action of undoStack) {
      if (action.type === "clear") {
        for (let i = 0; i < TOTAL_CELLS; i++) board[i] = BG_COLOR;
      } else if (Array.isArray(action.changes)) {
        for (const change of action.changes) {
          if (change && change.index >= 0 && change.index < TOTAL_CELLS) {
            board[change.index] = change.after;
          }
        }
      }
    }
    renderBoard();
  }

  function replay() {
    if (isReplaying) return;
    if (actionLog.length === 0) {
      setStatus("Nothing to replay", "idle");
      return;
    }

    // Cancel any in-progress stroke (discard without committing).
    if (isPointerDown) {
      isPointerDown = false;
      activePointerId = null;
      currentStroke = null;
      strokeHadChanges = false;
    }

    isReplaying = true;
    const token = ++replayToken;
    setReplayUI(true);
    setStatus("Replaying…", "replay");
    replayBadgeText.textContent = "REPLAYING " + replaySpeed + "X";

    // Start from a blank board for the replay animation
    for (let i = 0; i < TOTAL_CELLS; i++) {
      board[i] = BG_COLOR;
      cells[i].style.backgroundColor = BG_COLOR;
    }

    // Build a flat list of animation steps from the actionLog.
    // We keep "clear" as a step that wipes the board.
    // For stroke/fill, we animate each cell change in order.
    const steps = [];
    for (const action of actionLog) {
      if (!action || typeof action !== "object") continue;
      if (action.type === "clear") {
        steps.push({ kind: "clear" });
        continue;
      }
      if (Array.isArray(action.changes)) {
        for (const change of action.changes) {
          if (!change) continue;
          steps.push({ kind: "paint", index: change.index, color: change.after });
        }
      }
    }

    if (steps.length === 0) {
      // Nothing drawable (maybe only empty entries) — restore state.
      replayToken += 1;
      clearReplayTimers();
      setReplayUI(false);
      rebuildBoardFromUndoStack();
      setStatus("Nothing to replay", "idle");
      return;
    }

    // Timing: base interval per pixel, adjusted by speed.
    // 1x = 60ms, 2x = 30ms, 4x = 15ms. Clears get a small pause.
    const baseInterval = 60;
    const interval = Math.max(10, Math.round(baseInterval / replaySpeed));
    const clearPause = Math.max(120, Math.round(350 / replaySpeed));

    let delay = 250; // initial pause
    let accumulated = delay;

    steps.forEach((step, stepIndex) => {
      const t = window.setTimeout(() => {
        if (token !== replayToken) return; // cancelled

        if (step.kind === "clear") {
          for (let i = 0; i < TOTAL_CELLS; i++) {
            board[i] = BG_COLOR;
            cells[i].style.backgroundColor = BG_COLOR;
          }
        } else if (step.kind === "paint") {
          paintCell(step.index, step.color);
        }

        // Last step: finish replay
        if (stepIndex === steps.length - 1) {
          const finishTimer = window.setTimeout(() => {
            if (token !== replayToken) return;
            replayToken += 1;
            clearReplayTimers();
            setReplayUI(false);
            replayBadgeText.textContent = "REPLAYING";
            // Restore the true current board (user's actual state = result of undoStack)
            rebuildBoardFromUndoStack();
            setStatus("Replay finished", "idle");
            scheduleSave();
          }, Math.max(200, Math.round(500 / replaySpeed)));
          replayTimers.push(finishTimer);
        }
      }, accumulated);
      replayTimers.push(t);

      accumulated += (step.kind === "clear" ? clearPause : interval);
    });
  }

  // ------------------------------------------------------------
  // Export PNG
  // ------------------------------------------------------------
  function exportPNG() {
    if (isReplaying) return;
    const scale = 32; // 16 * 32 = 512px output
    const size = GRID_SIZE * scale;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    for (let row = 0; row < GRID_SIZE; row++) {
      for (let col = 0; col < GRID_SIZE; col++) {
        const idx = indexFromCoords(row, col);
        ctx.fillStyle = board[idx];
        ctx.fillRect(col * scale, row * scale, scale, scale);
      }
    }

    // Add a subtle grid? no - keep it clean pixels
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
      a.href = url;
      a.download = "pixelreplay-" + stamp + ".png";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setStatus("Exported PNG", "idle");
    }, "image/png");
  }

  // ------------------------------------------------------------
  // UI wiring
  // ------------------------------------------------------------
  function bindPalette() {
    paletteEl.addEventListener("click", (event) => {
      const btn = event.target.closest(".swatch");
      if (!btn || !paletteEl.contains(btn)) return;
      const color = btn.getAttribute("data-color");
      if (!color) return;
      updateColorUI(color);
      if (currentTool === "eraser") setTool("pen");
      setStatus("Color selected", "idle");
    });
  }

  function bindTools() {
    penToolBtn.addEventListener("click", () => { setTool("pen"); setStatus("Pen tool", "idle"); });
    eraserToolBtn.addEventListener("click", () => { setTool("eraser"); setStatus("Eraser tool", "idle"); });
    fillToolBtn.addEventListener("click", () => { setTool("fill"); setStatus("Fill tool", "idle"); });

    colorPicker.addEventListener("input", (event) => {
      updateColorUI(event.target.value);
      if (currentTool === "eraser") setTool("pen");
    });

    undoBtn.addEventListener("click", undo);
    redoBtn.addEventListener("click", redo);
    clearBtn.addEventListener("click", clearBoard);
    replayBtn.addEventListener("click", replay);
    stopReplayBtn.addEventListener("click", () => stopReplay({ restoreBoard: true }));
    exportBtn.addEventListener("click", exportPNG);
  }

  function bindSpeedControls() {
    speedControls.addEventListener("click", (event) => {
      const btn = event.target.closest(".speed-btn");
      if (!btn) return;
      const speed = Number(btn.getAttribute("data-speed"));
      if (speed !== 1 && speed !== 2 && speed !== 4) return;
      replaySpeed = speed;
      speedControls.querySelectorAll(".speed-btn").forEach((b) => {
        const active = Number(b.getAttribute("data-speed")) === speed;
        b.classList.toggle("active", active);
        b.setAttribute("aria-pressed", String(active));
      });
      // If a replay is running, the new speed applies to the next replay (we don't restart mid-way).
      // This is explicit and avoids confusing timing glitches.
      if (isReplaying) {
        replayBadgeText.textContent = "REPLAYING " + replaySpeed + "X (next)";
      } else {
        setStatus("Speed " + speed + "x", "idle");
      }
      scheduleSave();
    });
  }

  function bindKeyboard() {
    window.addEventListener("keydown", (event) => {
      const key = event.key.toLowerCase();
      const ctrlOrMeta = event.ctrlKey || event.metaKey;

      if (ctrlOrMeta && !event.shiftKey && key === "z") {
        event.preventDefault();
        undo();
        return;
      }
      if (ctrlOrMeta && (key === "y" || (event.shiftKey && key === "z"))) {
        event.preventDefault();
        redo();
        return;
      }

      // Ignore tool shortcuts when typing in an input
      const tag = (event.target && event.target.tagName) ? event.target.tagName.toLowerCase() : "";
      if (tag === "input" || tag === "textarea" || event.target.isContentEditable) return;
      if (ctrlOrMeta || event.altKey) return;

      if (key === "p") { setTool("pen"); setStatus("Pen tool", "idle"); }
      if (key === "e") { setTool("eraser"); setStatus("Eraser tool", "idle"); }
      if (key === "b") { setTool("fill"); setStatus("Fill tool", "idle"); }
    });
  }

  function bindGridEvents() {
    // Event delegation: all pointer handling attached to the grid container
    grid.addEventListener("pointerdown", onGridPointerDown);
    grid.addEventListener("pointermove", onGridPointerMove);
    grid.addEventListener("pointerup", onGridPointerUp);
    grid.addEventListener("pointercancel", onGridPointerCancel);
    grid.addEventListener("pointerleave", onGridPointerLeave);
    grid.addEventListener("lostpointercapture", onGridLostPointerCapture);

    // Safety net: release outside grid
    window.addEventListener("pointerup", onWindowPointerUp);
  }

  // ------------------------------------------------------------
  // Init
  // ------------------------------------------------------------
  function init() {
    const restored = loadFromLocalStorage();
    buildGrid();
    if (restored) {
      renderBoard();
    }

    updateColorUI(currentColor);
    setTool(currentTool);

    // Restore speed UI
    speedControls.querySelectorAll(".speed-btn").forEach((b) => {
      const active = Number(b.getAttribute("data-speed")) === replaySpeed;
      b.classList.toggle("active", active);
      b.setAttribute("aria-pressed", String(active));
    });

    bindPalette();
    bindTools();
    bindSpeedControls();
    bindKeyboard();
    bindGridEvents();

    updateHistoryUI();
    setStatus(restored ? "Restored from local save" : "Ready", "idle");
    if (restored) {
      flashSave("Restored locally");
    } else {
      saveToLocalStorage();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
