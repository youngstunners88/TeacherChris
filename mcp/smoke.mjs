import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const origin = "https://youngstunners88.github.io";
const teacher = fileURLToPath(new URL("..", import.meta.url));
const rewards = process.env.REWARDS_SRC;
const deployed = process.env.DEPLOYED === "1";
if (!deployed && !rewards) throw new Error("Set REWARDS_SRC to the existing Rewards src directory.");

const profile = await mkdtemp(join(tmpdir(), "teacherchris-smoke-"));
const chrome = spawn(process.env.CHROME_BIN || "chromium", [
  "--headless=new", "--no-sandbox", "--mute-audio", "--no-first-run",
  "--remote-debugging-port=0", `--user-data-dir=${profile}`,
], { stdio: "ignore" });
let client;
let browser;

async function portFromProfile() {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      return (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0];
    } catch {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }
  throw new Error("Chromium did not start its debugging endpoint.");
}

const syntheticRoster = body => body.replace(/(name:\s*")[^"]+(")/g, '$1Synthetic Learner$2');

async function fixture(route, root, relative, config = false) {
  const path = resolve(root, relative || "index.html");
  if (!path.startsWith(resolve(root) + sep)) return route.abort();
  if (config) {
    const body = await readFile(path, "utf8");
    return route.fulfill({
      contentType: "application/javascript",
      body: body + "\nwindow.REWARDS_CONFIG.sync.enabled = false;\n",
    });
  }
  if (relative === "students.js") return route.fulfill({
    contentType: "application/javascript",
    body: syntheticRoster(await readFile(path, "utf8")),
  });
  return route.fulfill({ path });
}

try {
  const port = await portFromProfile();
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const context = browser.contexts()[0];
  // Cover every control: open the teacher's "All tools" view.
  await context.addInitScript(() => { try { localStorage.setItem("tc.ui.full", "1"); } catch { /* Opaque origins. */ } });
  await context.route("https://**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin === "https://meet.livekit.io") {
      return route.fulfill({ contentType: "text/html", body: "<title>Test call</title><p>Call fixture</p>" });
    }
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith("/TeacherChris/")) {
      const path = url.pathname.slice("/TeacherChris/".length);
      // The room's own Rewards fork gets the upstream demo classes and a synthetic roster.
      if (path === "rewards/students.js") {
        const source = deployed ? await (await route.fetch({ url: origin + "/Rewards/students.js" })).text()
          : await readFile(resolve(rewards, "students.js"), "utf8");
        return route.fulfill({ contentType: "application/javascript", body: syntheticRoster(source) });
      }
      if (path === "rewards/config.js") {
        const source = deployed ? await (await route.fetch()).text() : await readFile(resolve(teacher, path), "utf8");
        return route.fulfill({ contentType: "application/javascript", body: source + "\nwindow.REWARDS_CONFIG.classes = null;\n" });
      }
      if (deployed) return route.continue();
      return fixture(route, teacher, path.endsWith("/") ? path + "index.html" : path);
    }
    if (url.pathname.startsWith("/Rewards/")) {
      const path = url.pathname.slice("/Rewards/".length);
      if (!deployed) return fixture(route, rewards, path, path === "config.js");
      if (path !== "config.js" && path !== "students.js") return route.continue();
      const response = await route.fetch();
      return route.fulfill({
        response,
        body: path === "students.js" ? syntheticRoster(await response.text()) :
          (await response.text()) + "\nwindow.REWARDS_CONFIG.sync.enabled = false;\n",
      });
    }
    return route.abort();
  });

  const page = context.pages()[0];
  await page.goto(`${origin}/TeacherChris/teach/`);
  await page.locator("#students button").first().waitFor();
  await page.locator("#legacy-call summary").click();
  await page.getByRole("button", { name: "Start a call" }).click();
  await page.frameLocator("#meet").getByText("Call fixture").waitFor();
  const invite = await page.locator("#meet-link").getAttribute("href");
  assert.match(invite, /^https:\/\/meet\.livekit\.io\/rooms\/[a-f0-9-]{36}$/);
  assert.equal(await page.locator("#meet").getAttribute("src"), invite);
  await page.frameLocator("#meet").locator("body").evaluate(body => { body.dataset.callAlive = "yes"; });

  const original = await page.locator("#class-picker").inputValue();
  const another = await page.locator("#class-picker option").last().getAttribute("value");
  assert.notEqual(original, another);
  await page.locator("#class-picker").selectOption(another);
  await page.locator("#class-picker").selectOption(original);

  const student = page.locator("#students button").first();
  const studentId = await student.getAttribute("data-student-id");
  await student.click();
  for (const amount of [1, 2, 3, 5]) await page.getByRole("button", { name: `+${amount}`, exact: true }).click();
  assert.match(await page.locator("#goal-count").textContent(), /^11 \/ 50/);
  await page.getByRole("button", { name: "Warning", exact: true }).click();
  assert.match(await student.textContent(), /warned/);

  client = spawn(process.execPath, [join(teacher, "mcp/server.mjs")], {
    env: { ...process.env, TEACHER_CHRIS_CDP_PORT: port },
    stdio: ["pipe", "pipe", "inherit"],
  });
  const messages = createInterface({ input: client.stdout })[Symbol.asyncIterator]();
  let id = 0;
  function send(method, params, id) {
    client.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  }
  async function request(method, params) {
    const requestId = ++id;
    send(method, params, requestId);
    for (;;) {
      const { value, done } = await messages.next();
      assert.ok(!done, "MCP server closed before replying");
      const message = JSON.parse(value);
      if (message.id !== requestId) continue;
      assert.equal(message.error, undefined);
      return message.result;
    }
  }
  async function tool(name, args = {}, expectError = false) {
    const result = await request("tools/call", { name, arguments: args });
    assert.equal(Boolean(result.isError), expectError, JSON.stringify(result));
    return expectError ? result.content[0].text : JSON.parse(result.content[0].text);
  }
  await request("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "smoke", version: "1" } });
  send("notifications/initialized");
  const tools = await request("tools/list", {});
  assert.equal(tools.tools.length, 5);
  const { classId, students } = await tool("rewards_list_students");
  assert.equal(classId, original);
  assert.equal(students.find(student => student.id === studentId).today, 11);
  assert.equal((await tool("rewards_get_leaderboard")).students[0].points, 11);
  assert.equal((await tool("rewards_get_class_goal")).earned, 11);
  const rejected = await tool("rewards_award_points", { classId: another, studentId, amount: 1 }, true);
  assert.match(rejected, /class changed/);
  assert.ok((await tool("rewards_give_warning", { classId, studentId })).student.warned);
  for (let index = 0; index < 8; index++) await tool("rewards_award_points", { classId, studentId, amount: 5 });
  await page.getByRole("button", { name: /Done with the break/ }).click();
  assert.match(await page.locator("#goal-count").textContent(), /^0 \/ 65/);
  const reloaded = page.waitForEvent("framenavigated", { predicate: frame => frame.url() === origin + "/TeacherChris/rewards/" });
  await page.frameLocator("#rewards").locator("body").evaluate(() => { setTimeout(() => location.reload(), 0); });
  await reloaded;
  await page.waitForFunction(() => {
    const rewards = document.querySelector("#rewards").contentWindow;
    return Boolean(rewards.TeacherChrisRewards) && !document.querySelector("#class-picker").disabled;
  });
  assert.equal(await page.frameLocator("#meet").locator("body").getAttribute("data-call-alive"), "yes");
  await page.reload();
  await student.waitFor();
  assert.match(await student.textContent(), /51.*warned/);
  assert.match(await page.locator("#goal-count").textContent(), /^0 \/ 65/);
  async function createSolo(name) {
    await page.getByRole("button", { name: "New 1-on-1 class" }).click();
    await page.getByLabel("Student name").fill(name);
    await page.getByRole("button", { name: "Create class" }).click();
  }

  const picker = page.getByRole("combobox", { name: "Rewards class" });
  const originalName = (await student.textContent()).split(" · ")[0];
  await createSolo(originalName);
  await page.getByRole("alert").getByText(/already has a Rewards profile/).waitFor();
  await page.getByRole("button", { name: "Cancel" }).click();
  assert.equal(await picker.inputValue(), original);

  const soloName = "Test Solo";
  await createSolo(soloName);
  const soloClass = await picker.inputValue();
  assert.match(soloClass, /^teacherchris-solo-/);
  const solo = page.locator("#students button");
  assert.equal(await solo.count(), 1);
  assert.match(await solo.textContent(), /^Test Solo · 0$/);
  assert.equal(await solo.getAttribute("aria-pressed"), "true");
  assert.match(await page.locator("#goal-count").textContent(), /^0 \/ 50/);
  await page.getByRole("button", { name: "+5", exact: true }).click();
  assert.match(await page.locator("#goal-count").textContent(), /^5 \/ 50/);

  await page.getByRole("button", { name: "Choose avatar" }).click();
  const fullRewards = page.frameLocator("#rewards");
  await fullRewards.getByRole("button", { name: "Test Solo 1-on-1", exact: true }).waitFor();
  await fullRewards.locator(".avatar-picker-item:enabled").first().click();
  const profileImage = solo.locator("img");
  await profileImage.waitFor();
  const imageUrl = await profileImage.getAttribute("src");
  assert.match(imageUrl, /\/TeacherChris\/rewards\/assets\/images\/avatars\//);
  await page.waitForFunction(() => document.querySelector("#students img").naturalWidth > 0);
  assert.equal(await fullRewards.locator("#student-grid img.avatar").evaluate(image => image.src), imageUrl);

  await createSolo(soloName);
  assert.equal(await picker.inputValue(), soloClass);
  assert.equal(await picker.locator("option").filter({ hasText: "Test Solo 1-on-1" }).count(), 1);
  await picker.selectOption(original);
  assert.match(await page.locator("#goal-count").textContent(), /^0 \/ 65/);
  await picker.selectOption(soloClass);
  await page.reload();
  await solo.getByText(/^Test Solo · 5$/).waitFor();
  assert.equal(await picker.inputValue(), soloClass);
  assert.equal(await profileImage.getAttribute("src"), imageUrl);
  assert.match(await page.locator("#goal-count").textContent(), /^5 \/ 50/);
  console.log("Passed: toolbar, five MCP tools, 1-on-1 classes, separate goals, Rewards avatars, and persistence.");
} finally {
  client?.kill();
  await browser?.close();
  if (chrome.exitCode === null && chrome.signalCode === null) {
    const exited = new Promise(resolve => chrome.once("exit", resolve));
    chrome.kill();
    await exited;
  }
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
