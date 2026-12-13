// A private template is imported by the teacher. Only the selected board/item
// is projected into the classroom. Never serialize a template for a peer.
const storageKey = "tc.arcade.prepared.v1";
const readerURL = "https://youngstunners88.github.io/go-movers-reader/";
const letters = "ABCD";
const layoutTypes = ["questions", "language", "spelling", "grammar", "reader", "discussion"];

const shortText = (text, max = 300) => typeof text === "string" && text.trim() && text.length <= max;
const lines = (items, max) => Array.isArray(items) && items.length > 0 && items.length <= max &&
  items.every(text => shortText(text, 1200));

export function validatePrepared(value) {
  if (value?.format !== "teacherchris-prepared-v1" || !shortText(value.title, 100) ||
      !Array.isArray(value.boards) || value.boards.length !== layoutTypes.length) return false;
  return value.boards.every((board, index) => {
    if (board?.layout !== layoutTypes[index] || !shortText(board.title) || !lines(board.notes, 20)) return false;
    switch (board.layout) {
      case "questions":
      case "discussion":
        return lines(board.prompts, 6);
      case "language":
        return Array.isArray(board.sections) && board.sections.length === 2 && board.sections.every(section =>
          shortText(section.title) && shortText(section.example) && shortText(section.task) &&
          Array.isArray(section.rows) && section.rows.length <= 4 && section.rows.every(row =>
            Array.isArray(row) && row.length >= 2 && row.length <= 3 && lines(row, 3)));
      case "spelling":
        return Array.isArray(board.items) && board.items.length === 11 && board.items.every(item =>
          shortText(item?.key, 60) && shortText(item.round, 30) && shortText(item.note));
      case "grammar":
        return Array.isArray(board.items) && board.items.length === 20 && board.items.every(item =>
          shortText(item?.prompt) && lines(item.options, 4) && item.options.length === 4 &&
          Array.isArray(item.accepted) && item.accepted.length > 0 && item.accepted.every(index =>
            Number.isInteger(index) && index >= 0 && index < 4) && shortText(item.note, 1200));
      case "reader":
        return Array.isArray(board.units) && board.units.length === 2 && board.units.every((unit, index) =>
          unit?.page === [6, 8][index] && shortText(unit.title) && shortText(unit.prompt) && shortText(unit.note));
      default:
        return false;
    }
  });
}

export function readPrepared() {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey));
    if (validatePrepared(value)) return value;
  } catch { /* A private template can be reimported if browser storage was cleared. */ }
}

export function projectPrepared(board, index) {
  const base = { layout: board.layout, title: board.title };
  switch (board.layout) {
    case "questions":
    case "discussion":
      return { ...base, prompts: board.prompts };
    case "language":
      return { ...base, sections: board.sections.map(({ title, example, rows, task }) => ({ title, example, rows, task })) };
    case "reader": {
      const { title, prompt } = board.units[index];
      return { ...base, title, prompts: [prompt] };
    }
    case "spelling": {
      const { round } = board.items[index];
      return { ...base, type: "Spelling", prompt: `Word ${index + 1} of ${board.items.length} · ${round}`, options: [] };
    }
    case "grammar": {
      const { prompt, options } = board.items[index];
      return { ...base, type: "Multiple choice", counter: `Question ${index + 1} of ${board.items.length}`,
        prompt, options: options.map((option, index) => `${letters[index]}) ${option}`) };
    }
  }
}

export function renderPrepared(host, board, control) {
  host.className = "prepared-board prepared-" + board.layout;
  host.append(control("h3", board.title));
  if (board.counter) host.append(control("p", board.counter));
  if (board.prompt) host.append(control("p", board.prompt));
  if (board.prompts) {
    const prompts = control("ul", "");
    prompts.append(...board.prompts.map(prompt => control("li", prompt)));
    host.append(prompts);
  }
  for (const group of board.sections || []) {
    const section = control("section", "");
    section.append(control("h4", group.title), control("p", group.example));
    const rows = control("dl", "");
    for (const [word, label, definition] of group.rows) {
      const row = control("div", "");
      row.append(control("dt", word), control("dd", label));
      if (definition) row.append(control("dd", definition));
      rows.append(row);
    }
    section.append(rows, control("p", group.task));
    host.append(section);
  }
}

