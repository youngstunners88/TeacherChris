const frameWidth = 960;
const frameHeight = 540;
const width = frameWidth * 4;
const height = frameHeight * 5;
const boardPagesLimit = 100;
const zoomLevels = [100, 150, 225, 325, 475, 650, 800];
const namespace = "http://www.w3.org/2000/svg";
const palette = ["#223449", "#226c83", "#af4351", "#38704e"];
const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const itemLimit = 200;
const imageLimit = 95000;
const imageDimension = 420;
export const worksheetDimension = 1600;
const worksheetLimit = 300000;
const deckId = "00000000-0000-4000-8001-000000000000";
const worksheetId = page => `00000000-0000-4000-8000-${String(page).padStart(12, "0")}`;
const preparationRoom = "preparation";
const undoLimit = 100;
const jpegPrefix = "data:image/jpeg;base64,";
const boardLimit = 1800000;
const cachePrefix = "tc-board:";
const cacheLifetime = 24 * 60 * 60 * 1000;
const number = (value, max) => Number.isFinite(value) && value >= 0 && value <= max;
const point = value => Array.isArray(value) && value.length === 2 &&
  number(value[0], width) && number(value[1], height);
const label = (value, max) => typeof value === "string" && value.length > 0 && value.length <= max;
const clamp = (value, max) => Math.max(0, Math.min(Math.round(value), max));
const newer = (a, b) => !b || a.clock > b.clock || (a.clock === b.clock && a.actor > b.actor);
const validSize = value => Number.isInteger(value) && value >= 50 && value <= 100;
const pageKey = item => item?.materialId && `${item.materialId}:${item.page}`;
const validBoard = page => Number.isInteger(page) && page >= 1 && page <= boardPagesLimit;
const firstBoard = { page: 1, total: 1 };
const boardOf = item => item.board ?? 1;

function boundedJpeg(source, limit, dimension) {
  if (!label(source, limit) || !source.startsWith(jpegPrefix)) return false;
  try {
    const bytes = atob(source.slice(jpegPrefix.length));
    const byte = position => bytes.charCodeAt(position);
    if (byte(0) !== 0xff || byte(1) !== 0xd8) return false;
    for (let offset = 2; offset + 8 < bytes.length;) {
      if (byte(offset) !== 0xff) return false;
      const marker = byte(offset + 1);
      const size = byte(offset + 2) * 256 + byte(offset + 3);
      if (size < 2 || offset + 2 + size > bytes.length) return false;
      if (marker === 0xc0 || marker === 0xc2) {
        const height = byte(offset + 5) * 256 + byte(offset + 6);
        const width = byte(offset + 7) * 256 + byte(offset + 8);
        return size >= 8 && height > 0 && width > 0 && height <= dimension && width <= dimension;
      }
      if (marker === 0xda || marker === 0xd9) return false;
      offset += 2 + size;
    }
  } catch { /* A malformed JPEG cannot be displayed on the shared board. */ }
  return false;
}

function cleanOperation(op) {
  if (!op || typeof op.id !== "string" || typeof op.actor !== "string" ||
    !idPattern.test(op.id) || !idPattern.test(op.actor) ||
    !Number.isSafeInteger(op.clock) || !number(op.clock, Date.now() + cacheLifetime)) return null;
  const result = { id: op.id, actor: op.actor, clock: op.clock, item: null };
  if (op.item === null) return result;
  const item = op.item;
  if (item?.kind === "deck" && op.id === deckId && validBoard(item.page) && validBoard(item.total) &&
    item.page <= item.total) return { ...result, item: { kind: "deck", page: item.page, total: item.total } };
  if (!item || !number(item.x, width) || !number(item.y, height)) return null;
  const board = boardOf(item);
  if (!validBoard(board) || op.id === deckId) return null;
  const { kind, x, y } = item;
  const base = { kind, x, y, board };
  if (kind === "ink" && palette.includes(item.color) && Array.isArray(item.points) &&
    item.points.length > 0 && item.points.length <= 1200 && item.points.every(point)) {
    result.item = { ...base, color: item.color, points: item.points };
    const parts = typeof item.pageKey === "string" && item.pageKey.length <= 46 ? item.pageKey.split(":") : [];
    if (parts.length === 2 && idPattern.test(parts[0]) && /^[1-9]\d{0,8}$/.test(parts[1])) {
      result.item.pageKey = item.pageKey;
      result.item.size = validSize(item.size) ? item.size : 100;
    }
  } else if (kind === "card" && label(item.text, 90) && typeof item.tray === "boolean") {
    result.item = { ...base, text: item.text, tray: item.tray };
  } else if (kind === "text" && label(item.text, 180)) {
    result.item = { ...base, text: item.text };
  } else if (kind === "image" && number(item.h, 200) && item.h >= 10 &&
      boundedJpeg(item.source, imageLimit, imageDimension)) {
    result.item = { ...base, source: item.source, h: item.h };
  } else if (kind === "worksheet" && op.id === worksheetId(board) &&
      boundedJpeg(item.source, worksheetLimit, worksheetDimension)) {
    result.item = { ...base, x: 0, y: 0, source: item.source };
    if (validSize(item.size)) result.item.size = item.size;
    if (typeof item.materialId === "string" && idPattern.test(item.materialId) &&
      Number.isInteger(item.page) && item.page >= 1 && Number.isInteger(item.pages) &&
      item.page <= item.pages && item.pages <= 999_999_999) {
      Object.assign(result.item, { materialId: item.materialId, page: item.page, pages: item.pages });
    }
  }
  return result.item ? result : null;
}

