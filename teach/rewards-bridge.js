/* Runs in the same-origin Rewards frame, where the classic script's
   top-level bindings are available. Rewards owns every state mutation. */
(() => {
  "use strict";

  if (window.TeacherChrisRewards) return;
  if (typeof state === "undefined" || typeof CLASSES === "undefined" ||
      [studentsForActiveClass, totalScoreFor, loadGoal, goalProgress, appendGoalRound,
        rewardPoints, giveSad, switchClass, activeClassId, loadClassData].some(fn => typeof fn !== "function")) {
    throw new Error("This Rewards release is incompatible with the classroom adapter.");
  }

  function snapshot() {
    const day = todayKey();
    const classGoal = loadGoal();
    return {
      classId: activeClassId(),
      classes: CLASSES.map(({ id, label }) => ({ id, label })),
      students: studentsForActiveClass().map(({ id, name }) => ({
        id, name,
        today: state.dayScores[day]?.[id] || 0,
        total: totalScoreFor(id),
        warned: state.currentDateKey === day && Boolean(state.sad[id]),
      })),
      goal: {
        day,
        round: classGoal.roundIndex + 1,
        target: classGoal.target,
        reward: classGoal.reward,
        ...goalProgress(classGoal),
      },
    };
  }

  function withStudent({ classId, studentId }, action) {
    if (classId !== activeClassId()) throw new Error("The active Rewards class changed.");
    loadClassData();
    if (!studentsForActiveClass().some(student => student.id === studentId)) {
      throw new Error("That student is unavailable in the active class.");
    }
    state.selectedId = studentId;
    action();
    return snapshot();
  }

  window.addEventListener("storage", event => {
    if (event.storageArea !== localStorage || !event.key?.startsWith("rewards.")) return;
    loadClassData();
    render();
  });

  window.TeacherChrisRewards = Object.freeze({
    snapshot,
    selectClass(classId) {
      if (!CLASSES.some(item => item.id === classId)) throw new Error("Unknown Rewards class.");
      switchClass(classId);
      return snapshot();
    },
    award(args) {
      if (![1, 2, 3, 5].includes(args.amount)) throw new Error("Choose 1, 2, 3, or 5 points.");
      return withStudent(args, () => rewardPoints(args.amount));
    },
    warning(args) {
      return withStudent(args, () => giveSad());
    },
    acknowledge({ classId, day, round }) {
      if (classId !== activeClassId() || day !== todayKey()) throw new Error("The active class or day changed.");
      loadClassData();
      const goal = loadGoal();
      if (round !== goal.roundIndex + 1 || !goalProgress(goal).done) {
        throw new Error("That dance break is no longer ready.");
      }
      appendGoalRound(goal);
      document.querySelector(".goal-celebrate")?.remove();
      render();
      return snapshot();
    },
  });
})();
