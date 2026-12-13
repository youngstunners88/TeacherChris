# Classroom Rewards (TeacherChris fork)

An isolated copy of [Rewards](https://github.com/youngstunners88/Rewards)
(commit `e2c1efd`, MIT) that runs only inside the TeacherChris teaching room.
It keeps the Rewards toolbar, goals, avatars, pets, orbs and Lesson Log, but:

- stores everything under `tcrewards.` keys, so the main Rewards app (and its
  other students) never appear here, and this data never appears there;
- ships no default classes or students (see `config.js`, `students.js`);
- has cloud sync and the AI lesson-summary helper switched off;
- includes only the shared avatar gallery, pets, orbs, reactions and sounds.

To refresh from upstream, copy the new `src/*.js`, `index.html` and CSS over
these files, then re-apply: `sed -i -E 's/(["\x60])rewards\./\1tcrewards./g'`
on the `.js` and `.html` files, and keep this folder's `config.js` and
`students.js`.
