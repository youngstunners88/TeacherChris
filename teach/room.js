const find = selector => document.querySelector(selector);
const frame = find("#rewards");
const classPicker = find("#class-picker");
const students = find("#students");
const progress = find("#goal-progress");
const acknowledge = find("#acknowledge");
const status = find("#status");
const actionButtons = [...find("#actions").querySelectorAll("button")];

let bridge;
let current;
let selectedId;
let lastSnapshot = "";
let lastRoster = "";

function updateActions() {
  const enabled = current?.students.some(student => student.id === selectedId);
  for (const button of actionButtons) button.disabled = !enabled;
  for (const button of students.children) {
    button.setAttribute("aria-pressed", String(button.dataset.studentId === selectedId));
  }
}

function show(snapshot) {
  const signature = JSON.stringify(snapshot);
  if (signature === lastSnapshot) return;
  lastSnapshot = signature;
  if (current?.classId !== snapshot.classId) selectedId = undefined;
  if (!snapshot.students.some(student => student.id === selectedId)) selectedId = undefined;

  const classSignature = JSON.stringify(snapshot.classes);
  if (classPicker.dataset.classes !== classSignature) {
    classPicker.replaceChildren(...snapshot.classes.map(({ label, id }) => new Option(label, id)));
    classPicker.dataset.classes = classSignature;
  }
  classPicker.disabled = false;
  classPicker.value = snapshot.classId;

  const roster = JSON.stringify(snapshot.students);
  if (lastRoster !== roster) {
    const buttons = new Map([...students.children].map(button => [button.dataset.studentId, button]));
    const next = snapshot.students.map(student => {
      const button = buttons.get(student.id) ?? document.createElement("button");
      const label = student.warned ? `${student.name} · ${student.today} · warned` : `${student.name} · ${student.today}`;
      button.type = "button";
      button.dataset.studentId = student.id;
      if (button.textContent !== label) button.textContent = label;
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
  const snapshot = bridge[method](args);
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
    script.src = new URL("./rewards-bridge.js", location.href);
    script.onload = ready;
    script.onerror = () => { status.textContent = "The Rewards adapter could not load."; };
    child.document.head.append(script);
  });
}

frame.addEventListener("load", attach);
if (frame.contentDocument?.readyState === "complete" && frame.contentWindow.location.pathname === "/Rewards/") attach();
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
