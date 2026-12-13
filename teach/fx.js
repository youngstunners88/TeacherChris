// Command-center visuals: a three.js starfield, a sculta-modelled hologram,
// a mission clock and anime.js bursts. Everything here is decorative and
// optional: the classroom keeps working if WebGL or a module is unavailable.
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
const palette = [0x22e6ff, 0xff3df2, 0x9dff4a, 0xffb020, 0x8b5cff];
let anime;

function frameLoop(draw, fps = 30) {
  let last = 0, handle;
  const tick = now => {
    handle = requestAnimationFrame(tick);
    if (document.hidden || now - last < 1000 / fps) return;
    last = now;
    draw(now / 1000);
  };
  handle = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(handle);
}

function webglAvailable() {
  try { return Boolean(document.createElement("canvas").getContext("webgl2")); }
  catch { return false; }
}

async function starfield(THREE) {
  const canvas = document.createElement("canvas");
  canvas.className = "hud-stars";
  canvas.setAttribute("aria-hidden", "true");
  document.body.prepend(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: "low-power" });
  renderer.setPixelRatio(1);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, .1, 200);
  camera.position.z = 40;
  const count = innerWidth < 700 ? 500 : 1100;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const color = new THREE.Color();
  for (let i = 0; i < count; i++) {
    positions.set([(Math.random() - .5) * 160, (Math.random() - .5) * 100, (Math.random() - .5) * 120], i * 3);
    color.setHex(Math.random() < .7 ? 0xdff6ff : palette[i % palette.length]);
    colors.set([color.r, color.g, color.b], i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const stars = new THREE.Points(geometry, new THREE.PointsMaterial({
    size: .32, vertexColors: true, transparent: true, opacity: .85, depthWrite: false,
  }));
  scene.add(stars);
  const resize = () => {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  };
  addEventListener("resize", resize);
  resize();
  const draw = time => {
    stars.rotation.y = time * .012;
    stars.rotation.x = Math.sin(time * .05) * .04;
    renderer.render(scene, camera);
  };
  if (reduceMotion.matches) draw(0);
  else frameLoop(draw, 24);
}

async function hologram(THREE, host) {
  const response = await fetch(new URL("./vendor/hud/command-station.json", import.meta.url));
  if (!response.ok) return;
  const model = await response.json();
  const canvas = document.createElement("canvas");
  canvas.className = "hud-holo-canvas";
  canvas.setAttribute("aria-hidden", "true");
  host.append(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, .1, 50);
  camera.position.set(0, -5.4, 2.4);
  camera.lookAt(0, 0, 0);
  const station = new THREE.Group();
  const lines = new THREE.BufferGeometry();
  lines.setAttribute("position", new THREE.Float32BufferAttribute(model.segments, 3));
  station.add(new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: 0x22e6ff, transparent: true, opacity: .9 })));
  const dots = new THREE.BufferGeometry();
  dots.setAttribute("position", new THREE.Float32BufferAttribute(model.points, 3));
  station.add(new THREE.Points(dots, new THREE.PointsMaterial({
    color: 0xff6af5, size: .045, transparent: true, opacity: .75, depthWrite: false,
  })));
  const scanRing = new THREE.Mesh(new THREE.RingGeometry(2.3, 2.34, 96),
    new THREE.MeshBasicMaterial({ color: 0x9dff4a, transparent: true, opacity: .55, side: THREE.DoubleSide }));
  station.add(scanRing);
  station.scale.setScalar(1.75 / Math.max(1, model.scale));
  scene.add(station);
  const resize = () => {
    const { width, height } = host.getBoundingClientRect();
    renderer.setSize(Math.max(1, width), Math.max(1, height), false);
    camera.aspect = Math.max(1, width) / Math.max(1, height);
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(host);
  resize();
  const draw = time => {
    station.rotation.z = time * .35;
    station.rotation.x = Math.sin(time * .6) * .12;
    const sweep = (time * .45) % 1;
    scanRing.position.z = -2 + sweep * 4;
    scanRing.material.opacity = .6 * Math.sin(sweep * Math.PI);
    renderer.render(scene, camera);
  };
  if (reduceMotion.matches) draw(.8);
  else frameLoop(draw, 30);
}

