import { classroomRequest, isInvite, mountClassroom, productionService, serviceURL } from "./classroom.js?v=11";
import { mountLessonNotes } from "./lesson-notes.js?v=9";
import { mountLessonIdeas } from "./lesson-ideas.js?v=9";
import { mountLessonMaterials } from "./lesson-materials.js?v=11";

const find = selector => document.querySelector(selector);
const frame = find("#rewards");
const classPicker = find("#class-picker");
const students = find("#students");
const progress = find("#goal-progress");
const acknowledge = find("#acknowledge");
const status = find("#status");
const newSolo = find("#new-solo");
const soloDialog = find("#solo-dialog");
const soloForm = find("#solo-form");
const soloName = find("#solo-name");
const avatarButton = find("#choose-avatar");
const actionButtons = [...find("#actions").querySelectorAll("button")];

let bridge;
let current;
let selectedId;
let lastSnapshot = "";
let lastRoster = "";

const classroomHost = find("#classroom");
const classroom = mountClassroom(classroomHost, "teacher");
classroom.setPageLoader(mountLessonMaterials(find("#lesson-materials-content"), classroom.worksheetTarget));
const notes = mountLessonNotes(find("#lesson-notes-content"), (method, args) => {
  if (!bridge) throw new Error("Rewards is unavailable.");
  if (method === "saveCloseout") checkLessonScope(method, args);
  return bridge[method](args);
});
mountLessonIdeas(find("#lesson-ideas-content"), notes.previewIdeaDraft);
const setup = find("#classroom-setup");
const setupForm = find("#classroom-setup-form");
const setupButton = find("#setup-classroom");
const startLesson = find("#start-lesson");
const launchHelp = find("#lesson-launch-help");
const copyClassroom = find("#copy-classroom");
const endLesson = find("#end-lesson");
const lessonStatus = find("#lesson-status");
const goalSettings = find("#goal-settings");
const lessonMeter = find("#lesson-meter");
const accessKeyPattern = /^[A-Za-z0-9_-]{32,256}$/;
let classroomConfig = readSession("tc-setup", item => typeof item.key === "string" && accessKeyPattern.test(item.key));
let activeLesson = readSession("tc-teacher-session", item => typeof item.room === "string" &&
  typeof item.classId === "string" && typeof item.studentId === "string" &&
  isInvite(item.teacher) && isInvite(item.student));
let starting = false;

function readSession(key, valid) {
  try {
    const item = JSON.parse(sessionStorage.getItem(key));
    if (item && valid(item)) return { ...item, endpoint: serviceURL(item.endpoint) };
  } catch { /* Invalid local session data should not block the teaching room. */ }
  return null;
}

function checkLessonScope(method, args) {
  if (!activeLesson) return;
  const wrongClass = args?.classId && args.classId !== activeLesson.classId;
  const wrongStudent = args?.studentId && args.studentId !== activeLesson.studentId;
  const switching = method === "createSoloClass" || (method === "selectClass" && args !== activeLesson.classId);
  if (wrongClass || wrongStudent || switching ||
      (method === "goalSettings" && bridge.snapshot().classId !== activeLesson.classId)) {
    throw new Error("Leave the active lesson before changing another Rewards class or student.");
  }
}

function storeSession(key, value) {
  try {
    if (value) sessionStorage.setItem(key, JSON.stringify(value));
    else sessionStorage.removeItem(key);
  } catch {
    lessonStatus.textContent = "This browser could not retain the classroom on refresh.";
  }
}

function selection() {
  return current && selectedId ? { classId: current.classId, studentId: selectedId } : undefined;
}

function updateClassroom() {
  const selected = selection();
  startLesson.hidden = Boolean(activeLesson);
  launchHelp.hidden = Boolean(activeLesson);
  startLesson.disabled = starting || !selected;
  setupButton.disabled = starting;
  copyClassroom.hidden = !activeLesson;
  endLesson.hidden = !activeLesson;
  classPicker.disabled = !current || Boolean(activeLesson);
  newSolo.disabled = !current || Boolean(activeLesson);
  goalSettings.disabled = !current;
  lessonMeter.hidden = !activeLesson || !current;
  lessonMeter.textContent = current ? "Dance break · " + find("#goal-count").textContent : "";
  notes.show(selected);
  const sameStudent = current?.classId === activeLesson?.classId &&
    current?.students.some(student => student.id === activeLesson?.studentId);
  if (activeLesson) classroom.publishGoal(sameStudent && current?.students.length === 1 ? current.goal : null);
}

