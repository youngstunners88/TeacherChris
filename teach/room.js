import { avatarChoices } from "./greenroom.js?v=22";
import { mountLessonServices } from "./lesson-services.js?v=22";
import { classroomRequest, isInvite, mountClassroom, productionService, rewardsPath, serviceURL } from "./classroom.js?v=22";
import { mountLessonNotes } from "./lesson-notes.js?v=22";
import { mountLessonIdeas } from "./lesson-ideas.js?v=22";
import { mountLessonMaterials } from "./lesson-materials.js?v=22";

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
const scheduleButton = find("#schedule-lesson");
const scheduleDialog = find("#schedule-lesson-dialog");
const scheduleForm = find("#schedule-lesson-form");
const scheduledPanel = find("#scheduled-lessons");
const scheduledList = find("#scheduled-list");
const scheduleStorage = "teacherchris.scheduledLessons.v1";
const launchHelp = find("#lesson-launch-help");
const copyClassroom = find("#copy-classroom");
const endLesson = find("#end-lesson");
const lessonStatus = find("#lesson-status");
const goalSettings = find("#goal-settings");
const lessonMeter = find("#lesson-meter");
let endpoint = readSession("tc-service", () => true)?.endpoint || productionService;
try { sessionStorage.removeItem("tc-setup"); } catch { /* A service override is optional. */ }
let scheduled = [];
try {
  const saved = JSON.parse(localStorage.getItem(scheduleStorage));
  if (Array.isArray(saved)) scheduled = saved.filter(item => item?.expiresAt > Date.now() &&
    Number.isSafeInteger(item.startsAt) && isInvite(item.student) && isInvite(item.teacher));
} catch { /* Scheduled lessons can be created with a fresh browser profile. */ }
let activeLesson = readSession("tc-teacher-session", item => typeof item.room === "string" &&
  typeof item.classId === "string" && typeof item.studentId === "string" &&
  isInvite(item.teacher) && isInvite(item.student));
let starting = false;
const serviceHost = find("#lesson-services");
const services = mountLessonServices(serviceHost, {
  session: () => activeLesson, notes, arcade: classroom.arcade, recording: classroom.recording,
});
classroom.authorizeRecording = services.authorized;
classroom.publishRecording = services.storeReplay;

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

const toolsToggle = find("#tools-toggle");
document.documentElement.classList.add("tc-teacher");
function showAllTools(full) {
  document.documentElement.classList.toggle("tc-full", full);
  toolsToggle.setAttribute("aria-pressed", String(full));
  toolsToggle.textContent = full ? "✨ Simple view" : "🧰 All tools";
  try { localStorage.setItem("tc.ui.full", full ? "1" : "0"); } catch { /* The view resets on refresh. */ }
}
let fullTools = false;
try { fullTools = localStorage.getItem("tc.ui.full") === "1"; } catch { /* Simple view by default. */ }
showAllTools(fullTools);
toolsToggle.onclick = () => showAllTools(!document.documentElement.classList.contains("tc-full"));

function updateClassroom() {
  const selected = selection();
  document.documentElement.dataset.step = activeLesson ? "3" : selected ? "2" : "1";
  startLesson.hidden = Boolean(activeLesson);
  launchHelp.hidden = Boolean(activeLesson);
  startLesson.disabled = starting || !selected;
  const prepared = classroom.arcade.selection;
  startLesson.textContent = prepared ? `Start ${prepared.title}` : "Start lesson";
  scheduleButton.textContent = prepared ? `Schedule ${prepared.title}` : "Schedule lesson";
  setupButton.disabled = starting;
  scheduleButton.hidden = Boolean(activeLesson);
  scheduleButton.disabled = starting || !selected;
  copyClassroom.hidden = !activeLesson;
  endLesson.hidden = !activeLesson;
  serviceHost.hidden = !activeLesson;
  classPicker.disabled = !current || Boolean(activeLesson);
  newSolo.disabled = !current || Boolean(activeLesson);
  goalSettings.disabled = !current;
  lessonMeter.hidden = !activeLesson || !current;
  lessonMeter.textContent = current ? "Dance break · " + find("#goal-count").textContent : "";
  notes.show(selected);
  const sameStudent = current?.classId === activeLesson?.classId &&
    current?.students.some(student => student.id === activeLesson?.studentId);
  if (activeLesson) {
    classroom.publishGoal(sameStudent && current?.students.length === 1 ? current.goal : null);
    const student = sameStudent && current.students.find(item => item.id === activeLesson.studentId);
    if (student) classroom.arcade.observeScore(student.total, student.avatarUrl);
  }
}