function missionClock(element) {
  if (!element) return;
  const started = Date.now();
  const update = () => {
    const now = new Date();
    const elapsed = Math.floor((Date.now() - started) / 1000);
    const pad = value => String(value).padStart(2, "0");
    element.textContent = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())} · T+${pad(Math.floor(elapsed / 60))}:${pad(elapsed % 60)}`;
  };
  update();
  setInterval(update, 1000);
}

function bootSequence() {
  const panels = [...document.querySelectorAll("header, .lesson-main > *, #classroom > section:not([hidden]), aside > *")]
    .filter(element => element.offsetParent !== null);
  if (!anime || reduceMotion.matches || !panels.length) return;
  anime.animate(panels, {
    opacity: [0, 1], translateY: [18, 0], filter: ["blur(6px)", "blur(0px)"],
    duration: 700, delay: anime.stagger(70), ease: "outExpo",
    onComplete: () => panels.forEach(panel => { panel.style.removeProperty("filter"); panel.style.removeProperty("transform"); }),
  });
}

function burst(origin, amount, warning) {
  const rect = origin.getBoundingClientRect();
  const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
  const layer = document.createElement("div");
  layer.className = "hud-burst";
  layer.setAttribute("aria-hidden", "true");
  document.body.append(layer);
  const label = document.createElement("span");
  label.className = warning ? "hud-burst-label warning" : "hud-burst-label";
  label.textContent = warning ? "⚠ WARNING" : `+${amount}`;
  label.style.left = `${x}px`;
  label.style.top = `${y}px`;
  layer.append(label);
  const sparks = Array.from({ length: warning ? 10 : 10 + amount * 4 }, (_, index) => {
    const spark = document.createElement("i");
    spark.style.left = `${x}px`;
    spark.style.top = `${y}px`;
    spark.style.setProperty("--spark", warning ? "#ffb020" : ["#22e6ff", "#ff3df2", "#9dff4a", "#8b5cff"][index % 4]);
    layer.append(spark);
    return spark;
  });
  const cleanup = () => layer.remove();
  if (!anime || reduceMotion.matches) { setTimeout(cleanup, 900); return; }
  anime.animate(label, { translateY: [0, -70], scale: [.6, 1.25, 1], opacity: [1, 1, 0], duration: 1100, ease: "outQuart" });
  anime.animate(sparks, {
    translateX: () => anime.utils.random(-120, 120),
    translateY: () => anime.utils.random(-110, 60),
    scale: [1, 0], opacity: [1, 0],
    duration: () => anime.utils.random(600, 1000), ease: "outCirc",
    onComplete: cleanup,
  });
}

function watchAwards() {
  addEventListener("tc:award", ({ detail }) => {
    const button = detail.warning ? document.querySelector("#warning")
      : document.querySelector(`#actions [data-amount="${detail.amount}"]`);
    const student = document.querySelector(`#students [data-student-id="${CSS.escape(detail.studentId ?? "")}"]`);
    const origin = (document.activeElement?.closest?.("#actions") && button) || student || button;
    if (origin) burst(origin, detail.amount, detail.warning);
    const meter = document.querySelector(".goal");
    if (meter && !detail.warning) {
      meter.classList.remove("hud-pulse");
      void meter.offsetWidth;
      meter.classList.add("hud-pulse");
    }
  });
}

export async function mountFx(role) {
  document.documentElement.classList.add("hud-ready", `hud-${role}`);
  missionClock(document.querySelector("[data-mission-clock]"));
  try { anime = await import("./vendor/anime-4.5.0/anime.esm.min.js"); }
  catch { anime = undefined; }
  bootSequence();
  if (role === "teacher") watchAwards();
  if (!webglAvailable()) return;
  try {
    const THREE = await import("./vendor/three-0.160.1/three.module.min.js");
    await starfield(THREE);
    const holo = document.querySelector("[data-hologram]");
    if (holo) await hologram(THREE, holo);
  } catch { /* The static backdrop stays in place without WebGL. */ }
}