let startAfterSetup = false;
const teacherKeyField = setupForm.elements.key;
const setupError = find("#setup-error");
const revealKey = find("#reveal-classroom-key");

function showSetup(start = false, error = "", endpoint = classroomConfig?.endpoint || productionService) {
  startAfterSetup = start;
  setupForm.reset();
  teacherKeyField.type = "password";
  revealKey.textContent = "Show key";
  setupError.textContent = error;
  setupForm.elements.endpoint.value = endpoint;
  setup.showModal();
}

setupButton.onclick = () => showSetup();
find("#cancel-setup").onclick = () => setup.close();
setup.addEventListener("close", () => {
  if (setup.open) return;
  setupForm.reset();
  teacherKeyField.type = "password";
});
revealKey.onclick = () => {
  const reveal = teacherKeyField.type === "password";
  teacherKeyField.type = reveal ? "text" : "password";
  revealKey.textContent = reveal ? "Hide key" : "Show key";
};
setupForm.onsubmit = event => {
  event.preventDefault();
  try {
    const endpoint = serviceURL(setupForm.elements.endpoint.value);
    const key = teacherKeyField.value.trim();
    if (!key) throw new Error("Paste the teacher access key configured on this classroom service.");
    if (!accessKeyPattern.test(key)) throw new Error("Check the key. It uses 32–256 letters, numbers, underscores, or hyphens.");
    classroomConfig = { endpoint, key };
    storeSession("tc-setup", classroomConfig);
    setupForm.reset();
    setup.close();
    if (startAfterSetup) void startLesson.onclick();
    else lessonStatus.textContent = "Setup saved for this tab. Choose Start lesson to open the classroom.";
  } catch (error) {
    setupError.textContent = error.message;
    teacherKeyField.focus();
  }
};

function joinClassroom() {
  find("#legacy-call").open = false;
  const meet = find("#meet");
  if (!meet.hidden) {
    meet.removeAttribute("src");
    meet.hidden = true;
    find("#open-meet").hidden = false;
    find("#meet-link").hidden = true;
    find("#copy-invite").hidden = true;
    find("#call-status").textContent = "";
  }
  updateClassroom();
  classroom.join({ endpoint: activeLesson.endpoint, capability: activeLesson.teacher, room: activeLesson.room });
}

startLesson.onclick = async () => {
  const selected = selection();
  if (!selected || starting) return;
  if (!classroomConfig) return showSetup(true);
  starting = true;
  startLesson.disabled = true;
  setupButton.disabled = true;
  lessonStatus.textContent = "Starting classroom…";
  try {
    const { endpoint, key } = classroomConfig;
    const invite = await classroomRequest(endpoint, "/classrooms", key);
    if (selected.classId !== current?.classId || selected.studentId !== selectedId) {
      throw new Error("The Rewards selection changed. Start the lesson again for the correct student.");
    }
    notes.finish();
    notes.reopen(selected);
    activeLesson = { ...invite, ...selected, endpoint };
    storeSession("tc-teacher-session", activeLesson);
    lessonStatus.textContent = "Invite one student. The link is valid for eight hours.";
    joinClassroom();
  } catch (error) {
    if (error.status === 401) {
      const endpoint = classroomConfig.endpoint;
      classroomConfig = null;
      storeSession("tc-setup", null);
      lessonStatus.textContent = "";
      showSetup(true, "The classroom service rejected this key. Check the service URL and paste its teacher access key.", endpoint);
    } else {
      lessonStatus.textContent = error.message === "Failed to fetch"
        ? "Cannot reach the classroom service. LiveKit Meet is available below." : error.message;
    }
  } finally {
    starting = false;
    updateClassroom();
  }
};

copyClassroom.onclick = async () => {
  const invite = new URL("./student.html", location.href);
  invite.hash = new URLSearchParams({ service: activeLesson.endpoint, invite: activeLesson.student }).toString();
  try {
    await navigator.clipboard.writeText(invite.href);
    lessonStatus.textContent = "Student invite copied.";
  } catch {
    const input = document.createElement("input");
    input.readOnly = true;
    input.value = invite.href;
    copyClassroom.after(input);
    input.select();
    input.addEventListener("blur", () => input.remove(), { once: true });
    lessonStatus.textContent = "Student invite selected. Copy it with your keyboard.";
  }
};

endLesson.onclick = () => {
  notes.finish();
  activeLesson = null;
  storeSession("tc-teacher-session", null);
  classroom.disconnect().catch(() => {});
  classroom.prepare();
  updateClassroom();
  lessonStatus.textContent = "You left the classroom.";
};

