export function adjustableCamera(tile, name, layout) {
  tile.classList.add("adjustable-camera");
  const title = document.createElement("div");
  title.className = "camera-tile-title";
  const move = document.createElement("button");
  move.type = "button";
  move.textContent = name;
  move.setAttribute("aria-label", `Move ${name.toLowerCase()} camera`);
  move.title = "Drag to move, or use the arrow keys";
  const dock = document.createElement("button");
  dock.type = "button";
  dock.textContent = "Dock";
  dock.setAttribute("aria-label", `Dock ${name.toLowerCase()} camera`);
  title.append(move, dock);
  const resize = document.createElement("button");
  resize.type = "button";
  resize.className = "camera-tile-resize";
  resize.textContent = "◢";
  resize.setAttribute("aria-label", `Resize ${name.toLowerCase()} camera`);
  resize.title = "Drag to resize, or use the arrow keys";
  tile.prepend(title);
  tile.append(resize);

  const clamp = (value, max, min = 0) => Math.max(min, Math.min(value, max));
  let gesture;

  function apply() {
    const floating = Number.isFinite(layout.x);
    const maxWidth = Math.min(560, document.documentElement.clientWidth - 16);
    const width = clamp(layout.width || 160, maxWidth, 120);
    tile.style.width = `${width}px`;
    tile.classList.toggle("camera-floating", floating);
    dock.hidden = !floating;
    if (floating) {
      const maxX = document.documentElement.clientWidth - tile.offsetWidth - 4;
      const maxY = document.documentElement.clientHeight - tile.offsetHeight - 4;
      tile.style.left = `${clamp(layout.x, maxX)}px`;
      tile.style.top = `${clamp(layout.y, maxY)}px`;
    }
  }

  function adjust(kind, x, y, start) {
    if (kind === "move") {
      layout.x = start.left + x;
      layout.y = start.top + y;
    } else {
      const delta = Math.abs(x) > Math.abs(y) ? x : y * 16 / 9;
      layout.width = clamp(start.width + delta, Math.min(560, document.documentElement.clientWidth - 16), 120);
    }
    apply();
    if (Number.isFinite(layout.x)) {
      layout.x = tile.offsetLeft;
      layout.y = tile.offsetTop;
    }
  }

  for (const [handle, kind] of [[move, "move"], [resize, "resize"]]) {
    handle.onpointerdown = event => {
      if (!event.isPrimary || event.button !== 0) return;
      gesture = { x: event.clientX, y: event.clientY, start: tile.getBoundingClientRect() };
      handle.setPointerCapture(event.pointerId);
      handle.focus({ preventScroll: true });
      event.preventDefault();
    };
    handle.onpointermove = event => {
      if (!gesture || !handle.hasPointerCapture(event.pointerId)) return;
      const x = event.clientX - gesture.x, y = event.clientY - gesture.y;
      if (Math.abs(x) + Math.abs(y) > 3) adjust(kind, x, y, gesture.start);
    };
    handle.onlostpointercapture = () => { gesture = undefined; };
    handle.onkeydown = event => {
      const offset = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[event.key];
      if (!offset) return;
      event.preventDefault();
      adjust(kind, ...offset, tile.getBoundingClientRect());
    };
  }
  dock.onclick = () => {
    delete layout.x;
    delete layout.y;
    apply();
    move.focus();
  };
  const controller = new AbortController();
  window.addEventListener("resize", apply, { signal: controller.signal });
  return { apply, dispose: () => controller.abort() };
}
