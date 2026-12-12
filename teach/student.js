import { mountClassroom } from "./classroom.js?v=5";

const classroom = mountClassroom(document.querySelector("#classroom"), "student");
const params = new URLSearchParams(location.hash.slice(1));
let invite;

try {
  if (params.has("invite")) {
    invite = { endpoint: params.get("service"), capability: params.get("invite") };
    sessionStorage.setItem("tc-student-session", JSON.stringify(invite));
    history.replaceState(null, "", location.pathname);
  } else {
    invite = JSON.parse(sessionStorage.getItem("tc-student-session"));
  }
} catch {
  // A room can still be joined from the original link when browser storage is unavailable.
}

const progress = document.querySelector("#student-progress");
const label = document.querySelector("#student-goal");
function displayGoal(goal) {
  progress.hidden = !goal;
  if (!goal) {
    label.textContent = "Waiting for the teacher’s Rewards meter…";
    return;
  }
  progress.max = goal.target;
  progress.value = goal.earned;
  label.textContent = goal.done
    ? `${goal.earned} / ${goal.target} · Dance break ready`
    : `${goal.earned} / ${goal.target} points · Round ${goal.round}`;
}

classroom.onGoal = displayGoal;
if (invite) classroom.join(invite);
else classroom.message("Open your teacher’s invitation to join.");