if (activeLesson) joinClassroom();
else classroom.prepare();


function updateActions() {
  const enabled = current?.students.some(student => student.id === selectedId) &&
    (!activeLesson || (current.classId === activeLesson.classId && selectedId === activeLesson.studentId));
  for (const button of actionButtons) button.disabled = !enabled;
  avatarButton.disabled = !enabled;
  updateClassroom();
  avatarButton.textContent = current?.students.find(student => student.id === selectedId)?.avatarUrl
    ? "Change avatar"
    : "Choose avatar";
  for (const button of students.children) {
    button.setAttribute("aria-pressed", String(button.dataset.studentId === selectedId));
    button.disabled = Boolean(activeLesson && (current?.classId !== activeLesson.classId ||
      button.dataset.studentId !== activeLesson.studentId));
  }
}

function show(snapshot) {
  const signature = JSON.stringify(snapshot);
  if (signature === lastSnapshot) return;
  lastSnapshot = signature;
  if (current?.classId !== snapshot.classId) selectedId = undefined;
  if (activeLesson?.classId === snapshot.classId &&
      snapshot.students.some(student => student.id === activeLesson.studentId)) selectedId = activeLesson.studentId;
  if (!snapshot.students.some(student => student.id === selectedId)) {
    selectedId = snapshot.students.length === 1 ? snapshot.students[0].id : undefined;
  }

  const classSignature = JSON.stringify(snapshot.classes);
  if (classPicker.dataset.classes !== classSignature) {
    classPicker.replaceChildren(...snapshot.classes.map(({ label, id }) => new Option(label, id)));
    classPicker.dataset.classes = classSignature;
  }
  classPicker.disabled = false;
  newSolo.disabled = false;
  classPicker.value = snapshot.classId;

  const roster = JSON.stringify(snapshot.students);
  if (lastRoster !== roster) {
    const buttons = new Map([...students.children].map(button => [button.dataset.studentId, button]));
    const next = snapshot.students.map(student => {
      const button = buttons.get(student.id) ?? document.createElement("button");
      const label = student.warned ? `${student.name} · ${student.today} · warned` : `${student.name} · ${student.today}`;
      button.type = "button";
      button.dataset.studentId = student.id;
      if (!button.firstChild) button.append(document.createElement("span"));
      button.lastChild.textContent = label;
      const avatar = button.querySelector("img");
      if (!student.avatarUrl) avatar?.remove();
      else if (avatar?.src !== student.avatarUrl) {
        const image = new Image();
        image.src = student.avatarUrl;
        image.alt = "";
        image.className = "profile-avatar";
        if (avatar) avatar.replaceWith(image);
        else button.prepend(image);
      }
      return button;
    });
    if (next.length !== students.children.length || next.some((button, index) => button !== students.children[index])) {
      students.replaceChildren(...next);
    }
    lastRoster = roster;
  }

  current = snapshot;
  const goal = snapshot.goal;
  progress.max = goal.target;
  progress.value = Math.min(goal.earned, goal.target);
  find("#goal-count").textContent = goal.done
    ? `${goal.earned} / ${goal.target} · Dance break ready`
    : `${goal.earned} / ${goal.target} points · Round ${goal.round}`;
  acknowledge.hidden = !goal.done;
  updateActions();
}

function attempt(action) {
  try {
    action();
  } catch (error) {
    status.textContent = error.message;
  }
}

function invoke(method, args) {
  if (!bridge) throw new Error("Rewards is loading. Try again when the roster appears.");
  checkLessonScope(method, args);
  let snapshot = bridge[method](args);
  if (method === "snapshot" && activeLesson && snapshot.classId !== activeLesson.classId &&
      snapshot.classes.some(item => item.id === activeLesson.classId)) {
    snapshot = bridge.selectClass(activeLesson.classId);
  }
  show(snapshot);
  return snapshot;
}

// The stdio MCP server uses the same commands as the teacher toolbar.
window.TeacherChrisRoom = Object.freeze({
  listStudents() {
    const { classId, students } = invoke("snapshot");
    return { classId, students };
  },
  getLeaderboard({ scope }) {
    const { classId, students } = invoke("snapshot");
    return {
      classId, scope,
      students: students
        .map(({ id, name, today, total }) => ({ id, name, points: scope === "today" ? today : total }))
        .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name)),
    };
  },
  getClassGoal() {
    const { classId, goal } = invoke("snapshot");
    return { classId, ...goal };
  },
  awardPoints(args) {
    const { classId, students, goal } = invoke("award", args);
    status.textContent = `+${args.amount} for ${students.find(student => student.id === args.studentId).name}.`;
    return { classId, student: students.find(student => student.id === args.studentId), goal };
  },
  giveWarning(args) {
    const { classId, students } = invoke("warning", args);
    const student = students.find(item => item.id === args.studentId);
    status.textContent = `Warning given to ${student.name}.`;
    return { classId, student };
  },
});