setupButton.onclick = () => {
  setupForm.elements.endpoint.value = endpoint;
  find("#setup-error").textContent = "";
  setup.showModal();
};
find("#cancel-setup").onclick = () => setup.close();
setupForm.onsubmit = event => {
  event.preventDefault();
  try {
    endpoint = serviceURL(setupForm.elements.endpoint.value);
    storeSession("tc-service", { endpoint });
    setup.close();
  } catch (error) { find("#setup-error").textContent = error.message; }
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
  classroom.join({ endpoint: activeLesson.endpoint, capability: activeLesson.teacher,
    room: activeLesson.room, prepared: activeLesson.prepared });
}

function activateLesson(lesson) {
  notes.finish();
  notes.reopen({ classId: lesson.classId, studentId: lesson.studentId });
  activeLesson = lesson;
  storeSession("tc-teacher-session", activeLesson);
  lessonStatus.textContent = "Copy the invite to share this classroom with the student or parent.";
  joinClassroom();
}

startLesson.onclick = async () => {
  const selected = selection();
  if (!selected || starting || activeLesson) return;
  starting = true;
  updateClassroom();
  lessonStatus.textContent = "Starting classroom…";
  const service = endpoint;
  const prepared = classroom.arcade.selection;
  try {
    const invite = await classroomRequest(service, "/classrooms");
    if (selected.classId !== current?.classId || selected.studentId !== selectedId) {
      throw new Error("The Rewards selection changed. Start the lesson again for the correct student.");
    }
    activateLesson({ ...invite, ...selected, endpoint: service, prepared });
  } catch (error) {
    lessonStatus.textContent = error.message === "Failed to fetch"
      ? "Cannot reach the classroom service. LiveKit Meet is available below." : error.message;
  } finally {
    starting = false;
    updateClassroom();
  }
};

async function copyLessonInvite(lesson, anchor) {
  const invite = new URL("./student.html", location.href);
  invite.hash = new URLSearchParams({ service: lesson.endpoint, invite: lesson.student }).toString();
  try {
    await navigator.clipboard.writeText(invite.href);
    lessonStatus.textContent = "Student invite copied.";
  } catch {
    anchor.parentElement.querySelector("input[aria-label='Student invite link']")?.remove();
    const input = document.createElement("input");
    input.readOnly = true;
    input.value = invite.href;
    input.setAttribute("aria-label", "Student invite link");
    anchor.after(input);
    input.select();
    input.addEventListener("blur", () => input.remove(), { once: true });
    lessonStatus.textContent = "Student invite selected. Copy it with your keyboard.";
  }
}
copyClassroom.onclick = () => copyLessonInvite(activeLesson, copyClassroom);

