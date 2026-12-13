import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export async function verifyPreparedLesson({ teacher, student, file, references, displayed, put, traffic }) {
  const trafficStart = traffic.length;
  await student.addInitScript(() => {
    window.syntheticChimes = 0;
    const createOscillator = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () {
      window.syntheticChimes++;
      return createOscillator.call(this);
    };
  });
  const chimes = () => student.evaluate(() => window.syntheticChimes);
  const template = JSON.parse(await readFile(file, "utf8"));
  const lessonTitle = template.title;
  const prepared = student.locator(".prepared-board");
  const name = student.getByLabel("What should we call you?");
  const avatar = student.getByLabel("Choose your avatar");
  const jump = teacher.getByLabel("Jump to whiteboard");
  const next = teacher.getByRole("button", { name: "Next item", exact: true });
  const status = student.locator("[data-arcade] > [role=status]");
  const teacherBoard = teacher.locator("[data-arcade] .prepared-board");

  const leave = teacher.getByRole("button", { name: "Leave classroom" });
  if (await leave.isVisible()) await leave.click();
  await teacher.getByRole("button", { name: "Prepared lesson templates", exact: true }).click();
  const preview = teacher.getByRole("dialog", { name: "Prepared lesson templates" });
  await preview.getByLabel("Import private lesson template").setInputFiles(file);
  await preview.getByText(lessonTitle, { exact: true }).waitFor();
  await preview.getByLabel("Preview whiteboard").selectOption("3");
  await preview.getByLabel("Preview item").selectOption({ value: "5" });
  await preview.getByText("Key: B", { exact: true }).waitFor();
  await preview.getByRole("button", { name: "Use for next lesson" }).click();
  if (references?.length) {
    const materials = teacher.locator("#lesson-materials");
    const upload = materials.getByLabel("Add private PDF references");
    if (!await upload.isVisible()) await materials.locator("summary").click();
    await upload.setInputFiles(references);
    await displayed(teacher, "Materials saved in this browser.");
    await materials.getByRole("button", { name: "Open private PDF" }).waitFor();
    assert.ok(await materials.getByRole("button", { name: "Show page on whiteboard" }).isDisabled());
    assert.equal(await materials.locator("select option").filter({ hasText: "· private" }).count(), 2);
    await materials.locator("summary").click();
  }

  await teacher.getByRole("button", { name: `Schedule ${lessonTitle}`, exact: true }).click();
  const starts = teacher.getByLabel("Starts", { exact: true });
  await starts.evaluate(element => { element.step = "1"; });
  const startAt = new Date(Date.now() + 10_000);
  const time = new Date(startAt - startAt.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
  await starts.fill(time);
  await teacher.getByRole("button", { name: "Create lesson invite" }).click();
  const scheduled = teacher.locator("#scheduled-list > div").filter({ hasText: lessonTitle });
  await scheduled.getByRole("button", { name: "Copy lesson invite" }).click();
  const link = await teacher.evaluate(() => navigator.clipboard.readText());
  await student.setViewportSize({ width: 390, height: 844 });
  await student.emulateMedia({ reducedMotion: "reduce" });
  await student.goto(link);
  await student.getByText(/^Class starts in /).waitFor();
  assert.equal(await name.inputValue(), "");
  assert.equal(await avatar.inputValue(), "");
  await student.getByRole("button", { name: "Quick math" }).tap();
  await student.getByRole("spinbutton").waitFor();
  await name.fill("Synthetic Quill");
  await avatar.selectOption("rocket-kid");
  await student.reload();
  await name.waitFor();
  assert.equal(await name.inputValue(), "Synthetic Quill");
  assert.equal(await avatar.inputValue(), "rocket-kid");
  await displayed(student, "Call connected.");
  await scheduled.getByRole("button", { name: "Start scheduled lesson" }).click();
  await teacher.getByText("Classroom name: Synthetic Quill · Requested avatar: Rocket Kid").waitFor();
  assert.ok(!student.url().includes("Synthetic") && !student.url().includes("rocket-kid"));
  const points = () => teacher.evaluate(() => JSON.stringify(window.TeacherChrisRoom.getLeaderboard({ scope: "all" })));
  const priorPoints = await points();

  await student.getByText("Waiting for your teacher to open the lesson.", { exact: true }).waitFor();
  await student.getByRole("button", { name: "Quick math" }).waitFor();
  const sound = teacher.getByRole("dialog", { name: "Arcade sound settings" });
  async function soundOption(label, checked) {
    await teacher.getByRole("button", { name: "Sound settings", exact: true }).click();
    await sound.getByLabel(label, { exact: true }).setChecked(checked);
    await sound.getByRole("button", { name: "Close", exact: true }).click();
  }
  await soundOption("Play a friendly retry sound", true);
  await teacher.getByRole("button", { name: "Begin prepared lesson" }).click();
  await displayed(student, "Whiteboard 1 of 6");
  await prepared.getByText(template.boards[0].title).waitFor();
  assert.deepEqual(await prepared.locator("li").allTextContents(), template.boards[0].prompts);
  assert.equal(await student.getByText("Teacher notes", { exact: true }).count(), 0);
  await put(student, "Synthetic board-one annotation");
  await displayed(teacher, "Synthetic board-one annotation");
  await jump.selectOption("2");
  await displayed(student, "Whiteboard 2 of 6");
  const sections = template.boards[1].sections;
  await prepared.getByText(sections[0].example).waitFor();
  await prepared.getByText(sections[1].rows.at(-1)[1]).waitFor();
  await jump.selectOption("3");
  await displayed(student, "Whiteboard 3 of 6");
  const spelling = template.boards[2].items;
  assert.equal(spelling.length, 11);
  for (const [index, { key, round }] of spelling.entries()) {
    await prepared.getByText(`Word ${index + 1} of 11 · ${round}`).waitFor();
    await displayed(teacher, `Key: ${key}`);
    assert.equal(await prepared.getByText(`Answer: ${key}`).count(), 0);
    const answer = student.getByLabel("Spelling answer");
    if (index === 0) {
      await answer.fill("skoool");
      await answer.press("Enter");
      await status.getByText("Try again when your teacher opens Retry.").waitFor();
      await teacher.getByRole("button", { name: "Retry", exact: true }).click();
      await prepared.locator("input:enabled").waitFor();
    }
    await answer.fill(`  ${key.toUpperCase()}  `);
    await answer.press("Enter");
    await status.getByText("Correct!", { exact: true }).waitFor();
    if (index < spelling.length - 1) await next.click();
  }
  await teacher.getByRole("button", { name: "Reveal", exact: true }).click();
  await prepared.getByText(`Answer: ${spelling.at(-1).key}`, { exact: true }).waitFor();

  await jump.selectOption("4");
  await displayed(student, "Whiteboard 4 of 6");
  for (const [index, item] of template.boards[3].items.entries()) {
    await prepared.getByText(`Question ${index + 1} of 20`, { exact: true }).waitFor();
    assert.equal(await prepared.locator(".arcade-answers button").count(), 4);
    assert.equal(await prepared.getByText(item.prompt, { exact: true }).count(), 1);
    const buttons = prepared.locator(".arcade-answers button");
    assert.deepEqual(await buttons.allTextContents(), item.options.map((option, i) => `${"ABCD"[i]}) ${option}`));
    if (index === 5) {
      assert.equal(item.accepted[0], 1);
      const priorChimes = await chimes();
      await buttons.nth(0).tap();
      const keyedOption = prepared.getByRole("button", { name: `B) ${item.options[1]} · Correct answer` });
      await prepared.getByRole("button", { name: `A) ${item.options[0]} · Your answer` }).waitFor();
      await keyedOption.waitFor();
      assert.equal(await chimes(), priorChimes + 3);
      await student.reload();
      await prepared.getByText("Question 6 of 20", { exact: true }).waitFor();
      assert.equal(await chimes(), 0);
      await keyedOption.waitFor();
      await teacher.reload();
      await teacherBoard.getByText("Question 6 of 20", { exact: true }).waitFor();
    } else {
      const muted = index === 0;
      if (muted) await soundOption("Mute", true);
      const priorChimes = await chimes();
      await buttons.nth(item.accepted[0]).tap();
      await status.getByText("Correct!", { exact: true }).waitFor();
      assert.equal(await chimes(), priorChimes + (muted ? 0 : 4));
      if (muted) await soundOption("Mute", false);
    }
    if (index < 19) await next.click();
  }

  await jump.selectOption("5");
  await displayed(student, "Whiteboard 5 of 6");
  await prepared.getByText(template.boards[4].units[0].title, { exact: true }).waitFor();
  assert.match(await teacher.getByRole("link", { name: /Open reader page 6/ }).getAttribute("href"), /#page-6$/);
  assert.equal(await student.getByRole("link", { name: /Open reader/ }).count(), 0);
  await teacher.getByRole("button", { name: "Next unit", exact: true }).click();
  await prepared.getByText(template.boards[4].units[1].title, { exact: true }).waitFor();
  assert.match(await teacher.getByRole("link", { name: /Open reader page 8/ }).getAttribute("href"), /#page-8$/);
  await jump.selectOption("6");
  await displayed(student, "Whiteboard 6 of 6");
  assert.equal(await prepared.locator("li").count(), 3);
  await prepared.getByText(/^Discuss:/).waitFor();
  assert.match(await teacher.locator(".prepared-notes").textContent(), /Oral exit/);
  await jump.selectOption("1");
  await displayed(student, "Synthetic board-one annotation");
  await jump.selectOption("4");
  await prepared.getByText("Question 20 of 20", { exact: true }).waitFor();
  await status.getByText("Correct!", { exact: true }).waitFor();
  assert.equal(await points(), priorPoints);
  const projected = traffic.slice(trafficStart).filter(message => message.topic === "tc.arcade");
  assert.ok(projected.length > 20);
  assert.ok(!projected.some(({ body }) => body.includes('"accepted"') || body.includes('"notes"') || body.includes('"items"')));
  assert.deepEqual(await student.evaluate(() => Object.keys(localStorage).filter(key => key.includes("arcade.prepared") ||
    key.includes("arcade.run") || key.startsWith("rewards."))), []);

  await teacher.getByRole("button", { name: "Leave classroom" }).click();
  await teacher.getByRole("button", { name: `Start ${lessonTitle}`, exact: true }).click();
  await displayed(teacher, "Call connected.");
  await teacher.getByRole("button", { name: "Copy student invite", exact: true }).click();
  await student.goto(await teacher.evaluate(() => navigator.clipboard.readText()));
  await name.waitFor();
  assert.equal(await name.inputValue(), "");
  assert.equal(await avatar.inputValue(), "");
  assert.equal(await teacher.locator("#invite-profile-review").isVisible(), false);
  assert.equal(await student.getByText("Synthetic board-one annotation", { exact: true }).count(), 0);
  console.log("Grade 8 prepared lesson passed: preview, private PDFs, scheduled profile, invite isolation, all six boards, 11 spellings, 20 mobile grammar answers, reconnect and unchanged Rewards points.");
}