function attach() {
  bridge = undefined;
  current = undefined;
  lastSnapshot = "";
  classPicker.disabled = true;
  newSolo.disabled = true;
  acknowledge.hidden = true;
  updateActions();
  status.textContent = "Connecting to Rewards…";

  attempt(() => {
    const child = frame.contentWindow;
    if (child.location.origin !== location.origin || !["/Rewards/", "/Rewards/index.html"].includes(child.location.pathname)) {
      throw new Error("Rewards must load from /Rewards/ on this site.");
    }

    const ready = () => {
      bridge = child.TeacherChrisRewards;
      if (!bridge) {
        status.textContent = "This version of Rewards could not connect to the room.";
        return;
      }
      attempt(() => {
        const snapshot = invoke("snapshot");
        status.textContent = snapshot.students.length ? "Select a student to award points." : "This class has no students.";
      });
    };
    if (child.TeacherChrisRewards) return ready();

    const script = child.document.createElement("script");
    script.src = new URL("./rewards-bridge.js?v=4", location.href);
    script.onload = ready;
    script.onerror = () => { status.textContent = "The Rewards adapter could not load."; };
    child.document.head.append(script);
  });
}

frame.addEventListener("load", attach);
frame.src = "/Rewards/";
window.setInterval(() => {
  if (bridge) attempt(() => invoke("snapshot"));
}, 1000);

classPicker.addEventListener("change", () => attempt(() => {
  const snapshot = invoke("selectClass", classPicker.value);
  status.textContent = snapshot.students.length ? "Select a student to award points." : "This class has no students.";
}));

students.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button || !current) return;
  selectedId = button.dataset.studentId;
  updateActions();
});

find("#actions").addEventListener("click", event => attempt(() => {
  const button = event.target.closest("button");
  if (!button || !current || !selectedId) return;
  const args = { classId: current.classId, studentId: selectedId };
  if (button.id === "warning") window.TeacherChrisRoom.giveWarning(args);
  else window.TeacherChrisRoom.awardPoints({ ...args, amount: Number(button.dataset.amount) });
}));

acknowledge.addEventListener("click", () => attempt(() => {
  const { classId, goal } = current;
  invoke("acknowledge", { classId, day: goal.day, round: goal.round });
  status.textContent = "Dance break recorded. The next round is open.";
}));

newSolo.addEventListener("click", () => {
  soloForm.reset();
  find("#solo-error").textContent = "";
  soloDialog.showModal();
  soloName.focus();
});

find("#cancel-solo").addEventListener("click", () => soloDialog.close());

soloForm.addEventListener("submit", event => {
  event.preventDefault();
  try {
    const { students } = invoke("createSoloClass", soloName.value);
    soloDialog.close();
    status.textContent = students.length ? `${students[0].name}’s 1-on-1 class is ready.` : "The 1-on-1 class is open.";
  } catch (error) {
    find("#solo-error").textContent = error.message;
  }
});

goalSettings.onclick = () => attempt(() => {
  invoke("goalSettings");
  const full = find("#full-rewards");
  full.open = true;
  full.scrollIntoView({ block: "nearest" });
  frame.focus();
});

avatarButton.addEventListener("click", () => attempt(() => {
  invoke("chooseAvatar", { classId: current.classId, studentId: selectedId });
  const full = find("#full-rewards");
  full.open = true;
  full.scrollIntoView({ block: "nearest" });
  frame.focus();
}));

find("#open-meet").addEventListener("click", event => {
  const meet = find("#meet");
  const link = find("#meet-link");
  const copy = find("#copy-invite");
  const invite = new URL(`/rooms/${crypto.randomUUID()}`, "https://meet.livekit.io");
  link.href = invite.href;
  meet.src = invite.href;
  meet.hidden = false;
  link.hidden = false;
  copy.hidden = false;
  event.target.hidden = true;
  copy.focus();
});

find("#copy-invite").addEventListener("click", async () => {
  const link = find("#meet-link");
  const message = find("#call-status");
  try {
    await navigator.clipboard.writeText(link.href);
    message.textContent = "Invite copied.";
  } catch {
    message.textContent = "Copy the link from the separate call tab.";
    link.focus();
  }
});