function renderScheduled() {
  scheduledList.replaceChildren();
  for (const lesson of scheduled) {
    const row = document.createElement("div");
    const details = document.createElement("p");
    details.textContent = `${lesson.prepared ? lesson.prepared.title + " · " : ""}${lesson.name} · ${new Date(lesson.startsAt).toLocaleString()}`;
    const copy = document.createElement("button");
    copy.textContent = "Copy lesson invite";
    copy.onclick = () => copyLessonInvite(lesson, copy);
    const start = document.createElement("button");
    start.textContent = "Start scheduled lesson";
    start.onclick = () => {
      try {
        if (activeLesson || starting) throw new Error("Leave the current classroom before opening another.");
        if (lesson.startsAt > Date.now()) throw new Error("This classroom opens at its scheduled time.");
        if (lesson.expiresAt <= Date.now()) throw new Error("This lesson invite has expired.");
        if (!current?.classes.some(group => group.id === lesson.classId)) throw new Error("The Rewards class is unavailable.");
        if (current.classId !== lesson.classId) invoke("selectClass", lesson.classId);
        if (!current.students.some(student => student.id === lesson.studentId)) throw new Error("The Rewards student is unavailable.");
        selectedId = lesson.studentId;
        activateLesson(lesson);
        updateActions();
      } catch (error) { lessonStatus.textContent = error.message; }
    };
    const actions = document.createElement("div");
    actions.className = "actions";
    actions.append(copy, start);
    row.append(details, actions);
    scheduledList.append(row);
  }
  scheduledPanel.hidden = !scheduled.length;
}

scheduleButton.onclick = () => {
  scheduleForm.reset();
  find("#schedule-error").textContent = "";
  scheduleDialog.showModal();
};
find("#cancel-schedule").onclick = () => scheduleDialog.close();
scheduleForm.onsubmit = async event => {
  event.preventDefault();
  const selected = selection();
  const startsAt = new Date(scheduleForm.elements.starts.value).valueOf();
  const errorText = find("#schedule-error");
  if (!selected || starting) return;
  if (!Number.isFinite(startsAt) || startsAt <= Date.now()) {
    errorText.textContent = "Choose a future lesson time.";
    return;
  }
  const name = current.students.find(student => student.id === selected.studentId)?.name;
  if (!name) {
    errorText.textContent = "Select a student from the current Rewards class.";
    return;
  }
  const service = endpoint;
  const prepared = classroom.arcade.selection;
  starting = true;
  const submitter = event.submitter ?? scheduleForm.querySelector("[type=submit]");
  submitter.disabled = true;
  updateClassroom();
  try {
    const invite = await classroomRequest(service, "/classrooms", { startsAt });
    scheduled = scheduled.filter(item => item.expiresAt > Date.now());
    scheduled.push({ ...invite, ...selected, name, endpoint: service, prepared });
    scheduled.sort((a, b) => a.startsAt - b.startsAt);
    renderScheduled();
    scheduledPanel.open = true;
    scheduleDialog.close();
    try {
      localStorage.setItem(scheduleStorage, JSON.stringify(scheduled));
      lessonStatus.textContent = "Lesson scheduled. Copy its student invite below.";
    } catch {
      lessonStatus.textContent = "The lesson link is ready. This browser could not save it for later.";
    }
  } catch (error) { errorText.textContent = error.message; }
  finally {
    starting = false;
    submitter.disabled = false;
    updateClassroom();
  }
};
renderScheduled();

endLesson.onclick = async () => {
  if (!classroom.recording.canClose()) {
    lessonStatus.textContent = "Stop and publish or discard the recording before leaving.";
    return;
  }
  const currentLesson = activeLesson;
  endLesson.disabled = true;
  let proceed = false;
  try { proceed = await services.sendAfterClass(); }
  catch (error) { lessonStatus.textContent = error.message; }
  finally { endLesson.disabled = false; }
  if (!proceed || currentLesson !== activeLesson) return;
  services.reset();
  notes.finish();
  activeLesson = null;
  storeSession("tc-teacher-session", null);
  classroom.disconnect().catch(() => {});
  classroom.prepare();
  updateClassroom();
  lessonStatus.textContent = "You left the classroom.";
};

