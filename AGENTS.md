# TeacherChris repository guidance

## Verify the current baseline

Start from the current checkout and compare it with GitHub `main`. Read the current [README](README.md) and relevant source before proposing architecture changes. When making claims about production, verify the [live teaching room](https://youngstunners88.github.io/TeacherChris/teach/) and the relevant deployment. Treat ZIP manifests, archived handoffs, and AI summaries as historical context. A file or route name alone gives no evidence that a workflow is implemented.

TeacherChris already provides a live classroom with LiveKit, student invitations, a shared whiteboard, screen sharing, a Rewards toolbar, and a lesson closeout that carries work into the next lesson. GitHub Pages serves `teach/`. The HTTPS token service lives in `classroom/` and runs on Vercel. The optional local MCP tools live in `mcp/`.

## Preserve the classroom and its data

- Make all implementation changes in TeacherChris. Since 2026-12-13 the room uses its own isolated Rewards fork in `rewards/` (from Rewards `e2c1efd`, MIT): `tcrewards.` storage keys, no default classes or students, sync and the AI summary endpoint off. The owner chose this so the main Rewards app's other students never appear in the teaching room. Keep the upstream Rewards repository and its live scores untouched; refresh the fork as described in `rewards/README.md`.
- Keep the fork authoritative for the room's rosters, avatars, points, dance-break settings, and saved closeouts. Reuse its Lesson Log through `teach/lesson-notes.js` and `teach/rewards-bridge.js`. The only read of the main app's data is the teacher-confirmed one-time copy of `teacherchris-solo-` classes in `teach/room.js`.
- Keep private teacher data out of student pages, invitations, board traffic, public artifacts, and logs. Use synthetic students and isolated browser profiles with Rewards sync disabled for regression tests.

## Teachers’ Chair integration

Use [Teachers’ Chair](https://github.com/youngstunners88/teachers-chair/tree/e029d01999ea90cf9fa0297ad769b45d874d57a1) as a read-only reference. The agreed first increment is a teacher-only **Lesson ideas** feature inspired by its quick capture and searchable notes. Consult `apps/web/lib/notes/store.ts` and `apps/web/components/notes/QuickCapture.tsx`. Store reusable ideas locally in a TeacherChris namespace and make them available from the existing lesson draft. Preview the fields that will change and require explicit confirmation before replacing populated fields.

Teachers’ Chair uses IndexedDB for the notes and schedule stores reviewed here. Its notes API is an in-memory mock, its live page generates placeholder links, and its checked-in Supabase migration covers agent memory. The current scope is the browser-local Lesson ideas feature. AI agents remain paused. Calendar work, voice capture, a framework migration, and a new backend are deferred pending a separate request.

Verify that ideas survive refresh, can be reused in a later lesson, and remain private to the teacher. Run the classroom and Rewards/MCP regressions described in the README when changing the lesson workflow. Report local and deployed verification separately.