const icons = {
  select: "M5 3l14 8-6.5 1.6L9 19z",
  pen: "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3M4 20l4-1",
  image: "M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M15.5 9.5h.01",
  undo: "M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-4",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6",
  save: "M12 4v11M7 10l5 5 5-5M5 20h14",
  hand: "M7 12V6.5a1.5 1.5 0 0 1 3 0V11M10 10V4.5a1.5 1.5 0 0 1 3 0V10M13 10V6a1.5 1.5 0 0 1 3 0v5M16 11a1.5 1.5 0 0 1 3 0v3a7 7 0 0 1-7 7h-1a6 6 0 0 1-5-2.8L3.6 14a1.5 1.5 0 0 1 2.5-1.7L7 14",
  zoomIn: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4M8 11h6M11 8v6",
  zoomOut: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4M8 11h6",
  fit: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  text: "M5 7V4h14v3M12 4v16M9 20h6",
  card: "M3 6h18v12H3zM7 10h10M7 14h6",
  left: "M15 5l-7 7 7 7", right: "M9 5l7 7-7 7", up: "M5 15l7-7 7 7", down: "M5 9l7 7 7-7",
};
const icon = name => `<svg class="tool-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${icons[name]}"/></svg>`;
const penCursor = color => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='28' height='28' viewBox='0 0 24 24'><path d='M4 20l1-4L16 5l3 3L8 19z' fill='${color}' stroke='white' stroke-width='1.4' stroke-linejoin='round'/><path d='M16 5l3 3 1.5-1.5-3-3z' fill='%23ff3df2'/><circle cx='4.6' cy='19.4' r='1.3' fill='${color}' stroke='white' stroke-width='.8'/></svg>`).replace(/%2523/g, "%23")}") 3 25, crosshair`;