export function teacherDetails(host, board, index, control) {
  const details = control("details", "");
  details.className = "prepared-notes";
  details.dataset.privateArcade = "";
  details.open = true;
  details.append(control("summary", "Teacher notes"));
  const list = control("ul", "");
  list.append(...board.notes.map(note => control("li", note)));
  details.append(list);
  const item = board.items?.[index];
  if (item) {
    const key = item.key || letters[item.accepted[0]];
    details.append(control("p", `Key: ${key}`), control("p", item.note));
  }
  const unit = board.units?.[index];
  if (unit) {
    const link = control("a", `Open reader page ${unit.page} · Exercise ${unit.page === 6 ? "A" : "B"}`);
    Object.assign(link, { href: `${readerURL}#page-${unit.page}`, target: "_blank", rel: "noopener noreferrer" });
    details.append(control("p", unit.note), link);
  }
  host.append(details);
}

export function openPreparedTemplate({ dialog, control, onSelect }) {
  const modal = dialog("Prepared lesson templates");
  const importLabel = control("label", "Import private lesson template");
  const file = document.createElement("input");
  file.type = "file";
  file.accept = ".json,application/json";
  importLabel.append(file);
  const preview = control("section", "");
  const status = control("p", "");
  status.setAttribute("role", "status");
  modal.append(importLabel, control("p", "The template stays in this teacher browser. Import the source PDFs separately as private references in Lesson materials."), preview, status);
  function show(template) {
    preview.replaceChildren();
    if (!template) return;
    const board = document.createElement("select");
    board.setAttribute("aria-label", "Preview whiteboard");
    board.append(...template.boards.map(({ title }, index) => new Option(`${index + 1} · ${title}`, index)));
    const item = document.createElement("select");
    item.setAttribute("aria-label", "Preview item");
    const sample = control("div", "");
    const notes = control("div", "");
    const draw = () => {
      const selected = template.boards[Number(board.value)];
      const count = (selected.items || selected.units)?.length || 1;
      if (item.options.length !== count) item.replaceChildren(...Array.from({ length: count }, (_, index) => new Option(index + 1, index)));
      item.hidden = count === 1;
      sample.replaceChildren();
      notes.replaceChildren();
      const projected = projectPrepared(selected, Number(item.value));
      renderPrepared(sample, projected, control);
      if (projected.options?.length) sample.append(control("p", projected.options.join("  ·  ")));
      teacherDetails(notes, selected, Number(item.value), control);
    };
    board.onchange = () => { item.value = "0"; draw(); };
    item.onchange = draw;
    const runSheet = control("details", "");
    runSheet.append(control("summary", "Run sheet and answer keys"));
    const sequence = control("ol", "");
    for (const entry of template.boards) {
      const step = control("li", "");
      step.append(control("strong", entry.title), control("p", entry.notes[0]));
      if (entry.layout === "spelling") step.append(control("p", entry.items.map(item => item.key).join(", ")));
      if (entry.layout === "grammar") {
        step.append(control("p", entry.items.map((item, index) => `${index + 1} ${letters[item.accepted[0]]}`).join(" · ")));
      }
      sequence.append(step);
    }
    runSheet.append(sequence);
    preview.append(control("h4", template.title), runSheet, board, item, sample, notes,
      control("button", "Use for next lesson", () => { onSelect(template); modal.close(); }));
    draw();
  }
  file.onchange = async () => {
    const selected = file.files[0];
    if (!selected) return;
    try {
      if (selected.size > 150_000) throw Error();
      const imported = JSON.parse(await selected.text());
      if (!validatePrepared(imported)) throw Error();
      localStorage.setItem(storageKey, JSON.stringify(imported));
      show(imported);
      status.textContent = "Private lesson template saved.";
    } catch { status.textContent = "Could not save this template. Check the file and browser storage."; }
    finally { file.value = ""; }
  };
  show(readPrepared());
  modal.showModal();
}
