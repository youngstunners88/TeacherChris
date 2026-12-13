/* config.js — TeacherChris classroom Rewards (isolated fork of
 * github.com/youngstunners88/Rewards @ e2c1efd).
 *
 * This copy belongs to the teaching platform only:
 *   - its data lives under "tcrewards." keys, separate from the main
 *     Rewards app on the same site;
 *   - it starts with no students; each learner is a 1-on-1 class created
 *     in the teaching room;
 *   - cloud sync and the AI lesson-summary helper are off, so nothing is
 *     sent to the main Rewards services.
 */
window.REWARDS_CONFIG = {
  sync: { enabled: false, endpoint: null, groupId: null },
  lessonSummaryEndpoint: null,
  classes: [
    { id: "teacherchris-start", label: "Start here · add a student", tier: "mid", startTime: "09:00" },
  ],
  weeklySchedule: {},
  goal: { firstTarget: 50, nextTarget: 65, reward: "💃 Dance break" },
  noise: { penaltyPoints: 15 },
  orbPoints: 700,
  petPoints: 600,
};
