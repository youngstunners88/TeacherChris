/* Runs in the same-origin Rewards frame, where the classic script's
   top-level bindings are available. Rewards owns every state mutation. */
(() => {
  "use strict";

  if (window.TeacherChrisRewards) return;
  if (typeof state === "undefined" || typeof CLASSES === "undefined" ||
      [studentsForActiveClass, totalScoreFor, loadGoal, goalProgress, appendGoalRound,
        rewardPoints, giveSad, switchClass, activeClassId, loadClassData,
        allStudentsRaw, addStudent, avatarSlugForStudent, avatarFileFor, openAvatarPicker].some(fn => typeof fn !== "function")) {
    throw new Error("This Rewards release is incompatible with the classroom adapter.");
  }

  const soloPrefix = "teacherchris-solo-";
  const soloId = /^teacherchris-solo-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
  const studentName = /^[\p{L}\p{M}][\p{L}\p{M} .’'-]{0,29}$/u;

  // Rewards syncs the custom roster already. Its classId is enough to
  // reconstruct each room-created class without a second roster or a sync key.
  function registerSoloClasses() {
    for (const { classId, name, tier } of allStudentsRaw()) {
      if (!soloId.test(classId) || !studentName.test(name)) continue;
      if (CLASSES.some(item => item.id === classId)) continue;
      CLASSES.push({ id: classId, label: `${name} 1-on-1`, tier });
    }
  }

  function profileImage(id) {
    const file = avatarFileFor(avatarSlugForStudent(id));
    return file ? new URL(file, location.href).href : null;
  }

  registerSoloClasses();
  const lastClass = localStorage.getItem(LS_ACTIVE);
  if (soloId.test(lastClass) && CLASSES.some(item => item.id === lastClass)) switchClass(lastClass);
  else render();

  function snapshot() {
    const day = todayKey();
    const classGoal = loadGoal();
    return {
      classId: activeClassId(),
      classes: CLASSES.map(({ id, label }) => ({ id, label })),
      students: studentsForActiveClass().map(({ id, name }) => ({
        id, name, avatarUrl: profileImage(id),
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
    if (event.storageArea !== localStorage || !event.key?.startsWith("tcrewards.")) return;
    registerSoloClasses();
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
    createSoloClass(name) {
      const clean = name.trim().replace(/\s+/g, " ");
      if (!studentName.test(clean)) throw new Error("Enter a student name using letters and up to 30 characters.");
      const sameName = ({ name }) => name.normalize("NFC").toLowerCase() === clean.normalize("NFC").toLowerCase();
      const previous = allStudentsRaw().find(student => sameName(student) && soloId.test(student.classId));
      if (previous) {
        registerSoloClasses();
        switchClass(previous.classId);
      } else {
        if (allStudentsRaw().some(sameName)) throw new Error("This student already has a Rewards profile. Use their existing class to keep their history.");
        const classId = soloPrefix + crypto.randomUUID();
        addStudent(clean, classId);
        registerSoloClasses();
        switchClass(classId);
      }
      return snapshot();
    },
    chooseAvatar({ classId, studentId }) {
      if (classId !== activeClassId() || !studentsForActiveClass().some(student => student.id === studentId)) {
        throw new Error("Select a student in the active Rewards class.");
      }
      openAvatarPicker(studentId);
      return snapshot();
    },
    goalSettings() {
      if (typeof openGoalSettings !== "function") throw new Error("Goal settings are unavailable.");
      openGoalSettings();
      return snapshot();
    },
    lessonHistory({ classId, studentId }) {
      if (classId !== activeClassId()) throw new Error("The active Rewards class changed.");
      return loadLessonLogs(classId).filter(log => log.teacherChris?.studentId === studentId)
        .sort((a, b) => b.createdAt - a.createdAt);
    },
    saveCloseout({ classId, studentId, values, summary, repeat, previousId, createdAt, startedAt, previousSave }) {
      if (classId !== activeClassId() || !studentsForActiveClass().some(student => student.id === studentId)) {
        throw new Error("The active student changed.");
      }
      const date = new Date(createdAt);
      const time = value => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" }).format(value);
      const logs = loadLessonLogs(classId).filter(log =>
        log.createdAt !== previousSave || log.teacherChris?.studentId !== studentId);
      logs.unshift({
        date: isoDateOf(date), startTime: time(startedAt), endTime: time(Date.now()), summary, createdAt,
        teacherChris: { ...values, studentId, repeat, previousId },
      });
      saveLessonLogs(classId, logs);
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
