import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { verifyPreparedLesson } from "./prepared-lesson-smoke.mjs";

const { LIVEKIT_BIN, LIVEKIT_CLIENT, REWARDS_SRC, CHROME_BIN = "/usr/bin/chromium",
  CLASSROOM_SERVICE_URL = "https://teacherchris-classroom.vercel.app" } = process.env;
const deployed = process.env.DEPLOYED === "1";
const recordingFixture = !deployed && process.env.RECORDING_BROWSER_FIXTURE === "1";
const replayOrigin = "https://replay.example.test";
const signingKey = "replay-fixture-key";
const accessKey = "services-fixture-key";
const replayWorker = recordingFixture ? (await import("../replay/worker.mjs")).default : null;
const bucket = recordingFixture ? (await import("./replay-smoke.mjs")).memoryBucket() : null;
if (deployed && !CLASSROOM_SERVICE_URL.startsWith("https://")) {
  throw new Error("Use an HTTPS classroom service for the live test.");
}
if (!deployed && (!LIVEKIT_BIN || !LIVEKIT_CLIENT || !REWARDS_SRC)) {
  throw new Error("Set LIVEKIT_BIN, LIVEKIT_CLIENT and REWARDS_SRC for the local test.");
}
const origin = deployed ? "https://youngstunners88.github.io" : "http://127.0.0.1:8844";
const tokenService = deployed ? CLASSROOM_SERVICE_URL.replace(/\/$/, "") : "http://127.0.0.1:8845";
const livekitURL = "ws://127.0.0.1:7880";
const sdkURL = "https://cdn.jsdelivr.net/npm/livekit-client@2.26.3/dist/livekit-client.umd.min.js";
const syntheticRoster = source => source.replace(/(name:\s*")[^"]+(")/g, '$1Synthetic Learner$2');
const disableSync = source => source + "\nwindow.REWARDS_CONFIG.sync.enabled = false;\n";
const teacherRoot = fileURLToPath(new URL("..", import.meta.url));
const types = { ".html": "text/html", ".json": "application/json", ".js": "application/javascript", ".mjs": "application/javascript", ".css": "text/css",
  ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml" };
let rewardsRequests = 0;
// The room uses its own Rewards fork. The tests give it the upstream demo
// classes and a synthetic copy of the upstream roster.
const forkPrefix = "/TeacherChris/rewards/";
const forkConfig = source => source + "\nwindow.REWARDS_CONFIG.classes = null;\n";
const server = createServer(async (request, response) => {
  const path = new URL(request.url, origin).pathname;
  const isRewards = path.startsWith("/Rewards/");
  const root = resolve(isRewards ? REWARDS_SRC : teacherRoot);
  const relative = isRewards ? path.slice(9) : path.replace(/^\/TeacherChris\//, "");
  const file = resolve(root, relative.endsWith("/") || !relative ? relative + "index.html" : relative);
  if (!file.startsWith(root + "/")) return response.writeHead(404).end();
  const isFork = path.startsWith(forkPrefix);
  if (isRewards || isFork) rewardsRequests += 1;
  try {
    let value = await readFile(file);
    if (isFork && relative === "rewards/config.js") value = forkConfig(value.toString());
    if (isFork && relative === "rewards/students.js") value = syntheticRoster(await readFile(resolve(REWARDS_SRC, "students.js"), "utf8"));
    if (isRewards && relative === "config.js") {
      value = disableSync(value.toString());
    }
    if (isRewards && relative === "students.js") {
      const source = value.toString();
      // Rewards still initializes its own tiers and rosters, with fixture labels only.
      value = syntheticRoster(source);
    }
    response.writeHead(200, { "Content-Type": types[extname(file)] || "application/octet-stream" }).end(value);
  } catch { response.writeHead(404).end(); }
});
const children = [];
function launch(command, args, env = process.env) {
  const child = spawn(command, args, { env, stdio: "ignore" });
  children.push(child);
  return child;
}
function launchSFU() {
  return launch(LIVEKIT_BIN, ["--dev", "--bind", "127.0.0.1"]);
}
async function healthy(url, options) {
  for (let attempt = 0; attempt < 80; attempt++) {
    try { return await fetch(url, options); }
    catch { await new Promise(resolve => setTimeout(resolve, 100)); }
  }
  throw new Error("A local test service did not start.");
}
const browsers = [];
async function profile(executablePath = CHROME_BIN, touch = false) {
  const browser = await chromium.launch({ executablePath, headless: !recordingFixture, args: [
    "--no-sandbox", "--use-fake-device-for-media-stream",
    ...(!recordingFixture ? ["--use-fake-ui-for-media-stream"] : []),
    "--auto-select-tab-capture-source-by-title=Classroom capture fixture", "--enable-usermedia-screen-capturing",
    ...(recordingFixture ? ["--auto-accept-this-tab-capture", "--window-size=1440,960"] : []),
  ] });
  browsers.push(browser);
  const context = await browser.newContext({ hasTouch: touch, permissions: ["clipboard-read", "clipboard-write", "camera", "microphone"] });
  // The regression covers every control, so open the teacher's "All tools" view.
  await context.addInitScript(() => { try { localStorage.setItem("tc.ui.full", "1"); } catch { /* Opaque origins. */ } });
  await context.route("https://**/*", async route => {
    const url = new URL(route.request().url());
    if (recordingFixture && url.origin === replayOrigin) {
      const data = route.request().postDataBuffer();
      const headers = await route.request().allHeaders();
      if (data) headers["content-length"] = String(data.length);
      const result = await replayWorker.fetch(new Request(url, { method: route.request().method(), headers, body: data ?? undefined }),
        { RECORDINGS: bucket, CLASSROOM_ORIGIN: origin, REPLAY_SIGNING_KEY: signingKey });
      if (result.status === 201 && process.env.RECORDING_FIXTURE_OUTPUT) await writeFile(process.env.RECORDING_FIXTURE_OUTPUT, data);
      return route.fulfill({ status: result.status, headers: Object.fromEntries(result.headers),
        body: Buffer.from(await result.arrayBuffer()) });
    }
    if (route.request().url() === sdkURL) {
      if (deployed) return route.continue();
      return route.fulfill({ contentType: "application/javascript",
        headers: { "access-control-allow-origin": "*" }, body: await readFile(LIVEKIT_CLIENT) });
    }
    if (!deployed) return route.abort();
    if (url.origin === origin && url.pathname.startsWith(forkPrefix)) {
      rewardsRequests += 1;
      const name = url.pathname.slice(forkPrefix.length);
      if (name === "students.js") {
        const upstream = await route.fetch({ url: origin + "/Rewards/students.js" });
        return route.fulfill({ response: upstream, body: syntheticRoster(await upstream.text()) });
      }
      if (name === "config.js") {
        const body = process.env.PAGES_ROOT ? await readFile(resolve(process.env.PAGES_ROOT, "rewards/config.js"), "utf8")
          : await (await route.fetch()).text();
        return route.fulfill({ contentType: "application/javascript", body: forkConfig(body) });
      }
    }
    // PAGES_ROOT tests a local checkout against the live classroom service before publishing.
    if (process.env.PAGES_ROOT && url.origin === origin && url.pathname.startsWith("/TeacherChris/")) {
      const file = resolve(process.env.PAGES_ROOT, url.pathname.slice("/TeacherChris/".length) || "index.html");
      const target = file.endsWith("/") || !extname(file) ? resolve(file, "index.html") : file;
      try {
        return route.fulfill({ contentType: types[extname(target)] || "application/octet-stream", body: await readFile(target) });
      } catch { return route.fulfill({ status: 404, body: "" }); }
    }
    if (url.origin === origin && url.pathname.startsWith("/Rewards/")) {
      rewardsRequests += 1;
      const transform = { "/Rewards/config.js": disableSync, "/Rewards/students.js": syntheticRoster }[url.pathname];
      if (transform) {
        const response = await route.fetch();
        if (!response.ok()) return route.abort();
        return route.fulfill({ response, body: transform(await response.text()) });
      }
      return route.continue();
    }
    if (url.origin === origin || url.origin === new URL(tokenService).origin ||
        url.hostname.endsWith(".livekit.cloud")) return route.continue();
    return route.abort();
  });
  if (deployed) await context.addInitScript(() => {
    const sockets = new Set();
    window.WebSocket = new Proxy(window.WebSocket, {
      construct(target, args, newTarget) {
        const socket = Reflect.construct(target, args, newTarget);
        if (new URL(socket.url).hostname.endsWith(".livekit.cloud")) {
          sockets.add(socket);
          socket.addEventListener("close", () => sockets.delete(socket), { once: true });
        }
        return socket;
      },
    });
    window.dropClassroomTestConnection = () => {
      const open = [...sockets].filter(socket => socket.readyState === WebSocket.OPEN);
      for (const socket of open) socket.close(4000);
      return open.length;
    };
  });
  const capture = await context.newPage();
  await capture.setContent("<title>Classroom capture fixture</title><h1>Synthetic presentation</h1>");
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  return { context, page, capture };
}

async function displayed(page, text) {
  try {
    await page.getByText(text, { exact: true }).first().waitFor();
  } catch (error) {
    const status = await page.locator("#lesson-status, [data-call-status]").allTextContents().catch(() => []);
    throw new Error(`Expected "${text}". Classroom status: ${status.filter(Boolean).join(" / ")}`, { cause: error });
  }
}

async function put(page, text, button = "Add text") {
  await page.getByLabel("Board text or card").fill(text);
  await page.getByRole("button", { name: button, exact: true }).click();
}

async function share(sender, receiver, name) {
  await sender.getByRole("button", { name: "Share screen", exact: true }).click();
  await receiver.locator(`[aria-label="${name} is sharing a screen"] video`).waitFor();
  await receiver.waitForFunction(label => {
    const video = document.querySelector(`[aria-label="${label} is sharing a screen"] video`);
    return video?.videoWidth > 0 && video.readyState >= 2;
  }, name);
  await sender.getByRole("button", { name: "Stop sharing" }).click();
  await receiver.locator(`[aria-label="${name} is sharing a screen"]`).waitFor({ state: "hidden" });
}

const preparedCase = (teacher, student, traffic) => verifyPreparedLesson({
  teacher, student, file: process.env.PREPARED_LESSON_FILE,
  references: process.env.PRIVATE_REFERENCE_FILES?.split("\n"), displayed, put, traffic,
});

async function smoke() {
  let sfu;
  if (!deployed) {
    await new Promise(resolve => server.listen(8844, "127.0.0.1", resolve));
    sfu = launchSFU();
    launch(process.execPath, [resolve(teacherRoot, "classroom/server.mjs")], {
      ...process.env, CLASSROOM_ORIGIN: origin, PORT: "8845", LIVEKIT_URL: livekitURL,
      LIVEKIT_API_KEY: "devkey", LIVEKIT_API_SECRET: "secret",
      ...(recordingFixture && { REPLAY_WORKER_URL: replayOrigin, REPLAY_SIGNING_KEY: signingKey, CLASSROOM_TEACHER_KEY: accessKey }),
    });
    await healthy("http://127.0.0.1:7880");
  }
  const open = await healthy(tokenService + "/classrooms", { method: "POST", headers: { Origin: origin } });
  assert.equal(open.status, 201);
  const noInvite = await fetch(tokenService + "/session", { method: "POST", headers: { Origin: origin } });
  assert.equal(noInvite.status, 401);
  const foreign = await fetch(tokenService + "/session", {
    method: "OPTIONS", headers: { Origin: "https://example.com", "Access-Control-Request-Method": "POST" },
  });
  assert.equal(foreign.status, 403);
  const { page: teacher, capture: teacherCapture } = await profile();
  const ideaTitle = "Synthetic picture prompts";
  const ideaPrompt = "Name three synthetic actions";
  const ideaLink = "https://example.com/synthetic-idea";
  const ideasStorage = page => page.evaluate(() => Object.keys(localStorage)
    .filter(key => key.startsWith("teacherchris.lessonIdeas.v1:"))
    .map(key => localStorage.getItem(key)));
  const ideasPanel = teacher.locator("#lesson-ideas");
  const draftLink = teacher.getByLabel("Exercise link", { exact: true });
  const draftPrompt = teacher.getByLabel("Warm-up prompt", { exact: true });
  const ideaPreview = teacher.getByRole("dialog", { name: "Apply idea to lesson draft" });
  const ideaTraffic = [];
  await teacher.exposeFunction("recordClassroomText", (topic, body) => ideaTraffic.push({ topic, body }));
  await teacher.addInitScript(() => {
    document.addEventListener("load", event => {
      if (!event.target.src?.includes("/livekit-client@")) return;
      window.LivekitClient.Room = new Proxy(window.LivekitClient.Room, {
        construct(target, args, newTarget) {
          const room = Reflect.construct(target, args, newTarget);
          const participant = room.localParticipant;
          const send = participant.sendText;
          participant.sendText = function (body, options) {
            void window.recordClassroomText(options.topic, body);
            return send.call(this, body, options);
          };
          return room;
        },
      });
    }, true);
  });
  const portfolio = await teacher.context().newPage();
  await portfolio.setViewportSize({ width: 390, height: 800 });
  await portfolio.goto(origin + "/TeacherChris/");
  assert.equal(await portfolio.locator('link[href="./portfolio.css"]').count(), 1);
  assert.equal(await portfolio.locator('script[src*="tailwindcss"]').count(), 0);
  assert.match(await portfolio.evaluate(() => getComputedStyle(document.body).fontFamily), /Inter/);
  await portfolio.locator("#menuBtn").click();
  await portfolio.locator("#mobileMenu.open").waitFor();
  await portfolio.locator("#closeMenu").click();
  await portfolio.locator("#mobileMenu.open").waitFor({ state: "detached" });
  await portfolio.getByAltText("Classroom at BellPeak English Academy").click();
  await portfolio.locator("#lightbox.active").waitFor();
  await portfolio.keyboard.press("Escape");
  await portfolio.locator("#lightbox.active").waitFor({ state: "detached" });
  await portfolio.close();
  console.log("Local portfolio CSS, menu, and lightbox passed.");
  const { page: student } = await profile(process.env.STUDENT_CHROME_BIN, Boolean(process.env.PREPARED_LESSON_FILE));
  await student.addInitScript(() => {
    document.addEventListener("load", event => {
      if (!event.target.src?.includes("/livekit-client@")) return;
      window.LivekitClient.Room = new Proxy(window.LivekitClient.Room, {
        construct(target, args, newTarget) {
          const room = Reflect.construct(target, args, newTarget);
          const participant = room.localParticipant;
          const send = participant.sendText;
          participant.sendText = async function (body, options) {
            const result = await send.call(this, body, options);
            if (options?.topic === "tc.arcade") await send.call(this, body, options);
            return result;
          };
          return room;
        },
      });
    }, true);
  });
  let customRequests = 0;
  student.on("request", request => {
    if (new URL(request.url()).hostname === "classroom.example") customRequests += 1;
  });
  const alternateInvite = new URLSearchParams({ service: "https://classroom.example", invite: "sample.invitation" });
  await student.goto(origin + "/TeacherChris/teach/student.html#" + alternateInvite);
  await student.getByRole("button", { name: "Join classroom", exact: true }).waitFor();
  assert.equal(customRequests, 0);
  assert.ok(!student.url().includes("#"));
  await teacher.goto(origin + "/TeacherChris/teach/");
  await teacher.getByRole("heading", { name: "Prepare whiteboard" }).waitFor();
  assert.equal(await teacher.getByRole("button", { name: "Start a call", exact: true }).isVisible(), false);
  await put(teacher, "Private prepared card", "Add to tray");
  const materials = teacher.locator("#lesson-materials");
  const worksheet = page => page.locator('[data-items] image[aria-label="Worksheet page"]');
  const materialName = "synthetic-private-worksheet.pdf";
  const printFixture = await teacher.context().newPage();
  await printFixture.setContent(`<h1>Synthetic worksheet page one</h1>
    <h1 style="break-before:page">Synthetic worksheet page two</h1>`);
  const worksheetFile = await printFixture.pdf();
  await printFixture.close();
  await materials.locator("summary").click();
  await materials.getByLabel("Upload PDF or worksheet image").setInputFiles({
    name: materialName, mimeType: "application/pdf", buffer: worksheetFile,
  });
  await materials.getByText("of 2", { exact: true }).waitFor();
  await materials.getByRole("button", { name: "Show page on whiteboard" }).click();
  await worksheet(teacher).waitFor();
  const firstWorksheet = await worksheet(teacher).getAttribute("href");
  const nextWhiteboard = teacher.getByRole("button", { name: "Next whiteboard", exact: true });
  const previousWhiteboard = teacher.getByRole("button", { name: "Previous whiteboard", exact: true });
  const view = teacher.locator(".board-viewport");
  await nextWhiteboard.click();
  await displayed(teacher, "Whiteboard 2 of 2");
  assert.equal(await worksheet(teacher).count(), 0);
  assert.equal(await teacher.getByText("Private prepared card", { exact: true }).count(), 0);
  await view.evaluate(element => {
    element.scrollLeft = element.scrollWidth * .65;
    element.scrollTop = element.scrollHeight * .65;
  });
  await put(teacher, "Notes in the lower-right workspace");
  const distant = teacher.locator(".board-sheet text").filter({ hasText: "Notes in the lower-right" });
  const location = await distant.evaluate(node => ({
    x: Number(node.getAttribute("x")), y: Number(node.getAttribute("y")),
  }));
  assert.ok(location.x > 960 && location.y > 540);
  await previousWhiteboard.click();
  await teacher.reload();
  await displayed(teacher, "Private prepared card");
  assert.equal(await worksheet(teacher).getAttribute("href"), firstWorksheet);
  await materials.locator("summary").click();
  await materials.getByText("of 2", { exact: true }).waitFor();
  assert.equal(await materials.locator("option:checked").textContent(), materialName);
  await teacher.getByRole("button", { name: "New 1-on-1 class" }).click();
  await teacher.getByLabel("Student name").fill("Synthetic Sky");
  await teacher.getByRole("button", { name: "Create class" }).click();
  await teacher.getByRole("button", { name: "Goal settings" }).click();
  const rewards = teacher.frameLocator("#rewards");
  await rewards.getByRole("heading", { name: /Dance-break goals/ }).waitFor();
  await rewards.getByLabel("First goal points").fill("10");
  await rewards.getByRole("button", { name: "Save", exact: true }).click();
  await teacher.locator("#full-rewards summary").click();
  if (!deployed || CLASSROOM_SERVICE_URL !== "https://teacherchris-classroom.vercel.app") {
    await teacher.locator("#legacy-call summary").click();
    await teacher.getByRole("button", { name: "Classroom service settings" }).click();
    await teacher.getByLabel("Classroom service URL").fill(tokenService);
    await teacher.getByRole("button", { name: "Save service" }).click();
  }
  if (process.env.PREPARED_ONLY === "1") return preparedCase(teacher, student, ideaTraffic);
  await teacher.getByRole("button", { name: "Schedule lesson", exact: true }).click();
  const startsAt = new Date(Date.now() + 10 * 60 * 1000);
  const localDate = new Date(startsAt - startsAt.getTimezoneOffset() * 60 * 1000).toISOString().slice(0, 16);
  await teacher.getByLabel("Starts", { exact: true }).fill(localDate);
  await teacher.getByRole("button", { name: "Create lesson invite" }).click();
  await teacher.getByRole("button", { name: "Copy lesson invite" }).click();
  await displayed(teacher, "Student invite copied.");
  const scheduledInvite = await teacher.evaluate(() => navigator.clipboard.readText());
  const waiting = await student.context().newPage();
  await waiting.goto(scheduledInvite);
  await waiting.getByText(/^Classroom opens /).waitFor();
  if (!deployed || process.env.ARCADE === "1") {
    await waiting.getByText(/^Class starts in /).waitFor();
    await waiting.getByRole("button", { name: "Quick math" }).click();
    const question = waiting.locator("[data-question]");
    const numbers = (await question.textContent()).match(/\d+/g).map(Number);
    await waiting.getByRole("spinbutton").fill(String(numbers[0] + numbers[1]));
    await waiting.getByRole("spinbutton").press("Enter");
    await displayed(waiting, "Correct! Try the next one.");
    assert.equal(await waiting.locator("[data-arcade]").isVisible(), false);
    await waiting.reload();
    await waiting.getByText(/^Class starts in /).waitFor();
    const soon = await fetch(tokenService + "/classrooms", {
      method: "POST", headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ startsAt: Date.now() + 4_000 }),
    }).then(response => response.json());
    const soonInvite = new URL(origin + "/TeacherChris/teach/student.html");
    soonInvite.hash = new URLSearchParams({ service: tokenService, invite: soon.student });
    await waiting.goto(soonInvite.href);
    await waiting.getByText(/^Class starts in /).waitFor();
    await displayed(waiting, "Call connected.");
    assert.equal(await waiting.locator("[data-greenroom]").isVisible(), false);
    assert.equal(await waiting.locator("[data-arcade]").isVisible(), true);

  }
  await waiting.close();
  await teacher.getByRole("button", { name: "Start lesson", exact: true }).click();
  await displayed(teacher, "Call connected.");
  assert.equal(await teacher.getByLabel("Teacher access key").count(), 0);
  console.log("One-click classroom start and scheduled invite waiting passed.");
  await teacher.getByRole("region", { name: "Whiteboard" }).waitFor();
  await teacher.getByText("Card tray", { exact: true }).waitFor();
  await ideasPanel.locator("summary").click();
  await ideasPanel.getByLabel("Idea title").fill(ideaTitle);
  await ideasPanel.getByLabel("Teaching prompt").fill("Name three actions");
  await ideasPanel.getByRole("button", { name: "Save idea", exact: true }).click();
  await ideasPanel.getByLabel("Find ideas").fill("missing idea");
  assert.equal(await ideasPanel.getByRole("button", { name: "Edit idea" }).isDisabled(), true);
  await ideasPanel.getByLabel("Find ideas").fill("THREE ACTIONS");
  await ideasPanel.getByRole("button", { name: "Edit idea" }).click();
  await ideasPanel.getByLabel("Teaching prompt").fill(ideaPrompt);
  await ideasPanel.getByLabel("Optional exercise link").fill(ideaLink);
  await ideasPanel.getByRole("button", { name: "Save changes", exact: true }).click();
  const originalIdeas = await ideasStorage(teacher);
  assert.equal(originalIdeas.length, 1);
  assert.equal(JSON.parse(originalIdeas[0]).prompt, ideaPrompt);
  await put(teacher, "Late join sample");
  await teacher.getByRole("button", { name: "Copy student invite" }).click();
  await displayed(teacher, "Student invite copied.");
  const invite = await teacher.evaluate(() => navigator.clipboard.readText());
  assert.match(invite, /student\.html#service=/);
  assert.notEqual(invite, scheduledInvite);
  assert.deepEqual([...new URLSearchParams(new URL(invite).hash.slice(1)).keys()], ["service", "invite"]);
  for (const value of [ideaTitle, ideaPrompt, ideaLink]) assert.ok(!decodeURIComponent(invite).includes(value));
  const beforeStudent = rewardsRequests;
  await student.goto(invite);
  await displayed(student, "Call connected.");
  await displayed(student, "Late join sample");
  assert.equal(rewardsRequests, beforeStudent);
  assert.equal(await student.locator("#rewards, #lesson-notes, #lesson-ideas, #lesson-materials, #class-picker, #actions, #goal-settings").count(), 0);
  assert.deepEqual(await ideasStorage(student), []);
  assert.equal(await student.evaluate(() => typeof window.TeacherChrisRoom), "undefined");
  assert.ok(!student.url().includes("#"));
  assert.equal(await worksheet(student).count(), 0);
  assert.equal(await student.getByText("Private prepared card", { exact: true }).count(), 0);
  assert.ok(!decodeURIComponent(invite).includes(materialName));
  assert.equal(await student.evaluate(async () => (await indexedDB.databases())
    .some(database => database.name === "teacherchris.lessonMaterials")), false);
  await teacher.getByRole("button", { name: "Copy prepared board" }).click();
  await displayed(student, "Private prepared card");
  await worksheet(student).waitFor();
  assert.equal(await worksheet(student).getAttribute("href"), firstWorksheet);
  await nextWhiteboard.click();
  await displayed(student, "Whiteboard 2 of 2");
  assert.equal(await worksheet(student).count(), 0);
  await student.locator(".board-sheet").getByText("Notes in the lower-right", { exact: false })
    .waitFor({ state: "attached" });
  await put(teacher, "Saved on the second board only");
  await previousWhiteboard.click();
  await displayed(student, "Whiteboard 1 of 2");
  assert.equal(await student.getByText("Saved on the second board only", { exact: true }).count(), 0);
  const draw = async (page, color) => {
    await page.getByRole("button", { name: "Pen", exact: true }).click();
    await page.getByLabel("Ink color").selectOption(color);
    const sheet = page.locator(".board-viewport");
    await sheet.scrollIntoViewIfNeeded();
    const box = await sheet.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + 42);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 35, box.y + 60, { steps: 5 });
    await page.mouse.up();
  };
  const ink = page => page.locator("[data-items] polyline");
  await draw(teacher, "2");
  await ink(student).waitFor();
  assert.equal(await ink(student).getAttribute("stroke"), "#af4351");
  const previous = teacher.getByRole("button", { name: "Previous PDF page", exact: true });
  const next = teacher.getByRole("button", { name: "Next PDF page", exact: true });
  assert.ok(await previous.isDisabled());
  await next.click();
  await student.waitForFunction(first => {
    const image = document.querySelector('[data-items] image[aria-label="Worksheet page"]');
    return image && image.getAttribute("href") !== first;
  }, firstWorksheet);
  assert.equal(await worksheet(student).getAttribute("href"), await worksheet(teacher).getAttribute("href"));
  assert.ok(await next.isDisabled());
  assert.equal(await ink(student).count(), 0);
  await draw(student, "3");
  await ink(teacher).waitFor();
  assert.equal(await ink(teacher).getAttribute("stroke"), "#38704e");
  await student.getByRole("button", { name: "Undo my edit" }).click();
  await ink(teacher).waitFor({ state: "detached" });
  await previous.click();
  await ink(student).waitFor();
  assert.equal(await ink(student).getAttribute("stroke"), "#af4351");
  const size = teacher.getByRole("slider", { name: "Worksheet size" });
  await size.fill("75");
  await student.waitForFunction(() =>
    document.querySelector("[data-items] polyline")?.parentElement.getAttribute("transform")?.includes("scale(0.75)"));
  await size.fill("100");
  for (let clicks = 0; clicks < 6; clicks++) {
    await teacher.getByRole("button", { name: "Zoom in", exact: true }).click();
  }
  assert.equal(await teacher.locator("[data-zoom]").textContent(), "800%");
  assert.equal(await student.locator("[data-zoom]").textContent(), "100%");
  assert.ok(await teacher.locator(".board-viewport").evaluate(element => element.scrollWidth > element.clientWidth));
  await teacher.getByRole("button", { name: "Reset view" }).click();
  await next.click();
  await student.getByText("Page 2 of 2", { exact: true }).waitFor();
  assert.equal(await ink(student).count(), 0);
  await student.getByLabel("Ink color").selectOption("0");
  console.log("Multiple shared boards, expansive workspace, 800% zoom, and PDF paging with page-specific ink passed.");
  const studentKey = new URLSearchParams(new URL(invite).hash.slice(1)).get("invite");
  const studentSession = await fetch(tokenService + "/session", { method: "POST", headers: {
    Origin: origin, Authorization: "Bearer " + studentKey,
  } });
  assert.equal(studentSession.status, 200);
  const currentRoom = await studentSession.json();
  assert.equal(currentRoom.role, "student");
  const scheduledKey = new URLSearchParams(new URL(scheduledInvite).hash.slice(1)).get("invite");
  const roomFromInvite = key => JSON.parse(Buffer.from(key.split(".")[0], "base64url")).room;
  assert.notEqual(currentRoom.room, roomFromInvite(scheduledKey));
  console.log("One invite, student isolation, and late join passed.");

  await Promise.all([put(teacher, "Teacher concurrent"), put(student, "Student concurrent")]);
  await displayed(teacher, "Student concurrent");
  await displayed(student, "Teacher concurrent");
  await student.getByRole("button", { name: "Undo my edit" }).click();
  await teacher.getByText("Student concurrent", { exact: true }).waitFor({ state: "hidden" });
  await displayed(student, "Teacher concurrent");
  await put(student, "Movable image card", "Add to tray");
  const card = teacher.locator("[data-tray] button").getByText("Movable image card");
  await card.scrollIntoViewIfNeeded();
  const cardBox = await card.boundingBox();
  const board = await teacher.locator(".board-viewport").boundingBox();
  await teacher.mouse.move(cardBox.x + 15, cardBox.y + 10);
  await teacher.mouse.down();
  await teacher.mouse.move(board.x + board.width * .42, board.y + board.height * .44, { steps: 10 });
  await teacher.mouse.up();
  await student.locator(".board-sheet text").filter({ hasText: "Movable image card" }).waitFor();
  await student.getByRole("button", { name: "Pen", exact: true }).click();
  await student.locator(".board-viewport").scrollIntoViewIfNeeded();
  const studentBoard = await student.locator(".board-viewport").boundingBox();
  await student.mouse.move(studentBoard.x + 25, studentBoard.y + 110);
  await student.mouse.down();
  await student.mouse.move(studentBoard.x + 140, studentBoard.y + 160, { steps: 15 });
  await student.mouse.up();
  await teacher.locator("[data-items] polyline").waitFor();
  const png = await teacher.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 32;
    const context = canvas.getContext("2d");
    context.fillStyle = "#298577";
    context.fillRect(0, 0, 32, 32);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await teacher.locator("#classroom input[type=file]").setInputFiles({
    name: "sample.png", mimeType: "image/png", buffer: Buffer.from(png, "base64"),
  });
  await displayed(teacher, "Image added.");
  await student.locator("[data-items] image:not([aria-label])").waitFor();
  const download = student.waitForEvent("download");
  await student.getByRole("button", { name: "Save board" }).click();
  assert.equal((await download).suggestedFilename(), "classroom-board.svg");
  const pen = await student.context().newCDPSession(student);
  await student.locator(".board-viewport").scrollIntoViewIfNeeded();
  const rect = await student.locator(".board-viewport").boundingBox();
  const x = Math.round(rect.x + 45), y = Math.round(rect.y + 85);
  await pen.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  await pen.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + 45, y: y + 25 }] });
  await pen.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await teacher.locator("[data-items] polyline").nth(1).waitFor();
  await pen.send("Input.dispatchMouseEvent", { type: "mousePressed", pointerType: "pen", x, y, button: "left", buttons: 1, clickCount: 1 });
  await pen.send("Input.dispatchMouseEvent", { type: "mouseMoved", pointerType: "pen", x: x + 75, y: y + 55, buttons: 1 });
  await pen.send("Input.dispatchMouseEvent", { type: "mouseReleased", pointerType: "pen", x: x + 75, y: y + 55, button: "left", buttons: 0, clickCount: 1 });
  await teacher.locator("[data-items] polyline").nth(2).waitFor();
  const secondWorksheet = await worksheet(student).getAttribute("href");
  await materials.getByLabel("Upload PDF or worksheet image").setInputFiles({
    name: "synthetic-worksheet.png", mimeType: "image/png", buffer: Buffer.from(png, "base64"),
  });
  await materials.getByRole("button", { name: "Show page on whiteboard" }).click();
  await student.waitForFunction(previous => {
    const image = document.querySelector('[data-items] image[aria-label="Worksheet page"]');
    return image && image.getAttribute("href") !== previous;
  }, secondWorksheet);
  assert.equal(await worksheet(student).getAttribute("href"), await worksheet(teacher).getAttribute("href"));
  console.log("Concurrent edits, own undo, card drag, mouse, touch, stylus, image, and export passed.");

  await teacher.getByRole("button", { name: "Turn on camera" }).click();
  await student.locator('[aria-label="Teacher camera"] video').waitFor();
  await student.getByRole("button", { name: "Turn on camera" }).click();
  const studentTile = teacher.locator('[aria-label="Student camera"]');
  await studentTile.locator("video").waitFor();
  const moveTile = studentTile.getByRole("button", { name: "Move student camera" });
  const tileBefore = await studentTile.boundingBox();
  const handle = await moveTile.boundingBox();
  await teacher.mouse.move(handle.x + 12, handle.y + 10);
  await teacher.mouse.down();
  await teacher.mouse.move(handle.x + 140, handle.y + 80, { steps: 5 });
  await teacher.mouse.up();
  assert.ok(await studentTile.evaluate(element => element.classList.contains("camera-floating")));
  assert.ok((await studentTile.boundingBox()).x > tileBefore.x);
  const resizeTile = studentTile.getByRole("button", { name: "Resize student camera" });
  const grip = await resizeTile.boundingBox();
  await teacher.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await teacher.mouse.down();
  await teacher.mouse.move(grip.x + grip.width / 2 + 45, grip.y + grip.height / 2 + 25, { steps: 5 });
  await teacher.mouse.up();
  const draggedWidth = (await studentTile.boundingBox()).width;
  assert.ok(draggedWidth > tileBefore.width);
  await resizeTile.press("ArrowRight");
  assert.ok((await studentTile.boundingBox()).width > draggedWidth);
  await studentTile.getByRole("button", { name: "Dock student camera" }).click();
  assert.ok(!await studentTile.evaluate(element => element.classList.contains("camera-floating")));
  await student.getByRole("button", { name: "Turn off camera" }).click();
  await studentTile.waitFor({ state: "hidden" });
  console.log("Student camera drag, resize by pointer and keyboard, and docking passed.");
  await student.getByRole("button", { name: "Turn on mic" }).click();
  await teacher.locator("[data-people] audio").waitFor({ state: "attached" });
  await share(teacher, student, "Teacher");
  await share(student, teacher, "Student");
  console.log("Camera and mic publication and both directions of desktop screen sharing passed.");

  if (recordingFixture) {
    await teacherCapture.close();
    await nextWhiteboard.click();
    await nextWhiteboard.click();
    await displayed(teacher, "Whiteboard 3 of 3");
    const showWorksheet = materials.getByRole("button", { name: "Show page on whiteboard" });
    if (!await showWorksheet.isVisible()) await materials.locator("summary").click();
    await materials.getByLabel("Saved materials").selectOption({ label: materialName });
    await showWorksheet.click();
    await worksheet(student).waitFor();
    const settings = teacher.locator("#lesson-services");
    await settings.locator("summary").click();
    await settings.getByLabel("Services access key").fill(accessKey);
    await settings.getByRole("button", { name: "Check services" }).click();
    const recording = teacher.locator("[data-recording]");
    await recording.getByRole("button", { name: "Request permission" }).click();
    const studentRecording = student.locator("[data-recording]");
    await studentRecording.getByRole("button", { name: "Decline recording" }).click();
    await recording.getByText("The student declined or withdrew permission.").waitFor();
    assert.equal(await recording.getByRole("button", { name: "Record this classroom tab" }).isDisabled(), true);
    await studentRecording.getByRole("button", { name: "Allow recording" }).click();
    await recording.getByText(/^Student consent received/).waitFor();
    await teacher.getByRole("button", { name: "Turn on mic" }).click();
    await student.getByRole("button", { name: "Turn on camera" }).click();
    await teacher.locator('[aria-label="Student camera"] video').waitFor();
    await teacher.bringToFront();
    const browserWindow = await teacher.context().newCDPSession(teacher);
    const { windowId } = await browserWindow.send("Browser.getWindowForTarget");
    await browserWindow.send("Browser.setWindowBounds", { windowId, bounds: { windowState: "normal" } });
    await browserWindow.send("Browser.setWindowBounds", { windowId, bounds: { left: 0, top: 0, width: 1440, height: 960 } });
    await browserWindow.detach();
    await teacher.evaluate(() => {
      document.title = "Classroom capture fixture";
      document.body.style.zoom = "0.65";
      document.body.style.paddingBottom = "800px";
      document.body.style.marginLeft = "0";
    });
    teacher.once("dialog", dialog => dialog.accept());
    await recording.getByRole("button", { name: "Record this classroom tab" }).click();
    try { await recording.getByText("Recording this classroom tab and call audio.").waitFor(); }
    catch (error) { throw Error("Recording status: " + await recording.getByRole("status").textContent(), { cause: error }); }
    await displayed(student, "Recording is on. Decline to stop it.");
    const cameraTile = label => teacher.locator(`[aria-label="${label} camera"]`);
    await cameraTile("Student").evaluate(element => element.parentNode.prepend(element));
    await teacher.locator("[data-people]").evaluate(element => element.scrollIntoView({ block: "start" }));
    await teacher.waitForTimeout(700);
    await cameraTile("Teacher").evaluate(element => element.parentNode.prepend(element));
    await teacher.waitForTimeout(650);
    await teacher.locator("[data-arcade]").getByLabel("Lesson stage").selectOption("1");
    await put(teacher, "Synthetic recording board");
    await displayed(student, "Synthetic recording board");
    const question = teacher.locator("[data-arcade]").getByText("Which word names a place to borrow books?");
    await question.evaluate(element => element.scrollIntoView({ block: "start" }));
    await teacher.waitForTimeout(850);
    await worksheet(teacher).evaluate(element => {
      const viewport = element.closest(".board-viewport");
      const view = viewport.getBoundingClientRect();
      const content = element.getBoundingClientRect();
      viewport.scrollBy(content.left - view.left - 12, content.top - view.top - 8);
      window.scrollBy(0, viewport.getBoundingClientRect().top - 12);
    });
    await teacher.waitForTimeout(1100);
    await studentRecording.getByRole("button", { name: "Decline recording" }).click();
    await recording.getByRole("button", { name: "Publish replay" }).waitFor();
    await recording.getByRole("button", { name: "Publish replay" }).click();
    const link = recording.getByRole("link", { name: "Open protected replay" });
    await link.waitFor();
    const replay = await student.context().newPage();
    await replay.goto(await link.getAttribute("href"));
    await replay.locator("video").waitFor();
    await replay.waitForFunction(() => document.querySelector("video").videoWidth > 0);
    await replay.close();
    await previousWhiteboard.click();
    await previousWhiteboard.click();
    await teacher.evaluate(() => {
      document.body.style.zoom = "";
      document.body.style.paddingBottom = "";
      document.body.style.marginLeft = "";
    });
    console.log("Recording consent, current-tab capture, withdrawal, protected upload, and student playback passed with an R2 fixture.");
  }

  await teacher.getByRole("button", { name: "+5", exact: true }).click();
  await displayed(student, "5 / 10 points · Round 1");
  await teacher.getByRole("button", { name: "+5", exact: true }).click();
  await displayed(student, "10 / 10 · Dance break ready");
  await teacher.getByRole("button", { name: /Done with the break/ }).click();
  await displayed(student, "0 / 65 points · Round 2");
  const arcade = !deployed || process.env.ARCADE === "1";
  if (arcade) {
    const teacherArcade = teacher.locator("[data-arcade]");
    const studentArcade = student.locator("[data-arcade]");
    await teacherArcade.getByRole("button", { name: "Edit lesson template" }).click();
    await teacher.getByLabel("Preview stage").selectOption("1");
    await teacher.getByRole("button", { name: "Preview activity" }).click();
    const preview = teacher.getByRole("dialog").filter({ hasText: "Reusable lesson template" });
    await preview.getByRole("button", { name: "Library", exact: true }).click();
    await preview.getByText("Preview: correct.").waitFor();
    await preview.getByRole("button", { name: "Close", exact: true }).click();
    const select = async stage => {
      await teacherArcade.getByLabel("Lesson stage").selectOption(stage);
      await teacherArcade.getByRole("button", { name: "Open answers" }).click();
    };
    await select("1");
    const wrong = studentArcade.getByRole("button", { name: "Bakery", exact: true });
    await wrong.click({ trial: true });
    const position = await wrong.boundingBox();
    const touch = await student.context().newCDPSession(student);
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart",
      touchPoints: [{ x: position.x + position.width / 2, y: position.y + position.height / 2 }] });
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await touch.detach();
    await displayed(student, "Try again. You can change your answer.");
    await studentArcade.getByRole("button", { name: "Library", exact: true }).click({ trial: true });
    await studentArcade.getByRole("button", { name: "Library", exact: true }).press("Enter");
    await displayed(student, "Correct! +3 Rewards points.");
    const traffic = ideaTraffic.filter(({ topic }) => topic === "tc.arcade");
    assert.ok(traffic.length && traffic.every(({ body }) => !body.includes('"keys"')));
    const emptyClass = await fetch(tokenService + "/classrooms", {
      method: "POST", headers: { Origin: origin },
    }).then(response => response.json());
    const emptyInvite = new URL(origin + "/TeacherChris/teach/student.html");
    emptyInvite.hash = new URLSearchParams({ service: tokenService, invite: emptyClass.student });
    const otherClass = await student.context().newPage();
    await otherClass.goto(emptyInvite.href);
    await displayed(otherClass, "Call connected.");
    await displayed(otherClass, "Waiting for your teacher to start an activity.");
    assert.equal(await otherClass.getByText("Late join sample", { exact: true }).count(), 0);
    assert.equal(await otherClass.getByText("Which word names a place to borrow books?", { exact: true }).count(), 0);
    await otherClass.close();
    await select("3");
    for (const word of ["read", "I", "every", "day."]) {
      const button = studentArcade.getByRole("button", { name: word, exact: true });
      await button.click({ trial: true });
      await button.press("Enter");
    }
    await studentArcade.getByRole("button", { name: "I", exact: true }).press("ArrowLeft");
    await studentArcade.getByRole("button", { name: "Check answer" }).press("Enter");
    await displayed(student, "Correct! +3 Rewards points.");
    await select("4");
    const spelling = studentArcade.getByLabel("Spelling answer");
    await spelling.fill("LIBRARY!");
    await spelling.press("Enter");
    await displayed(student, "Correct! +5 Rewards points.");
    await displayed(student, "😎 👑 20 Rewards points!");
    await teacherArcade.getByRole("button", { name: "Reveal answer" }).click();
    await displayed(student, "Answer: library");
    await displayed(student, "11 / 65 points · Round 2");
    console.log("Activities, touch, keyboard ordering, duplicate attempts, key privacy, and Rewards milestones passed.");
  }
  await student.reload();
  await displayed(student, "Call connected.");
  await displayed(student, "Movable image card");
  await displayed(student, `${arcade ? "11" : "0"} / 65 points · Round 2`);
  if (arcade) {
    await displayed(student, "Correct! +5 Rewards points.");
    assert.equal(await student.locator(".arcade-celebration").count(), 0);
  }
  await teacher.reload();
  await displayed(teacher, "Call connected.");
  await displayed(teacher, "Movable image card");
  await materials.locator("summary").click();
  await materials.getByLabel("Saved materials").selectOption({ label: materialName });
  await materials.getByRole("button", { name: "Show page on whiteboard" }).click();
  await teacher.getByText("Page 1 of 2", { exact: true }).waitFor();
  await ink(teacher).waitFor();
  assert.equal(await ink(teacher).getAttribute("stroke"), "#af4351");
  assert.deepEqual(await ideasStorage(teacher), originalIdeas);
  await ideasPanel.locator("summary").click();
  await ideasPanel.getByLabel("Find ideas").fill(ideaTitle);
  assert.equal(await ideasPanel.locator("select option:checked").textContent(), ideaTitle);

  const { page: second } = await profile();
  await second.goto(invite);
  await displayed(second, "Call connected.");
  await displayed(second, "Teacher concurrent");
  await displayed(second, `${arcade ? "11" : "0"} / 65 points · Round 2`);
  await displayed(student, "This classroom seat opened on another device.");
  console.log("Read-only Rewards meter, both refreshes, and second-device seat replacement passed.");

  if (deployed) {
    await teacher.context().setOffline(true);
    const dropped = await teacher.evaluate(() => window.dropClassroomTestConnection());
    assert.ok(dropped > 0, "The teacher had an active cloud signaling connection.");
  } else {
    const stopped = new Promise(resolve => sfu.once("exit", resolve));
    sfu.kill("SIGKILL");
    await stopped;
  }
  await teacher.waitForFunction(() => /Reconnecting|disconnected/.test(
    document.querySelector("[data-call-status]").textContent), null, { timeout: 45000 });
  await put(teacher, "Offline recovery");
  if (deployed) await teacher.context().setOffline(false);
  else {
    launchSFU();
    await healthy("http://127.0.0.1:7880");
  }
  for (const page of [teacher, second]) {
    await page.waitForFunction(() => /Call reconnected|Call connected|Call disconnected/.test(
      document.querySelector("[data-call-status]").textContent), null, { timeout: 25000 });
    const rejoin = page.getByRole("button", { name: "Rejoin call" });
    if (await rejoin.isVisible()) {
      await rejoin.click();
      await displayed(page, "Call connected.");
    }
  }
  await displayed(second, "Offline recovery");
  console.log("Dropped call and reconciliation of offline board work passed.");

  await teacher.locator("#lesson-notes summary").click();
  await teacher.getByLabel("Observable learning goal").fill("describe two pictures");
  await teacher.getByLabel("Did independently").fill("Described one picture");
  await teacher.getByLabel("Still needed a prompt").fill("Needed an example for the second picture");
  await teacher.getByLabel("Try next").fill("Describe a new picture");
  await draftLink.fill("https://example.com/synthetic-exercise");
  await draftPrompt.fill("Name three actions");
  await ideasPanel.getByRole("button", { name: "Preview in lesson draft" }).click();
  await displayed(teacher, "Current: Name three actions");
  await displayed(teacher, "From idea: " + ideaPrompt);
  await displayed(teacher, "Current: https://example.com/synthetic-exercise");
  await displayed(teacher, "From idea: " + ideaLink);
  assert.equal(await ideaPreview.getByRole("checkbox", { checked: false }).count(), 2);
  await ideaPreview.getByRole("button", { name: "Apply to draft" }).click();
  assert.equal(await draftLink.inputValue(), "https://example.com/synthetic-exercise");
  assert.equal(await draftPrompt.inputValue(), "Name three actions");
  await teacher.getByRole("button", { name: "Save closeout" }).click();
  await displayed(teacher, "Closeout saved to Rewards Lesson Log.");
  if (!deployed || process.env.LESSON_SERVICES === "1") {
    const services = teacher.locator("#lesson-services");
    if (!await services.getByLabel("Reviewed recap").isVisible()) await services.locator("summary").click();
    await services.getByRole("button", { name: "Build from saved Lesson Log" }).click();
    const recap = services.getByLabel("Reviewed recap");
    const reviewed = await recap.inputValue();
    assert.match(reviewed, /describe two pictures/);
    assert.match(reviewed, /Described one picture/);
    assert.match(reviewed, /Describe a new picture/);
    assert.match(reviewed, /Multiple choice, Unscramble, Spelling/);
    const approval = services.getByRole("checkbox");
    await approval.check();
    await recap.fill(reviewed + "\nKeep practicing.");
    assert.equal(await approval.isChecked(), false);
    await services.getByLabel("Teaching topic").fill("Naming places");
    await services.getByRole("button", { name: "Suggest retry" }).click();
    await services.getByText("Draft source · Local template").waitFor();
  }
  await teacher.getByRole("button", { name: "Draft parent recap" }).click();
  await teacher.getByLabel("Review and edit parent recap").fill("Reviewed synthetic recap");
  await teacher.getByRole("button", { name: "Copy reviewed recap" }).click();
  assert.equal(await teacher.evaluate(() => navigator.clipboard.readText()), "Reviewed synthetic recap");
  await teacher.getByRole("button", { name: "Save class whiteboards" }).click();
  await displayed(teacher, "Class whiteboards saved to your preparation area.");
  await teacher.getByRole("button", { name: "Leave classroom" }).click();
  const preparedBoards = recordingFixture ? 5 : 4;
  await displayed(teacher, `Whiteboard 3 of ${preparedBoards}`);
  await nextWhiteboard.click();
  await displayed(teacher, `Whiteboard 4 of ${preparedBoards}`);
  await displayed(teacher, "Saved on the second board only");
  await teacher.getByRole("button", { name: "Start lesson", exact: true }).click();
  await displayed(teacher, "Call connected.");
  await teacher.getByText("Warm-up: Name three actions", { exact: false }).waitFor();
  assert.equal(await teacher.getByRole("link", { name: "Open exercise" }).getAttribute("href"),
    "https://example.com/synthetic-exercise");
  await teacher.getByLabel("Can do it again without help?").selectOption("yes");
  await teacher.getByLabel("Observable learning goal").fill("describe a new picture");
  await teacher.getByLabel("Did independently").fill("Described a new picture");
  await teacher.getByLabel("Still needed a prompt").fill("None");
  await teacher.getByLabel("Try next").fill("Add a sentence");
  await draftPrompt.fill("Keep this until confirmed");
  await ideasPanel.getByRole("button", { name: "Preview in lesson draft" }).click();
  await ideaPreview.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.equal(await draftPrompt.inputValue(), "Keep this until confirmed");
  assert.equal(await draftLink.inputValue(), "");
  await ideasPanel.getByRole("button", { name: "Preview in lesson draft" }).click();
  await ideaPreview.getByRole("checkbox", { name: "Replace warm-up prompt" }).check();
  await ideaPreview.getByRole("button", { name: "Apply to draft" }).click();
  assert.equal(await draftPrompt.inputValue(), ideaPrompt);
  assert.equal(await draftLink.inputValue(), ideaLink);
  assert.equal(await teacher.getByRole("link", { name: "Open current exercise" }).getAttribute("href"), ideaLink);
  assert.equal(await teacher.getByLabel("Try next").inputValue(), "Add a sentence");
  assert.deepEqual(await ideasStorage(teacher), originalIdeas);
  await teacher.getByRole("button", { name: "Save closeout" }).click();
  await displayed(teacher, "Closeout saved to Rewards Lesson Log.");
  const latestCloseout = await teacher.evaluate(() => {
    const frame = document.querySelector("#rewards").contentWindow;
    const { classId, students } = frame.TeacherChrisRewards.snapshot();
    return frame.TeacherChrisRewards.lessonHistory({ classId, studentId: students[0].id })[0].teacherChris;
  });
  assert.equal(latestCloseout.repeat, "yes");
  assert.equal(latestCloseout.warmup, ideaPrompt);
  assert.equal(latestCloseout.exercise, ideaLink);
  console.log("Closeout, reviewed recap, next lesson, and independent retest passed.");
  assert.deepEqual(await ideasStorage(second), []);
  const boardTraffic = ideaTraffic.filter(message => message.topic === "tc.board");
  assert.ok(boardTraffic.some(message => message.body.includes("Offline recovery")));
  for (const value of [ideaTitle, ideaPrompt, ideaLink]) {
    assert.ok(!ideaTraffic.some(message => message.body.includes(value)));
    assert.equal(await second.getByText(value, { exact: false }).count(), 0);
  }
  assert.ok(!ideaTraffic.some(message => message.body.includes(materialName)));
  console.log("Lesson idea capture, search, edit, refresh, replacement choices, reuse, and student isolation passed.");

  await teacher.getByLabel("Try next").fill("Unsaved synthetic revision");
  await teacher.evaluate(() => {
    const bitmap = window.createImageBitmap.bind(window);
    window.createImageBitmap = file => new Promise(resolve => {
      window.finishPendingTestImage = () => bitmap(file).then(resolve);
    });
  });
  await teacher.locator("#classroom input[type=file]").setInputFiles({
    name: "sample.png", mimeType: "image/png", buffer: Buffer.from(png, "base64"),
  });
  await teacher.waitForFunction(() => typeof window.finishPendingTestImage === "function");
  await teacher.getByRole("button", { name: "Leave classroom" }).click();
  await teacher.getByRole("button", { name: "Start lesson", exact: true }).click();
  await displayed(teacher, "Call connected.");
  await teacher.evaluate(() => window.finishPendingTestImage());
  await teacher.waitForFunction(() => !document.querySelector("[data-board-status]").textContent);
  assert.equal(await teacher.locator("[data-items] image").count(), 0);
  assert.equal(await teacher.getByLabel("Try next").inputValue(), "Unsaved synthetic revision");
  console.log("Custom invite confirmation, draft preservation, and image isolation passed.");
  if (process.env.PREPARED_LESSON_FILE) await preparedCase(teacher, student, ideaTraffic);
}

try {
  await smoke();
} finally {
  for (const browser of browsers) await browser.close().catch(() => {});
  for (const child of children) if (child.exitCode === null) child.kill();
  if (server.listening) server.close();
}
