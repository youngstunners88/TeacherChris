import { openPreparedTemplate, projectPrepared, readPrepared, renderPrepared, teacherDetails } from "./prepared-lesson.js?v=18";

const stages = ["Greenroom", "Warm-up", "Teach and model", "Student practice", "Challenge", "Closeout and replay"];
const types = ["Multiple choice", "Unscramble", "Spelling"];
const templateKey = "tc.arcade.template.v1";
const starter = [
  { stage: 1, type: types[0], prompt: "Which word names a place to borrow books?", options: ["Bakery", "Library", "Park"], keys: ["Library"], loose: true, points: 3 },
  { stage: 3, type: types[1], prompt: "Put the words in order.", options: ["every", "I", "day.", "read"], keys: ["I read every day."], loose: true, points: 3 },
  { stage: 4, type: types[2], prompt: "Spell the word for a place where you can borrow books.", options: [], keys: ["library"], loose: true, points: 5 },
];

function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}

function newRun(plan) {
  return { plan, stage: 0, mode: "closed", id: crypto.randomUUID(), result: null, completed: {}, attempts: [], milestone: null };
}

function control(tag, text, action) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (tag === "button") element.type = "button";
  if (action) element.onclick = action;
  return element;
}

function normalized(value, loose) {
  const clean = value.normalize("NFKC").toLowerCase().trim().replace(/\s+/gu, " ");
  return loose ? clean.replace(/\p{P}/gu, "").replace(/\s+/gu, " ").trim() : clean;
}

function answerPanel(activity, enabled, submit) {
  const form = document.createElement("form");
  let answer = () => "";
  const submitButton = control("button", "Check answer");
  submitButton.type = "submit";
  submitButton.disabled = !enabled;
  if (activity.type === types[2]) {
    const input = document.createElement("input");
    input.setAttribute("aria-label", "Spelling answer");
    input.maxLength = 250;
    input.required = true;
    input.autocomplete = "off";
    input.spellcheck = false;
    input.disabled = !enabled;
    form.append(input);
    answer = () => input.value;
  } else if (activity.type === types[0]) {
    for (const option of activity.options) {
      const button = control("button", option, () => submit(option));
      button.disabled = !enabled;
      form.append(button);
    }
    form.className = "arcade-answers";
    return form;
  } else {
    const arranged = [];
    const bank = document.createElement("div");
    const line = document.createElement("div");
    bank.setAttribute("aria-label", "Available words");
    line.setAttribute("aria-label", "Sentence order");
    let drag;
    function move(index, position) {
      const previous = arranged.indexOf(index);
      if (previous >= 0) arranged.splice(previous, 1);
      if (position !== null) arranged.splice(position, 0, index);
      draw(index);
    }
    function word(value, index, position) {
      const button = control("button", value, () => move(index, position < 0 ? arranged.length : null));
      button.disabled = !enabled;
      button.dataset.word = index;
      button.draggable = enabled;
      button.ondragstart = event => {
        drag = index;
        event.dataTransfer.setData("text/plain", value);
      };
      button.ondragend = () => { drag = undefined; };
      button.ondragover = event => event.preventDefault();
      button.ondrop = event => {
        event.preventDefault();
        event.stopPropagation();
        if (drag === undefined || drag === index) return;
        move(drag, position < 0 ? null : position);
        drag = undefined;
      };
      button.onkeydown = event => {
        const offset = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
        if (position < 0 || !offset || position + offset < 0 || position + offset >= arranged.length) return;
        event.preventDefault();
        move(index, position + offset);
      };
      return button;
    }
    function draw(focus) {
      bank.replaceChildren(...activity.options.flatMap((value, index) =>
        arranged.includes(index) ? [] : [word(value, index, -1)]));
      line.replaceChildren(...arranged.map((index, position) => word(activity.options[index], index, position)));
      submitButton.disabled = !enabled || arranged.length !== activity.options.length;
      if (focus !== undefined) form.querySelector(`[data-word="${focus}"]`)?.focus();
    }
    for (const target of [line, bank]) {
      target.ondragover = event => event.preventDefault();
      target.ondrop = event => {
        event.preventDefault();
        if (drag !== undefined) move(drag, target === line ? arranged.length : null);
        drag = undefined;
      };
    }
    form.append(control("p", "Tap words to place or return them. Drag or use arrow keys to reorder placed words."), bank, line);
    draw();
    answer = () => arranged.map(index => activity.options[index]).join(" ");
  }
  form.className = "arcade-answers";
  form.append(submitButton);
  form.onsubmit = event => {
    event.preventDefault();
    if (!submitButton.disabled && answer().trim()) submit(answer());
  };
  return form;
}

