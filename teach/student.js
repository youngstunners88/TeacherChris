import { isInvite, knownService, mountClassroom, serviceURL } from "./classroom.js?v=22";

const classroom = mountClassroom(document.querySelector("#classroom"), "student");
// The play pen keeps the student busy until the teacher joins, and after they leave.
import("./play/playpen.js?v=22").then(({ mountPlaypen }) => {
  const playpen = mountPlaypen(document.querySelector("#playpen"));
  playpen.teacherHere(classroom.peerPresent);
  classroom.onPresence = here => playpen.teacherHere(here);
}).catch(() => document.querySelector("#playpen")?.remove());
const confirmation = document.querySelector("#invite-confirmation");
const confirmationText = confirmation.querySelector("p");
const confirm = confirmation.querySelector("button");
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

function openInvite() {
  const fromLink = Boolean(location.hash);
  confirmation.hidden = true;
  confirm.onclick = null;
  let invite;

  try {
    if (fromLink) {
      const params = new URLSearchParams(location.hash.slice(1));
      history.replaceState(null, "", location.pathname);
      classroom.disconnect().catch(() => {});
      displayGoal(null);
      try { sessionStorage.removeItem("tc-student-session"); } catch { /* Storage is optional. */ }
      if (params.getAll("invite").length !== 1 || params.getAll("service").length !== 1) throw Error();
      invite = { endpoint: serviceURL(params.get("service")), capability: params.get("invite") };
    } else {
      const saved = JSON.parse(sessionStorage.getItem("tc-student-session"));
      if (saved) invite = { endpoint: serviceURL(saved.endpoint), capability: saved.capability };
    }
    if (invite && !isInvite(invite.capability)) throw Error();
  } catch {
    invite = undefined;
  }

  function join() {
    confirmation.hidden = true;
    try { sessionStorage.setItem("tc-student-session", JSON.stringify(invite)); }
    catch { /* The classroom can still join without a refresh copy. */ }
    classroom.join(invite);
  }

  if (invite && fromLink && !knownService(invite.endpoint)) {
    confirmationText.textContent = `This invitation uses ${new URL(invite.endpoint).origin}. Join only if your teacher provided this address.`;
    confirmation.hidden = false;
    classroom.message("Review the classroom address before joining.");
    confirm.onclick = join;
  } else if (invite) join();
  else classroom.message(fromLink ? "This classroom invitation is invalid." : "Open your teacher’s invitation to join.");
}

classroom.onGoal = displayGoal;
window.addEventListener("hashchange", () => { if (location.hash) openInvite(); });
openInvite();
// Decorative command-center layer; the classroom works without it.
import("./fx.js?v=22").then(fx => fx.mountFx("student")).catch(() => {});