function svgNode(tag, attrs = {}) {
  const node = document.createElementNS(namespace, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}

function drawItem(item, worksheetSize = 100) {
  const node = svgNode("g");
  const { kind, x, y } = item;
  if (kind === "ink") {
    const points = item.points.map(([px, py]) => `${px + x - item.points[0][0]},${py + y - item.points[0][1]}`);
    if (points.length === 1) points.push(points[0]);
    node.append(svgNode("polyline", { points: points.join(" "), fill: "none", stroke: item.color,
      "stroke-width": 4, "stroke-linejoin": "round", "stroke-linecap": "round" }));
    if (item.pageKey && item.size !== worksheetSize) {
      node.setAttribute("transform", `translate(${frameWidth / 2} ${frameHeight / 2}) scale(${worksheetSize / item.size}) translate(${-frameWidth / 2} ${-frameHeight / 2})`);
    }
  } else if (kind === "worksheet") {
    const scale = (item.size ?? 100) / 100;
    const w = (frameWidth - 32) * scale;
    const h = (frameHeight - 32) * scale;
    node.append(svgNode("image", { x: (frameWidth - w) / 2, y: (frameHeight - h) / 2, width: w, height: h,
      href: item.source, "aria-label": "Worksheet page" }));
  } else if (kind === "image") {
    node.append(svgNode("image", { x, y, width: 200, height: item.h, href: item.source }));
  } else {
    const card = kind === "card";
    const lines = item.text.match(/[^\n]{1,30}|\n/g)?.filter(line => line !== "\n") ?? [];
    const w = 355;
    node.append(svgNode("rect", { x, y, width: w, height: 16 + lines.length * 24, rx: 9,
      fill: card ? "#ffedab" : "#ffffff", stroke: card ? "#dab765" : "#dce5ef" }));
    lines.forEach((line, index) => {
      const text = svgNode("text", { x: x + 10, y: y + 24 + index * 24, fill: palette[0],
        "font-size": 18, "font-family": "system-ui,sans-serif" });
      text.textContent = line;
      node.append(text);
    });
  }
  return node;
}

export function mountBoard(host, send, participantRole, onPage = () => {}) {
  const teacherBoard = participantRole === "teacher";
  host.innerHTML = `
    <div class="board-controls">
      <div class="actions board-toolbar" aria-label="Board tools">
        <button type="button" class="tool" data-tool="select" aria-pressed="true" aria-label="Select" title="Select and move">${icon("select")}</button>
        <button type="button" class="tool" data-tool="ink" aria-pressed="false" aria-label="Pen" title="Pen">${icon("pen")}</button>
        <select class="ink-select" data-color aria-label="Ink color" title="Ink colour">
          <option value="0">● Black</option><option value="1">● Blue</option>
          <option value="2">● Red</option><option value="3">● Green</option>
        </select>
        <button type="button" class="tool" data-image aria-label="Add image" title="Add image">${icon("image")}</button>
        <input type="file" data-file accept="image/png,image/jpeg,image/webp,image/gif" hidden>
        <button type="button" class="tool" data-undo disabled aria-label="Undo my edit" title="Undo my edit">${icon("undo")}</button>
        <button type="button" class="tool" data-delete disabled aria-label="Delete selected" title="Delete selected">${icon("trash")}</button>
        <button type="button" class="tool" data-export aria-label="Save board" title="Save board as SVG">${icon("save")}</button>
        <span class="tool-gap" aria-hidden="true"></span>
        <button type="button" class="tool" data-tool="pan" aria-pressed="false" aria-label="Pan" title="Pan">${icon("hand")}</button>
        <button type="button" class="tool" data-zoom-out aria-label="Zoom out" title="Zoom out">${icon("zoomOut")}</button>
        <output data-zoom>100%</output>
        <button type="button" class="tool" data-zoom-in aria-label="Zoom in" title="Zoom in">${icon("zoomIn")}</button>
        <button type="button" class="tool" data-zoom-fit aria-label="Reset view" title="Reset view">${icon("fit")}</button>
      </div>
      <div class="actions" data-worksheet-controls hidden aria-label="Worksheet controls">
        ${teacherBoard ? '<button type="button" data-prev>Previous PDF page</button>' : ""}
        <output data-page aria-live="polite"></output>
        ${teacherBoard ? '<button type="button" data-next>Next PDF page</button><label>Worksheet size <input data-worksheet-size type="range" min="50" max="100" step="5" value="100"></label>' : ""}
        <span role="status" data-page-status></span>
      </div>
      <form class="actions board-text">
        <input aria-label="Board text or card" placeholder="Type on the board…" maxlength="180" required>
        <button name="add" value="text" class="tool" aria-label="Add text" title="Add text">${icon("text")}</button>
        <button name="add" value="card" class="tool" aria-label="Add to tray" title="Add to card tray">${icon("card")}</button>
        <button type="button" data-place disabled>Move selected card</button>
      </form>
    </div>
    <div class="board-stage">
      ${teacherBoard ? `<button type="button" class="board-nav board-nav-prev" data-board-prev aria-label="Previous whiteboard" title="Previous whiteboard">${icon("left")}</button>` : ""}
      <div class="board-viewport" tabindex="0" aria-label="Scrollable whiteboard">
      <svg class="board-sheet" viewBox="0 0 ${width} ${height}" aria-label="Shared whiteboard">
        <defs><pattern id="paper-dots" width="24" height="24" patternUnits="userSpaceOnUse">
          <circle cx="12" cy="12" r="1" fill="#d2dce8"/>
        </pattern></defs>
        <rect width="${width}" height="${height}" fill="#f8fbff"/><rect width="${width}" height="${height}" fill="url(#paper-dots)"/>
        <g data-items></g><g data-preview></g>
      </svg></div>
      ${teacherBoard ? `<button type="button" class="board-nav board-nav-next" data-board-next aria-label="Next whiteboard" title="Next whiteboard">${icon("right")}</button>` : ""}
      <output class="board-page-chip" data-board-page aria-live="polite">Whiteboard 1 of 1</output>
      <div class="board-scroll" aria-label="Move around the board">
        <button type="button" data-scroll="left" aria-label="Scroll board left">${icon("left")}</button>
        <button type="button" data-scroll="up" aria-label="Scroll board up">${icon("up")}</button>
        <button type="button" data-scroll="down" aria-label="Scroll board down">${icon("down")}</button>
        <button type="button" data-scroll="right" aria-label="Scroll board right">${icon("right")}</button>
      </div>
    </div>
    <div class="board-tray"><strong>Card tray</strong><div data-tray aria-label="Cards in tray"></div></div>
    <p role="status" data-board-status></p>`;

  const find = selector => host.querySelector(selector);
  const surface = find("svg.board-sheet");
  const layer = find("[data-items]");
  const preview = find("[data-preview]");
  const tray = find("[data-tray]");
  const status = find("[data-board-status]");
  const place = find("[data-place]");
  const remove = find("[data-delete]");
  const undo = find("[data-undo]");
  const viewport = find(".board-viewport");
  const colorPicker = find("[data-color]");
  colorPicker.addEventListener("change", () => updateControls());
  const worksheetControls = find("[data-worksheet-controls]");
  const prev = find("[data-prev]");
  const next = find("[data-next]");
  const pageStatus = find("[data-page-status]");
  const sizeControl = find("[data-worksheet-size]");
  const actor = crypto.randomUUID();
  const edits = new Map();
  const history = [];
  let key, role, tool = "select", clock = 0, selected, gesture, revision = 0;
  let zoomIndex = 0, pageBusy = false, loadPage, displayedBoard = 1, preparedCount;
  const preparationKey = `${cachePrefix}teacher:${preparationRoom}`;
  const deck = () => edits.get(deckId)?.item ?? firstBoard;
  const currentWorksheetId = () => worksheetId(deck().page);
  const worksheet = () => edits.get(currentWorksheetId())?.item;
  const visible = item => item && item.kind !== "deck" && boardOf(item) === deck().page &&
    (item.kind !== "ink" || item.pageKey === pageKey(worksheet()));
  const previousBoard = find("[data-board-prev]");
  const nextBoard = find("[data-board-next]");

  function goToBoard(offset) {
    const { page, total } = deck();
    const target = page + offset;
    if (!validBoard(target) || target > (preparedCount ?? boardPagesLimit)) return;
    change(deckId, { kind: "deck", page: target, total: Math.max(total, target) }, false);
  }

  if (previousBoard) {
    previousBoard.onclick = () => goToBoard(-1);
    nextBoard.onclick = () => goToBoard(1);
  }

  function updateWorksheetControls() {
    const item = worksheet();
    worksheetControls.hidden = !item || (!prev && !item.materialId);
    find("[data-page]").textContent = item?.materialId ? `Page ${item.page} of ${item.pages}` : "";
    if (!prev) return;
    prev.disabled = pageBusy || !item?.materialId || item.page <= 1;
    next.disabled = pageBusy || !item?.materialId || item.page >= item.pages;
    sizeControl.disabled = !item || pageBusy;
    sizeControl.value = item?.size ?? 100;
  }

  async function turnPage(offset) {
    const item = worksheet();
    if (!item?.materialId || pageBusy || !loadPage) return;
    const target = item.page + offset;
    if (target < 1 || target > item.pages) return;
    const opening = revision;
    pageBusy = true;
    pageStatus.textContent = "Loading page…";
    updateWorksheetControls();
    try {
      await loadPage(item.materialId, target);
      if (opening === revision) pageStatus.textContent = "";
    } catch (error) {
      if (opening === revision) pageStatus.textContent = error.message;
    } finally {
      pageBusy = false;
      updateWorksheetControls();
    }
  }

  if (prev) {
    prev.onclick = () => turnPage(-1);
    next.onclick = () => turnPage(1);
    sizeControl.onchange = () => {
      const item = worksheet();
      if (item) change(currentWorksheetId(), { ...item, size: Number(sizeControl.value) });
    };
  }

  function setZoom(index, resetView = false) {
    const x = (viewport.scrollLeft + viewport.clientWidth / 2) / Math.max(1, surface.clientWidth);
    const y = (viewport.scrollTop + viewport.clientHeight / 2) / Math.max(1, surface.clientHeight);
    zoomIndex = Math.max(0, Math.min(zoomLevels.length - 1, index));
    const zoom = zoomLevels[zoomIndex];
    surface.style.width = `${zoom * width / frameWidth}%`;
    viewport.scrollLeft = resetView ? 0 : x * surface.clientWidth - viewport.clientWidth / 2;
    viewport.scrollTop = resetView ? 0 : y * surface.clientHeight - viewport.clientHeight / 2;
    find("[data-zoom]").textContent = `${zoom}%`;
    find("[data-zoom-out]").disabled = zoom === 100;
    find("[data-zoom-in]").disabled = zoomIndex === zoomLevels.length - 1;
  }

  for (const button of host.querySelectorAll("[data-scroll]")) {
    button.onclick = () => {
      const dx = viewport.clientWidth * .6, dy = viewport.clientHeight * .6;
      const [left, top] = { left: [-dx, 0], right: [dx, 0], up: [0, -dy], down: [0, dy] }[button.dataset.scroll];
      viewport.scrollBy({ left, top, behavior: "smooth" });
    };
  }
  find("[data-zoom-out]").onclick = () => setZoom(zoomIndex - 1);
  find("[data-zoom-in]").onclick = () => setZoom(zoomIndex + 1);
  find("[data-zoom-fit]").onclick = () => setZoom(0, true);
  setZoom(0, true);

  function updateControls() {
    const item = edits.get(selected)?.item;
    place.disabled = item?.kind !== "card";
    place.textContent = item?.tray ? "Move card to board" : "Return card to tray";
    remove.disabled = !visible(item) || (selected === currentWorksheetId() && role !== "teacher");
    undo.disabled = !history.some(({ op, before }) => edits.get(op.id) === op && visible(op.item || before));
    for (const button of host.querySelectorAll("[data-tool]")) {
      button.setAttribute("aria-pressed", String(button.dataset.tool === tool));
    }
    surface.classList.toggle("board-panning", tool === "pan");
    // The pointer becomes a pen in the chosen ink colour.
    const ink = palette[Number(colorPicker.value)] ?? palette[0];
    colorPicker.style.setProperty("--ink", ink);
    surface.style.cursor = tool === "ink" ? penCursor(ink) : "";
  }

  function render() {
    const { page, total } = deck();
    if (displayedBoard !== page) {
      displayedBoard = page;
      revision += 1;
      selected = gesture = undefined;
      preview.replaceChildren();
      setZoom(0, true);
      pageStatus.textContent = "";
    }
    find("[data-board-page]").textContent = `Whiteboard ${page} of ${total}`;
    if (previousBoard) {
      previousBoard.disabled = page === 1;
      nextBoard.disabled = page >= (preparedCount ?? boardPagesLimit);
      nextBoard.title = !preparedCount && page === total ? "Create a blank whiteboard" : "Go to the next whiteboard";
    }
    layer.replaceChildren();
    tray.replaceChildren();
    const slot = currentWorksheetId();
    const ordered = [...edits.values()].sort((a, b) =>
      Number(b.id === slot) - Number(a.id === slot) || a.id.localeCompare(b.id));
    for (const { id, item } of ordered) {
      if (!visible(item)) continue;
      const node = item.tray ? document.createElement("button") : drawItem(item, worksheet()?.size);
      node.dataset.id = id;
      node.classList.toggle("board-selected", selected === id);
      if (item.tray) {
        node.type = "button";
        node.textContent = item.text;
        node.setAttribute("aria-pressed", String(selected === id));
        tray.append(node);
      } else {
        layer.append(node);
      }
    }
    updateControls();
    updateWorksheetControls();
    onPage(page);
  }

  function persist() {
    const data = JSON.stringify({ updated: Date.now(), edits: [...edits.values()] });
    try { localStorage.setItem(key, data); }
    catch {
      status.textContent = "This browser could not save a recovery copy. Save the board before leaving.";
    }
  }

  function merge(operations, save = true) {
    if (!Array.isArray(operations) || operations.length > itemLimit) return;
    let changed = false;
    for (const value of operations) {
      const existing = edits.get(value?.id);
      if (existing && Number.isSafeInteger(value.clock) && typeof value.actor === "string" && !newer(value, existing)) continue;
      const op = cleanOperation(value);
      if (!op) continue;
      clock = Math.max(clock, op.clock);
      edits.set(op.id, op);
      changed = true;
    }
    if (changed) {
      // Identical ordering keeps the same objects if simultaneous edits hit the cap.
      const ordered = [...edits.values()].sort((a, b) => a.id.localeCompare(b.id));
      let remaining = boardLimit - 2;
      for (const [index, op] of ordered.entries()) {
        remaining -= JSON.stringify(op).length + 1;
        if (index >= itemLimit || remaining < 0) edits.delete(op.id);
      }
      if (save) persist();
      render();
    }
  }

  function change(id, item, record = true) {
    if (!key) return;
    const previous = edits.get(id);
    const op = { id, item, actor, clock: ++clock };
    const candidate = [...edits.values()].filter(value => value.id !== id).concat(op);
    if (candidate.length > itemLimit || JSON.stringify(candidate).length > boardLimit) {
      status.textContent = "The board is full. Save your work and start a fresh classroom for more space.";
      return;
    }
    edits.set(id, op);
    if (record) {
      history.push({ op, before: previous?.item ?? null });
      if (history.length > undoLimit) history.shift();
    }
    render();
    persist();
    send([op]);
    return op;
  }

  function add(item) {
    selected = crypto.randomUUID();
    tool = "select";
    return change(selected, { ...item, board: deck().page });
  }

  function locationOf(event) {
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(surface.getScreenCTM().inverse());
    return [clamp(p.x, width), clamp(p.y, height)];
  }

  function move(item, x, y, tray = false) {
    const maxX = item.kind === "ink" ? width : width - (item.kind === "image" ? 200 : 355);
    const maxY = item.kind === "ink" ? height : height - (item.kind === "image" ? item.h : 160);
    return { ...item, x: clamp(x, maxX), y: clamp(y, maxY), ...(item.kind === "card" && { tray }) };
  }

  function dragItem(item, start, x, y) {
    const scale = item.pageKey ? (item.size ?? 100) / (worksheet()?.size ?? 100) : 1;
    return move(item, item.x + (x - start[0]) * scale, item.y + (y - start[1]) * scale);
  }

  function startPan(event) {
    gesture = { pan: [event.clientX, event.clientY, viewport.scrollLeft, viewport.scrollTop] };
    host.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  surface.addEventListener("pointerdown", event => {
    if (!event.isPrimary || (event.button !== 0 && event.button !== 1)) return;
    // Pan tool, middle mouse button, or dragging an empty spot / the worksheet
    // page in Select mode moves the view, for mouse, pen and touch alike.
    if (tool === "pan" || event.button === 1) return startPan(event);
    if (tool === "select") {
      const id = event.target.closest("[data-id]")?.dataset.id;
      if (!id || id === currentWorksheetId()) {
        selected = id;
        render();
        return startPan(event);
      }
    }
    const start = locationOf(event);
    if (tool === "ink") {
      gesture = { points: [start], start, color: palette[Number(find("[data-color]").value)],
        pageKey: pageKey(worksheet()), size: worksheet()?.size ?? 100 };
    } else {
      selected = event.target.closest("[data-id]")?.dataset.id;
      const op = edits.get(selected);
      render();
      if (!op?.item || selected === currentWorksheetId()) return;
      gesture = { op, start };
    }
    host.setPointerCapture(event.pointerId);
  });

  tray.addEventListener("pointerdown", event => {
    const button = event.target.closest("[data-id]");
    if (!event.isPrimary || event.button !== 0 || !button) return;
    selected = button.dataset.id;
    tool = "select";
    gesture = { op: edits.get(selected), start: locationOf(event), fromTray: true };
    updateControls();
    host.setPointerCapture(event.pointerId);
  });
  tray.addEventListener("click", event => {
    const button = event.target.closest("[data-id]");
    if (!button) return;
    selected = button.dataset.id;
    tool = "select";
    render();
  });

  host.addEventListener("pointermove", event => {
    if (!gesture || !event.isPrimary) return;
    if (gesture.pan) {
      const [x, y, left, top] = gesture.pan;
      viewport.scrollLeft = left + x - event.clientX;
      viewport.scrollTop = top + y - event.clientY;
      return;
    }
    const [x, y] = locationOf(event);
    const { start, points, color, op, fromTray } = gesture;
    if (points) {
      for (const sample of event.getCoalescedEvents?.() || []) {
        if (points.length < 1199) points.push(locationOf(sample));
      }
      if (points.length < 1200) points.push([x, y]);
      preview.replaceChildren(drawItem({ kind: "ink", color, points, x: start[0], y: start[1] }));
    } else {
      const item = op.item;
      const next = fromTray ? move(item, x, y) : dragItem(item, start, x, y);
      preview.replaceChildren(drawItem(next, worksheet()?.size));
    }
  });

  host.addEventListener("pointerup", event => {
    if (!gesture || !event.isPrimary) return;
    const { points, op, start, color, fromTray, pageKey: strokePage, size, pan } = gesture;
    gesture = undefined;
    preview.replaceChildren();
    if (pan) return;
    const [x, y] = locationOf(event);
    if (points) {
      if (strokePage !== pageKey(worksheet())) return;
      change(crypto.randomUUID(), { kind: "ink", color, points, x: start[0], y: start[1], board: deck().page,
        ...(strokePage && { pageKey: strokePage, size }) });
    } else if (edits.get(op.id) === op && visible(op.item)) {
      const rect = viewport.getBoundingClientRect();
      const onBoard = event.clientX >= rect.left && event.clientX <= rect.right &&
        event.clientY >= rect.top && event.clientY <= rect.bottom;
      const trayRect = tray.parentElement.getBoundingClientRect();
      const onTray = event.clientX >= trayRect.left && event.clientX <= trayRect.right &&
        event.clientY >= trayRect.top && event.clientY <= trayRect.bottom;
      const item = op.item;
      if (onTray && !fromTray && item.kind === "card") change(op.id, { ...item, tray: true });
      else if (onBoard && fromTray) change(op.id, move(item, x, y));
      else if (onBoard && Math.hypot(x - start[0], y - start[1]) > 2) {
        change(op.id, dragItem(item, start, x, y));
      } else render();
    }
  });
  for (const event of ["pointercancel", "lostpointercapture"]) host.addEventListener(event, () => {
    gesture = undefined;
    preview.replaceChildren();
  });

  for (const button of host.querySelectorAll("[data-tool]")) button.onclick = () => {
    tool = button.dataset.tool;
    updateControls();
  };
  find("form").onsubmit = event => {
    event.preventDefault();
    const input = event.currentTarget.querySelector("input");
    const text = input.value.trim();
    if (!text) return;
    const kind = event.submitter?.value === "card" ? "card" : "text";
    const offset = edits.size % 8;
    const scale = width / surface.getBoundingClientRect().width;
    const x = (role === "student" ? 280 - offset * 15 : 28 + offset * 24) + viewport.scrollLeft * scale;
    const item = { kind, x: clamp(x, width - 355), y: clamp(28 + offset * 29 + viewport.scrollTop * scale, height - 160),
      text: text.slice(0, kind === "card" ? 90 : 180) };
    if (kind === "card") item.tray = true;
    add(item);
    input.value = "";
  };
  place.onclick = () => {
    const item = edits.get(selected)?.item;
    if (item?.kind === "card") change(selected, { ...item, tray: !item.tray });
  };
  remove.onclick = () => change(selected, null);
  undo.onclick = () => {
    const index = history.findLastIndex(({ op, before }) => edits.get(op.id) === op && visible(op.item || before));
    if (index >= 0) {
      const [{ op, before }] = history.splice(index, 1);
      const replacement = change(op.id, before, false);
      const prior = history.findLast(entry => entry.op.id === op.id && entry.op.item === before);
      if (prior && replacement) prior.op = replacement;
    }
    updateControls();
  };

  const fileInput = find("[data-file]");
  find("[data-image]").onclick = () => fileInput.click();
  fileInput.onchange = async () => {
    const file = fileInput.files[0];
    fileInput.value = "";
    if (!file || !key) return;
    const opening = revision;
    try {
      if (file.size > 12_000_000 || !/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw Error();
      const bitmap = await createImageBitmap(file);
      if (opening !== revision) {
        bitmap.close();
        return;
      }
      const scale = Math.min(1, imageDimension / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext("2d", { alpha: false });
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const source = canvas.toDataURL("image/jpeg", .72);
      if (source.length > imageLimit) throw Error();
      const units = width / surface.getBoundingClientRect().width;
      if (add({ kind: "image", x: clamp(viewport.scrollLeft * units + (role === "student" ? 340 : 60), width - 200),
        y: clamp(viewport.scrollTop * units + 50, height - 200),
        h: Math.max(10, clamp(200 * canvas.height / canvas.width, 200)), source })) {
        status.textContent = "Image added.";
      }
    } catch {
      if (opening === revision) status.textContent = "Choose a smaller PNG, JPEG, WebP, or GIF image.";
    }
  };

  find("[data-export]").onclick = () => {
    const copy = surface.cloneNode(true);
    copy.removeAttribute("class");
    copy.removeAttribute("style");
    copy.setAttribute("width", width);
    copy.setAttribute("height", height);
    copy.querySelector("[data-preview]").remove();
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: "image/svg+xml" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = deck().page === 1 ? "classroom-board.svg" : `classroom-board-${deck().page}.svg`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  };

  function reset() {
    revision += 1;
    key = preparedCount = undefined;
    edits.clear();
    history.length = 0;
    clock = 0;
    selected = gesture = undefined;
    tool = "select";
    preview.replaceChildren();
    status.textContent = "";
    pageStatus.textContent = "";
    setZoom(0, true);
  }

  return {
    setPageLoader(loader) { loadPage = loader; },
    revision: () => revision,
    showPrepared(count, page = deck().page) {
      preparedCount = count;
      const target = Math.min(page, count);
      if (deck().page !== target || deck().total !== count) {
        change(deckId, { kind: "deck", page: target, total: count }, false);
      } else render();
    },
    prepare() { this.open(preparationRoom, "teacher"); },
    copyPreparation() {
      let source;
      try { source = JSON.parse(localStorage.getItem(preparationKey))?.edits; }
      catch { return "The prepared board could not be read."; }
      const additions = Array.isArray(source) ? source
        .map(cleanOperation).filter(op => op?.item && !edits.has(op.id)) : [];
      if (!additions.length) return "There are no new prepared items to copy.";
      const combined = [...edits.values(), ...additions];
      if (combined.length > itemLimit || JSON.stringify(combined).length > boardLimit) {
        return "There is not enough space on this board to copy the prepared items.";
      }
      merge(additions);
      send(additions);
      return "Prepared items copied to the shared whiteboard.";
    },
    saveToPreparation() {
      try {
        const saved = JSON.parse(localStorage.getItem(preparationKey));
        const previous = Array.isArray(saved?.edits) ? saved.edits.map(cleanOperation).filter(Boolean) : [];
        const oldDeck = previous.find(op => op.id === deckId)?.item;
        const existing = previous.filter(op => op.id !== deckId && op.item);
        const offset = existing.length || oldDeck?.total > 1 ? oldDeck?.total ?? 1 : 0;
        const { page, total } = deck();
        if (!validBoard(offset + total)) return "The preparation area is full.";
        const additions = [...edits.values()].filter(op => op.id !== deckId && op.item).map(op => {
          const board = boardOf(op.item) + offset;
          return { ...op, id: op.item.kind === "worksheet" ? worksheetId(board) : crypto.randomUUID(),
            item: { ...op.item, board } };
        });
        if (!additions.length && total === 1) return "The classroom whiteboard is empty.";
        const savedEdits = [...existing, ...additions, { id: deckId, actor, clock: Date.now(),
          item: { kind: "deck", page: offset + page, total: offset + total } }];
        if (savedEdits.length > itemLimit || JSON.stringify(savedEdits).length > boardLimit) {
          return "There is not enough space in preparation for these boards.";
        }
        localStorage.setItem(preparationKey, JSON.stringify({ updated: Date.now(), edits: savedEdits }));
        return "Class whiteboards saved to your preparation area.";
      } catch { return "This browser could not save the class whiteboards."; }
    },
    placeWorksheet(canvas, material) {
      for (const quality of [.9, .8, .67, .48, .3]) {
        const source = canvas.toDataURL("image/jpeg", quality);
        if (source.length <= worksheetLimit) {
          const current = worksheet();
          const size = current?.materialId === material.materialId ? current.size ?? 100 : 100;
          return Boolean(change(currentWorksheetId(), { kind: "worksheet", x: 0, y: 0,
            board: deck().page, source, ...material, size }));
        }
      }
      return false;
    },
    open(room, participantRole) {
      reset();
      role = participantRole;
      key = `${cachePrefix}${role}:${room}`;
      try {
        for (const savedKey of Object.keys(localStorage)) {
          if (!savedKey.startsWith(cachePrefix)) continue;
          let saved;
          try { saved = JSON.parse(localStorage.getItem(savedKey)); }
          catch { /* Skip malformed entries without interrupting board recovery. */ }
          if (!Number.isFinite(saved?.updated) ||
            (savedKey !== preparationKey && Date.now() - saved.updated > cacheLifetime)) {
            localStorage.removeItem(savedKey);
          } else if (savedKey === key) merge(saved.edits, false);
        }
      } catch { /* A peer can restore the board. */ }
      render();
    },
    close() {
      reset();
      render();
    },
    merge,
    snapshot: () => [...edits.values()],
  };
}