const packs = {
  classic: { correct: [523, 659, 784, 1047], wrong: [330, 247, 294], wave: "triangle" },
  pixel: { correct: [440, 660, 880, 1320], wrong: [392, 294, 349], wave: "square" },
};
let audio;
function unlock() {
  try {
    audio ??= new AudioContext();
    audio.resume().catch(() => {});
  } catch { /* Browser sound is optional. */ }
}
function play(settings, correct) {
  if (!audio || settings.mute || Number(settings.volume) <= 0 || (!correct && !settings.reactions)) return;
  const pack = packs[settings.pack] || packs.classic;
  pack[correct ? "correct" : "wrong"].forEach((frequency, index) => {
    const start = audio.currentTime + index * .075;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = pack.wave;
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(.0002, Number(settings.volume) * .10), start + .014);
    gain.gain.exponentialRampToValueAtTime(.0001, start + .17);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(start + .18);
  });
}

export function mountArcade(host, { role, send, celebrate, showPrepared, onPreparedSelection, onPreparedWaiting }) {
  const teacher = role === "teacher";
  const defaultSound = { pack: "classic", volume: .4, mute: false, reactions: false };
  let sound = teacher ? load("tc.arcade.sound", defaultSound) : defaultSound;
  let template = load(templateKey, starter);
  let room, run, snapshot, pending, retryTimer, showing, feedback;
  let preparedSelection, boardPage = 1;
  const selectionKey = "tc.arcade.preparedSelected";
  if (teacher) {
    try { if (sessionStorage.getItem(selectionKey)) preparedSelection = readPrepared(); }
    catch { /* The teacher can select the template again. */ }
  }
  function selectPrepared(value) {
    preparedSelection = value;
    try {
      if (value) sessionStorage.setItem(selectionKey, "1");
      else sessionStorage.removeItem(selectionKey);
    } catch { /* The selection can still be used in this tab. */ }
    onPreparedSelection(value);
    drawTeacher();
  }
  let award = () => undefined;
  const heading = control("h3", "Lesson arcade");
  const tools = document.createElement("div");
  const activityHost = document.createElement("div");
  const status = control("p", "");
  status.setAttribute("role", "status");
  host.append(heading, tools, activityHost, status);
  host.hidden = !teacher;

  const runKey = () => `tc.arcade.run.${room}`;
  const commit = next => {
    try { localStorage.setItem(runKey(), JSON.stringify(next)); }
    catch { status.textContent = "This browser could not save activity progress. Check site storage and retry."; return false; }
    run = next;
    return true;
  };
  function view() {
    const activity = run.plan.find(item => item.stage === run.stage);
    return {
      id: run.id, stage: run.stage, mode: run.mode, sound,
      activity: activity && { type: activity.type, prompt: activity.prompt, options: activity.options, points: activity.points },
      revealed: run.mode === "reveal" ? activity?.keys[0] : undefined,
      result: run.result,
    };
  }
  function sync() {
    if (teacher && run) send(run.prepared ? preparedView() : view());
    if (!teacher && pending) send(pending);
  }

  function markFeedback(result) {
    status.textContent = result.correct
      ? result.awarded ? `Correct! +${result.awarded} Rewards points.` : "Correct!"
      : "Try again. You can change your answer.";
  }

  function present(state) {
    const signature = JSON.stringify([state.id, state.mode, state.activity, state.revealed, state.result?.correct === true]);
    if (showing !== signature) {
      showing = signature;
      activityHost.replaceChildren(control("h4", stages[state.stage]));
      status.textContent = "";
      if (state.activity) {
        activityHost.append(control("p", state.activity.prompt));
        activityHost.append(answerPanel(state.activity, (state.mode === "open" && !state.result?.correct) || teacher, value => {
          if (teacher) {
            unlock();
            const activity = run.plan.find(item => item.stage === run.stage);
            markFeedback({ correct: activity.keys.some(key => normalized(key, activity.loose) === normalized(value, activity.loose)) });
            return;
          }
          if (snapshot.result?.correct && snapshot.result.id === snapshot.id) return;
          submitAnswer(snapshot.id, value);
        }));
        if (state.mode === "closed" && !teacher) activityHost.append(control("p", "Wait for your teacher to open answers."));
        if (state.revealed) activityHost.append(control("p", `Answer: ${state.revealed}`));
      }
    }
    if (!teacher && state.result?.id === state.id) markFeedback(state.result);
  }

  function preparedView() {
    if (!run.begun) return { prepared: true, id: run.id };
    const board = run.prepared.boards[boardPage - 1];
    const index = run.positions[boardPage] ?? 0;
    const current = projectPrepared(board, index);
    const entry = run.responses[`${boardPage}:${index}`];
    const result = entry && { attempt: entry.attempt, correct: entry.correct, selected: entry.selected };
    const item = board.items?.[index];
    const revealed = entry?.revealed && (item.key || item.accepted);
    return { prepared: true, id: run.id, current, result, revealed, sound,
      finished: Boolean(entry && (entry.correct || entry.revealed || current.type === types[2])) };
  }

  function changePrepared(fields = {}) {
    if (!commit({ ...run, ...fields })) return;
    drawTeacher();
    sync();
  }

  function drawPrepared() {
    const state = preparedView();
    const board = run.prepared.boards[boardPage - 1];
    const index = run.positions[boardPage] ?? 0;
    if (!run.begun) {
      tools.append(control("button", "Begin prepared lesson", () => changePrepared({ begun: true })));
      activityHost.replaceChildren(control("p", run.prepared.title));
      teacherDetails(activityHost, board, index, control);
      return;
    }
    const controls = control("div", "");
    controls.className = "prepared-controls";
    const jump = document.createElement("select");
    jump.setAttribute("aria-label", "Jump to whiteboard");
    jump.append(...run.prepared.boards.map(({ title }, i) => new Option(`${i + 1} · ${title}`, i + 1)));
    jump.value = boardPage;
    jump.onchange = () => showPrepared(run.prepared.boards.length, Number(jump.value));
    controls.append(jump);
    const count = board.items?.length ?? board.units?.length ?? 0;
    const move = direction => changePrepared({
      id: crypto.randomUUID(), positions: { ...run.positions, [boardPage]: index + direction },
    });
    if (count) {
      const previous = control("button", board.units ? "Previous unit" : "Previous item", () => move(-1));
      const next = control("button", board.units ? "Next unit" : "Next item", () => move(1));
      previous.disabled = index === 0;
      next.disabled = index === count - 1;
      controls.append(previous, next);
    }
    if (board.items) {
      const key = `${boardPage}:${index}`;
      const reveal = control("button", "Reveal", () => changePrepared({
        responses: { ...run.responses, [key]: { ...run.responses[key], revealed: true } },
      }));
      reveal.disabled = Boolean(state.revealed);
      controls.append(reveal);
      if (board.layout === "spelling") {
        const retry = control("button", "Retry", () => {
          const responses = { ...run.responses };
          delete responses[key];
          changePrepared({ id: crypto.randomUUID(), responses });
        });
        retry.disabled = state.result?.correct !== false || Boolean(state.revealed);
        controls.append(retry);
      }
    }
    tools.append(controls);
    renderPreparedState(state);
    teacherDetails(activityHost, board, index, control);
    const response = run.responses[`${boardPage}:${index}`];
    if (response?.submitted) {
      activityHost.querySelector(".prepared-notes").append(control("p", `Submitted: ${response.submitted}`));
    }
  }

  function renderPreparedState(state) {
    const { current, result, revealed } = state;
    activityHost.replaceChildren();
    status.textContent = "";
    if (!current) {
      activityHost.append(control("p", "Your teacher will open the lesson soon."));
      return;
    }
    const panel = control("div", "");
    renderPrepared(panel, current, control);
    activityHost.append(panel);
    if (!current.type) return;
    const form = answerPanel(current, !teacher && !state.finished, value => submitAnswer(state.id, value));
    panel.append(form);
    if (current.type === types[0]) {
      const selected = result?.selected;
      const correctOptions = Array.isArray(revealed) ? revealed : result?.correct ? [selected] : [];
      [...form.querySelectorAll("button")].forEach((button, option) => {
        const correct = correctOptions.includes(option);
        if (!correct && option !== selected) return;
        button.dataset.answerState = correct ? "correct" : "incorrect";
        button.append(document.createTextNode(correct ? " · Correct answer" : " · Your answer"));
      });
    } else if (typeof revealed === "string") {
      panel.append(control("p", `Answer: ${revealed}`));
    }
    if (result?.correct) status.textContent = "Correct!";
    else if (result?.correct === false) {
      status.textContent = current.type === types[0] ? "Take a look at the correct answer." : "Try again when your teacher opens Retry.";
    }
  }

  function submitAnswer(id, value) {
    if (pending || snapshot?.id !== id) return;
    unlock();
    pending = { id, attempt: crypto.randomUUID(), value };
    status.textContent = "Checking…";
    sync();
    clearInterval(retryTimer);
    retryTimer = setInterval(sync, 1500);
  }

  function gradePrepared(value) {
    const state = preparedView();
    if (!state.current?.type || state.finished || value.id !== state.id ||
        typeof value.attempt !== "string" || !/^[\w-]{36}$/.test(value.attempt) ||
        typeof value.value !== "string" || value.value.length > 250) return sync();
    const board = run.prepared.boards[boardPage - 1];
    const index = run.positions[boardPage] ?? 0;
    const item = board.items[index];
    const selected = state.current.options.indexOf(value.value);
    if (!item.key && selected < 0) return sync();
    const correct = item.key ? item.key.toLowerCase() === value.value.trim().toLowerCase() : item.accepted.includes(selected);
    const response = { attempt: value.attempt, correct,
      ...(item.key ? { submitted: value.value.trim() } : { selected, revealed: !correct }) };
    changePrepared({ responses: { ...run.responses, [`${boardPage}:${index}`]: response },
      completed: correct ? { ...run.completed, [boardPage]: true } : run.completed });
  }

  function drawTeacher() {
    if (!teacher) return;
    const edit = control("button", "Edit lesson template", editTemplate);
    const sounds = control("button", "Sound settings", soundSettings);
    edit.dataset.privateArcade = sounds.dataset.privateArcade = "";
    tools.replaceChildren(...(run?.prepared ? [sounds] : [edit, sounds]));
    if (!run) {
      tools.append(control("button", "Prepared lesson templates", () => openPreparedTemplate({
        dialog, control, onSelect: selectPrepared,
      })));
    }
    if (run?.prepared) return drawPrepared();
    if (!run) {
      activityHost.replaceChildren(control("p", preparedSelection
        ? `${preparedSelection.title} is ready. Start or schedule the lesson for your selected student.`
        : "Set up a reusable lesson, then start a class to share activities."));
      if (preparedSelection) tools.append(control("button", "Clear prepared selection", () => selectPrepared()));
      return;
    }
    const picker = document.createElement("select");
    picker.setAttribute("aria-label", "Lesson stage");
    stages.forEach((stage, index) => {
      const option = control("option", stage);
      option.value = index;
      picker.append(option);
    });
    picker.value = run.stage;
    picker.onchange = () => change({ stage: Number(picker.value), id: crypto.randomUUID(), mode: "closed", result: null, attempts: [] });
    tools.append(picker);
    const next = control("button", "Advance", () => {
      picker.value = run.stage + 1;
      picker.onchange();
    });
    next.disabled = run.stage === stages.length - 1;
    tools.append(next);
    if (view().activity) {
      tools.append(control("button", run.mode === "open" ? "Pause answers" : "Open answers",
        () => change({ mode: run.mode === "open" ? "closed" : "open" })),
      control("button", "Reveal answer", () => change({ mode: "reveal" })));
    }
    present(view());
  }

  function change(fields) {
    if (commit({ ...run, ...fields })) {
      drawTeacher();
      sync();
    }
  }

  function dialog(title) {
    const modal = document.createElement("dialog");
    modal.setAttribute("aria-label", title);
    modal.append(control("h3", title), control("button", "Close", () => modal.close()));
    modal.addEventListener("close", () => modal.remove(), { once: true });
    host.append(modal);
    return modal;
  }

  function field(parent, caption, element) {
    const label = control("label", caption);
    label.append(element);
    parent.append(label);
    return element;
  }

  function editTemplate() {
    const modal = dialog("Reusable lesson template");
    const form = document.createElement("form");
    modal.append(form);
    const rows = [1, 2, 3, 4].map(stage => {
      const group = document.createElement("fieldset");
      group.append(control("legend", stages[stage]));
      form.append(group);
      const item = template.find(entry => entry.stage === stage);
      const type = field(group, "Activity", document.createElement("select"));
      type.append(new Option("Use whiteboard or materials only", ""), ...types.map(value => new Option(value, value)));
      type.value = item?.type || "";
      const prompt = field(group, "Prompt", document.createElement("input"));
      prompt.maxLength = 300;
      prompt.value = item?.prompt || "";
      const options = field(group, "Choices or shuffled words (one per line)", document.createElement("textarea"));
      options.maxLength = 900;
      options.value = item?.options.join("\n") || "";
      const keys = field(group, "Accepted answers (one per line)", document.createElement("textarea"));
      keys.maxLength = 900;
      keys.value = item?.keys.join("\n") || "";
      const loose = field(group, "Ignore punctuation", document.createElement("input"));
      loose.type = "checkbox";
      loose.checked = item?.loose ?? true;
      const points = field(group, "Rewards points", document.createElement("select"));
      points.append(...[1, 2, 3, 5].map(value => new Option(value, value)));
      points.value = item?.points || 3;
      return { stage, type, prompt, options, keys, loose, points };
    });
    const error = control("p", "");
    error.setAttribute("role", "alert");
    function collect() {
      return rows.filter(row => row.type.value).map(row => {
        const type = row.type.value;
        const lines = input => input.value.split("\n").map(value => value.trim()).filter(Boolean);
        const keys = lines(row.keys);
        let options = type === types[2] ? [] : lines(row.options);
        if (!row.prompt.value.trim() || !keys.length || keys.some(key => key.length > 250 || !normalized(key, row.loose.checked)) ||
            (type !== types[2] && (options.length < 2 || options.length > 16 || options.some(word => word.length > 100)))) {
          throw Error(`Check the prompt, options and answers for ${stages[row.stage]}.`);
        }
        const isAccepted = value => keys.some(key => normalized(key, row.loose.checked) === normalized(value, row.loose.checked));
        if (type === types[0] && options.filter(isAccepted).length !== 1) throw Error("Multiple choice needs exactly one correct option.");
        if (type === types[1]) {
          const tokens = value => normalized(value, row.loose.checked).split(" ").sort().join(" ");
          if (keys.some(key => tokens(key) !== tokens(options.join(" ")))) throw Error("Each accepted sentence must use the supplied words.");
          if (isAccepted(options.join(" "))) {
            const index = options.findIndex(word => word !== options[0]);
            if (index < 0) throw Error("Use distinct words so the sentence can be shuffled.");
            [options[0], options[index]] = [options[index], options[0]];
            if (isAccepted(options.join(" "))) throw Error("Enter the sentence words in a different order.");
          }
        }
        return { stage: row.stage, type, prompt: row.prompt.value.trim(), options, keys, loose: row.loose.checked, points: Number(row.points.value) };
      });
    }
    const save = control("button", run ? "Save and apply to this class" : "Save template");
    save.type = "submit";
    form.onsubmit = event => {
      event.preventDefault();
      try {
        const plan = collect();
        if (run && run.stage > 0) throw Error("Apply template changes during Greenroom, before opening the lesson.");
        localStorage.setItem(templateKey, JSON.stringify(plan));
        template = plan;
        if (run) change({ plan });
        modal.close();
      } catch (problem) { error.textContent = problem.message; }
    };
    const previews = document.createElement("div");
    const previewStage = field(form, "Preview stage", document.createElement("select"));
    previewStage.append(...rows.map(({ stage }) => new Option(stages[stage], stage)));
    form.append(control("button", "Preview activity", () => {
      try {
        const item = collect().find(entry => entry.stage === Number(previewStage.value));
        error.textContent = "";
        previews.replaceChildren(control("p", item?.prompt || "Use whiteboard or materials in this stage."));
        if (item) previews.append(answerPanel(item, true, value => {
          error.textContent = item.keys.some(key => normalized(key, item.loose) === normalized(value, item.loose))
            ? "Preview: correct." : "Preview: try again.";
        }));
      } catch (problem) { error.textContent = problem.message; }
    }), save, previews, error);
    modal.showModal();
  }

  function soundSettings() {
    const modal = dialog("Arcade sound settings");
    const pack = field(modal, "Sound pack", document.createElement("select"));
    pack.append(new Option("Classic", "classic"), new Option("Pixel", "pixel"));
    pack.value = sound.pack;
    const volume = field(modal, "Volume", document.createElement("input"));
    Object.assign(volume, { type: "range", min: 0, max: 1, step: .05, value: sound.volume });
    const mute = field(modal, "Mute", document.createElement("input"));
    Object.assign(mute, { type: "checkbox", checked: sound.mute });
    const reactions = field(modal, "Play a friendly retry sound", document.createElement("input"));
    Object.assign(reactions, { type: "checkbox", checked: sound.reactions });
    const update = () => {
      sound = { pack: pack.value, volume: Number(volume.value), mute: mute.checked, reactions: reactions.checked };
      try { localStorage.setItem("tc.arcade.sound", JSON.stringify(sound)); }
      catch { status.textContent = "Sound settings apply to this tab only. Browser storage is unavailable."; }
      sync();
    };
    modal.onchange = update;
    modal.append(control("button", "Preview success", () => { unlock(); play(sound, true); }),
      control("button", "Preview retry", () => { unlock(); play({ ...sound, reactions: true }, false); }));
    modal.showModal();
  }

  function settlePending(value, closed) {
    if (!pending || (pending.id === value.id && pending.attempt !== value.result?.attempt && !closed)) return;
    if (pending.attempt === value.result?.attempt && feedback !== pending.attempt) {
      feedback = pending.attempt;
      play(value.sound || defaultSound, value.result.correct);
    }
    pending = undefined;
    clearInterval(retryTimer);
  }

  function receive(value) {
    if (!room || !value) return;
    if (teacher) {
      if (run?.prepared) return gradePrepared(value);
      if (!run || value.id !== run.id || run.mode !== "open" || run.result?.correct ||
          !/^[\w-]{36}$/.test(value.attempt) || typeof value.value !== "string" || value.value.length > 250) return sync();
      if (run.attempts.includes(value.attempt) || run.attempts.length >= 250) return sync();
      const item = run.plan.find(entry => entry.stage === run.stage);
      if (!item) return;
      const correct = item.keys.some(key => normalized(key, item.loose) === normalized(value.value, item.loose));
      const result = { id: run.id, attempt: value.attempt, correct };
      const previouslyCompleted = run.completed[run.stage];
      const completed = correct ? { ...run.completed, [run.stage]: true } : run.completed;
      if (!commit({ ...run, result, completed, attempts: [...run.attempts, value.attempt] })) return;
      if (correct && !previouslyCompleted) {
        try {
          if (award(item.points)) commit({ ...run, result: { ...result, awarded: item.points } });
          else status.textContent = "Correct answer saved. Rewards was unavailable.";
        } catch { status.textContent = "Correct answer saved. Check Rewards before awarding points manually."; }
      }
      if (!correct || run.result.awarded || previouslyCompleted) markFeedback(run.result);
      sync();
      return;
    }
    if (value.prepared === true) {
      heading.hidden = true;
      settlePending(value, value.finished);
      snapshot = value;
      const signature = JSON.stringify([value.id, value.current, value.result, value.revealed, value.finished]);
      if (showing !== signature) {
        showing = signature;
        onPreparedWaiting(!value.current);
        renderPreparedState(value);
      }
      return;
    }
    if (!Number.isInteger(value.stage) || !stages[value.stage] || !["closed", "open", "reveal"].includes(value.mode)) return;
    settlePending(value, value.mode !== "open");
    snapshot = value;
    present(value);
  }

  drawTeacher();
  return {
    get selection() { return preparedSelection; },
    boardChanged(page) {
      if (boardPage === page) return;
      boardPage = page;
      if (run?.prepared) changePrepared({ id: crypto.randomUUID() });
    },
    open(id, prepared) {
      if (room === id) return;
      room = id;
      showing = undefined;
      if (teacher) {
        run = load(runKey(), null);
        if (!run) {
          const fresh = prepared ? { ...newRun([]), prepared, positions: {}, responses: {} } : newRun(template);
          if (!commit(fresh)) run = fresh;
        }
        if (run.prepared) showPrepared(run.prepared.boards.length);
      }
      host.hidden = false;
      status.textContent = "";
      activityHost.replaceChildren();
      if (teacher) drawTeacher();
      else activityHost.append(control("p", "Waiting for your teacher to start an activity."));
    },
    close() {
      room = run = snapshot = pending = showing = feedback = undefined;
      clearInterval(retryTimer);
      heading.hidden = false;
      activityHost.replaceChildren();
      status.textContent = "";
      host.hidden = !teacher;
      drawTeacher();
    },
    receive, sync,
    completedActivities() {
      if (run?.prepared) return [run.completed[3] && types[2], run.completed[4] && types[0]].filter(Boolean);
      return run?.plan.filter(item => run.completed[item.stage]).map(item => item.type) || [];
    },
    setAward(callback) { award = callback; },
    observeScore(total, avatar) {
      if (!teacher || !run || !Number.isSafeInteger(total) || total < 0) return;
      const threshold = Math.floor(total / 10);
      const previous = run.milestone;
      if (previous !== null && threshold <= previous) return;
      if (!commit({ ...run, milestone: threshold }) || previous === null) return;
      const event = { first: previous + 1, last: threshold, avatar };
      celebrate(event);
      send(event, "tc.celebration");
    },
  };
}