classroom.onRoom = updateClassroom;
classroom.onPreparedSelection = updateClassroom;
const inviteProfile = find("#invite-profile-review");
const inviteProfileText = inviteProfile.querySelector("span");
const reviewAvatar = inviteProfile.querySelector("button");
reviewAvatar.onclick = () => avatarButton.click();
classroom.onInviteProfile = profile => {
  const avatar = profile && avatarChoices[profile.avatar];
  inviteProfile.hidden = !profile?.name && !avatar;
  inviteProfileText.textContent = [
    profile?.name && `Classroom name: ${profile.name}`,
    avatar && `Requested avatar: ${avatar.name}`,
  ].filter(Boolean).join(" · ");
  reviewAvatar.hidden = !avatar;
};
classroom.arcade.setAward(amount => {
  if (!activeLesson || !bridge) return false;
  return window.TeacherChrisRoom.awardPoints({
    classId: activeLesson.classId, studentId: activeLesson.studentId, amount,
  }).student;
});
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
    const student = students.find(item => item.id === args.studentId);
    status.textContent = student ? `+${args.amount} for ${student.name}.` : `+${args.amount} awarded.`;
    window.dispatchEvent(new CustomEvent("tc:award", { detail: { amount: args.amount, studentId: args.studentId } }));
    return { classId, student, goal };
  },
  giveWarning(args) {
    const { classId, students } = invoke("warning", args);
    const student = students.find(item => item.id === args.studentId);
    status.textContent = student ? `Warning given to ${student.name}.` : "Warning given.";
    window.dispatchEvent(new CustomEvent("tc:award", { detail: { warning: true, studentId: args.studentId } }));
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
    if (child.location.origin !== location.origin || ![rewardsPath, rewardsPath + "index.html"].includes(child.location.pathname)) {
      throw new Error("Classroom Rewards must load from this site.");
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

// One-time move of the 1-on-1 students this room created in the main Rewards
// app into the classroom fork. Only "teacherchris-solo-" classes are copied;
// the main app's other classes and students are never read into the fork.
const soloClass = /^teacherchris-solo-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const importDone = "tc.rewards.imported.v1";
function readJSON(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function importableStudents() {
  let done = [];
  try { done = readJSON(importDone, []); } catch { return []; }
  const here = new Set(readJSON("tcrewards.roster.custom.v1", []).map(student => student.classId));
  return readJSON("rewards.roster.custom.v1", []).filter(student => typeof student?.classId === "string" &&
    soloClass.test(student.classId) && !here.has(student.classId) && !done.includes(student.classId));
}
function offerImport() {
  const panel = find("#rewards-import");
  const waiting = importableStudents();
  panel.hidden = !waiting.length;
  if (!waiting.length) return;
  panel.querySelector("span").textContent = `Your earlier 1-on-1 ${waiting.length === 1 ? "student" : "students"} (` +
    waiting.map(student => student.name).join(", ") + ") can join this classroom’s own Rewards with their points.";
  panel.querySelector("button").onclick = () => {
    try {
      const roster = readJSON("tcrewards.roster.custom.v1", []);
      const claims = readJSON("tcrewards.avatarClaims.v1", {});
      const mainClaims = readJSON("rewards.avatarClaims.v1", {});
      for (const student of waiting) {
        for (const key of Object.keys(localStorage)) {
          if (key.startsWith(`rewards.${student.classId}.`)) localStorage.setItem("tc" + key, localStorage.getItem(key));
        }
        roster.push(student);
        if (mainClaims[student.id]) claims[student.id] = mainClaims[student.id];
      }
      localStorage.setItem("tcrewards.roster.custom.v1", JSON.stringify(roster));
      localStorage.setItem("tcrewards.avatarClaims.v1", JSON.stringify(claims));
      localStorage.setItem("tcrewards.activeClass.v1", waiting[0].classId);
      localStorage.setItem(importDone, JSON.stringify([...readJSON(importDone, []), ...waiting.map(student => student.classId)]));
      panel.hidden = true;
      status.textContent = "Students moved into the classroom Rewards. Your main Rewards app is unchanged.";
      frame.src = rewardsPath;
    } catch { status.textContent = "This browser could not copy the students. Try again after freeing site storage."; }
  };
}
offerImport();

frame.addEventListener("load", attach);
frame.src = rewardsPath;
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
