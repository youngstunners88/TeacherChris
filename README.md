# TeacherChris

The [teaching room](https://youngstunners88.github.io/TeacherChris/teach/) pairs LiveKit with the existing Rewards toolbar. Use the browser profile you already use for Rewards on GitHub Pages.

For repository boundaries and the next Teachers’ Chair integration, see [AGENTS.md](AGENTS.md).

## Run a shared lesson

1. Select a Rewards class and student and click **Start lesson**. Use **Copy student invite** to send that class's link to the student or parent. To make the link ahead of time, choose **Schedule lesson**, pick a start time, and copy the link from **Scheduled lessons**. Start the scheduled lesson from the same list.
2. The student opens the link in their browser. Both participants can turn on their mic or camera, share or stop sharing a screen, and work on the same board. A presenter can hand over by stopping their share and asking the other participant to start. If screen capture is unavailable, either person can add a picture to the board.
3. Pick **Pen** for handwriting, type a note, or add a teaching card to the tray. Drag a card onto the board and back, or use the selected-card button. Select and drag board items to move them. **Undo my edit** applies only to your edits that the other participant has not overwritten. **Save board** downloads an SVG of the visible board.
4. Award **+1**, **+2**, **+3**, **+5**, or **Warning** in the teacher toolbar. A one-student Rewards class automatically selects that student and supplies their read-only dance-break meter. **Goal settings** opens Rewards' own settings. For a group roster, no individual dance-break meter is published.
5. Open **Lesson goal & closeout**. Add your exercise URL or apply one from **Lesson ideas**, then use **Open current exercise**. To show the material to a student, share your screen or add an image to the whiteboard. Write the goal and observations before saving. Start the next lesson to see the previous closeout and record the follow-up.

**LiveKit Meet fallback** continues to offer the previous video-only invite. Use **Open call in a separate tab** if the browser blocks the embedded camera or microphone. The teacher can still use Rewards and the lesson notes with the fallback.

## Recovery and storage

- LiveKit attempts to reconnect a dropped call. **Rejoin call** requests a fresh token when a connection ends. A refresh in the same tab rejoins using that tab's session. Camera, microphone, and screen sharing controls stay available after rejoining. A fresh connection starts with media off.
- Opening the invite in another browser or on another device moves the student seat to that browser. Its board catches up from the teacher, or either participant's retained browser copy. Open the original invite after closing the student tab. The link admits one active student seat and can be reused for up to eight hours.
- Board edits merge by item. Concurrent changes to the same item have a deterministic winner. Each browser keeps a local recovery copy, and expired local copies are removed on the next board open. If both browser copies are lost, an exported SVG preserves a view of the work. Board snapshots, camera, and microphones use the configured LiveKit deployment.
- Rewards remains the source of truth for students, avatars, points, dance rounds, and saved closeouts. The app reads Rewards from the same GitHub Pages origin and writes saved closeouts through Rewards' existing Lesson Log. An unsaved draft stays in the teacher's browser. On another teacher device, the roster, scores, and saved Lesson Log depend on Rewards sync or backup and restore. Use one teacher session per class to avoid colliding Rewards updates.
- Keep the teacher's Rewards profile separate from the student's browser profile. Student links use a URL fragment and the student page loads no Rewards frame. Only the one-on-one class meter is sent to the student. The service takes no student names, lesson notes, or board content.

## Host the classroom service

GitHub Pages serves the classroom UI. The token service needs a separate Node.js 20+ HTTPS host and a LiveKit Cloud project or self-hosted LiveKit deployment. Configure the host's environment with:

| Variable | Value |
| --- | --- |
| `LIVEKIT_URL` | The project's HTTPS-protected WebSocket URL, beginning with `wss://` |
| `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | Server-side credentials for that project |
| `CLASSROOM_ORIGIN` | Browser origin. Defaults to `https://youngstunners88.github.io`. |
| `PORT`, `BIND_HOST` | Defaults to `8787`, `127.0.0.1`. Set the bind address for the hosting provider if needed. |

For Vercel, connect this repository with `classroom` as the project root and set the production environment variables above. Vercel runs `classroom/server.mjs` as the service entry point. Store the API secret and teacher access key as production secrets. For a standalone Node host, run `node classroom/server.mjs` behind HTTPS. Forward the Authorization header through the proxy and omit it from request logs.

The teaching room uses the published service by default. For a self-hosted
service, open **Classroom service settings** under the video fallback and
enter its URL. Starting or scheduling a lesson creates a new classroom with
its own signed invite. The invite admits one student seat for eight hours
from the start time. Scheduled invites open at the scheduled time. Keep the
link within that lesson. Scheduled lessons are kept in the teacher's browser.

## Interaction references

[REA](https://github.com/morluto/rea) describes an evidence-first workflow. The app uses its observe, identify, and reproduce-behavior steps with public documentation. [ClassIn's student page](https://www.classin.com/students/) shows a two-way board and file sharing, and its [student and teacher manuals](https://www.classin.com/classin-student-manual-a-step-by-step-guide-to-getting-started/) document turn-taking and student authorization. TeacherChris gives both one-on-one participants board tools and a presenter control. The movable tray cards are a TeacherChris interaction derived from the public examples of shared teaching materials.

## One-on-one classes

Use **New 1-on-1 class** for a student who needs a separate Rewards roster and
dance-break goal. The class starts with one student and the existing Rewards goal
defaults. For a student who already has a Rewards profile, use the existing class
to retain their history.

Choose or change the student's profile image with **Choose avatar** or **Change avatar**.
These open Rewards' own gallery and honor existing avatar claims. The same avatar
appears in the teacher toolbar and full Rewards panel.

A class created in TeacherChris appears in the room selector and its **Open full
Rewards** panel. Open TeacherChris to see these classes. The standalone Rewards
page uses its deployed class list. The student record, avatar, scores, and goals
use the existing browser storage and Rewards sync. Student names entered in the
room are stored as Rewards data, outside the TeacherChris source.

## Optional local MCP

Install with `npm ci --prefix mcp` using Node.js 20 or newer. Launch Chromium with a dedicated persistent profile and loopback debugging, for example:

```sh
chromium --user-data-dir="$HOME/.local/share/teacherchris-chromium" \
  --remote-debugging-address=127.0.0.1 --remote-debugging-port=9222 \
  https://youngstunners88.github.io/TeacherChris/teach/
```

Use this profile for the lesson and keep exactly one teaching room open. Configure your MCP client to run `node /absolute/path/to/TeacherChris/mcp/server.mjs` over stdio. Set `TEACHER_CHRIS_CDP_PORT` in the client environment if Chromium uses a different port. The MCP process can access this browser profile through Chromium's local debugging endpoint.

| Tool | Arguments |
|---|---|
| `rewards_list_students` | None. Returns active class ID and student IDs. |
| `rewards_get_leaderboard` | Optional `scope`, either `today` (default) or `all`. |
| `rewards_get_class_goal` | None. Returns today's round, target, progress, and completion flag. |
| `rewards_award_points` | `classId`, `studentId`, and `amount` of 1, 2, 3, or 5. |
| `rewards_give_warning` | `classId` and `studentId`. |

## Lesson ideas

Open **Lesson ideas** beside **Lesson goal & closeout** to save, find, or edit a
reusable teaching prompt and optional exercise link. Ideas and unsaved lesson
drafts stay in the current browser profile for this site.

Select a student and choose **Preview in lesson draft** to see the proposed
changes to the warm-up prompt and exercise link. To replace an existing value,
check its replacement box before applying. The library entry remains available
for future lessons. Student observations and any applied fields you choose to
save go through the existing Rewards Lesson Log and its configured sync.

## Prepare the whiteboard and lesson materials

The teacher's whiteboard is available before **Start lesson**. Prepare cards,
notes, and worksheets there. After starting the lesson, choose **Copy prepared
board** to share the prepared items. The preparation board remains in your
browser for future lessons. Use **Previous whiteboard** and **Next whiteboard**
above the canvas to move between separate boards. **Next whiteboard** after the
last board creates a new blank one. **Save class whiteboards** keeps a copy of
the current class's boards in your preparation area.

Open **Lesson materials** and upload PDFs or worksheet images (PNG, JPEG, WebP,
or GIF) up to 25 MB per file. Select a file and, for a PDF, enter its page
number. **Show page on whiteboard** displays that page. Use **Previous PDF page**
and **Next PDF page** on the board to lead the class through the PDF. Pen strokes
from either participant stay on the page where they were drawn. Reload a
previously displayed PDF from **Lesson materials** to enable its page controls.
Use **Worksheet size** to resize the shared page and its annotations, or
**Zoom in**, **Pan**, and **Reset view** to change your own view. Each board has
space to scroll or pan down and sideways, and zoom goes up to 800%. Use **Select**
and **Delete selected** to remove the displayed page. Export Word worksheets
as PDFs before uploading.

In the teacher view, drag a camera tile by its name and resize it from the
bottom-right corner. Choose **Dock** to return it to the call area. The move
and resize controls also respond to the arrow keys. These adjustments affect
the teacher's view.

Original files stay in the teacher's browser. During a shared lesson, only
the rendered worksheet page travels through the existing board connection.
Like other shared board content, displayed pages can be included in a board
export or locally retained for room recovery. PDF rendering uses the bundled
[PDF.js](https://mozilla.github.io/pdf.js/examples/) release 6.5.438.

## Verify

Run `REWARDS_SRC=/absolute/path/to/Rewards/src npm test --prefix mcp` with Chromium installed. Set `CHROME_BIN` to select a different browser executable. The test uses an isolated browser profile, disables Rewards cloud sync, and uses a stand-in for the call frame. Run `DEPLOYED=1 npm test --prefix mcp` to exercise the published TeacherChris and Rewards files with the same isolation.

Run the two-browser classroom test with `LIVEKIT_BIN` set to the LiveKit server
binary, `LIVEKIT_CLIENT` set to the pinned 2.26.3 UMD browser client, and
`REWARDS_SRC` set to the existing Rewards source directory.

```sh
LIVEKIT_BIN=/path/to/livekit-server \
LIVEKIT_CLIENT=/path/to/livekit-client.umd.min.js \
REWARDS_SRC=/path/to/Rewards/src npm run test:classroom --prefix mcp
```

This starts isolated Chromium profiles and a loopback LiveKit server using its
development credentials. It disables Rewards sync and uses synthetic test data.

To test the published classroom against its production service, run:

```sh
DEPLOYED=1 npm run test:classroom --prefix mcp
```

The deployed test uses isolated browser profiles, relabels the bundled Rewards
roster in memory, creates a synthetic one-on-one class, and disables Rewards sync.
It interrupts its own test connection to rehearse recovery.

The portfolio uses a checked-in static stylesheet. After changing portfolio
utility classes, regenerate it from the repository root.

```sh
printf '@tailwind base;\n@tailwind components;\n@tailwind utilities;\n' |
  npx --yes tailwindcss@3.4.17 --config portfolio.tailwind.cjs --input - --output portfolio.css --minify
```

## Run the lesson arcade

Open **Edit lesson template** above the whiteboard to set up Warm-up, Teach and
model, Student practice, and Challenge. Each slot can use an activity or the
regular board and materials. The reusable template stays in this browser. A new
class starts in Greenroom with a copy of that template. Use **Preview activity**
to check a prompt, accepted answers, and keyboard or tap ordering before class.

Use **Lesson stage** or **Advance** to lead the class. Start with answers closed,
choose **Open answers** when ready, and use **Reveal answer** to publish the first
accepted answer. Accepted spelling variants are entered on separate lines.
Grading normalizes case and whitespace, with an option to ignore punctuation.
The teacher tab grades and writes a successful activity award through Rewards
once per stage per lesson. Keep that tab open during class. The teacher can
check a correct answer in Rewards if an interruption occurs during the award.

**Sound settings** offers two original chiptune packs, volume, mute, an optional
retry sound, and previews. The student’s answer gesture enables sound. The
milestone display follows the student’s Rewards total and celebrates each
crossing of a multiple of ten during the lesson. Students can use the scheduled
invite’s countdown and quick math without affecting Rewards. Set
`GREENROOM_ENGT_URL` on Vercel to an approved, playable HTTPS build of EngT to
offer it in the same greenroom. The itch.io project is currently a draft.

## Teach a prepared lesson

In the teacher’s whiteboard, open **Prepared lesson templates** and import the
private lesson JSON. Preview the six boards or open **Run sheet and answer keys**.
Choose **Use for next lesson**, select the student in Rewards, and start or
schedule the named lesson. In class, choose **Begin prepared lesson**. Use
**Jump to whiteboard** to skip or return. Annotations, submitted answers, and
item positions stay with that classroom. Quiz feedback uses the arcade sound
settings. Prepared quizzes leave Rewards awards to the teacher toolbar.

For source PDFs, use **Add private PDF references** under **Lesson materials**.
These files open in a separate teacher tab and have sharing disabled in the
materials picker. To teach a Go Movers exercise, open the reader using the
teacher’s link, then share the reader tab from the call. The teacher controls
listening and answer reveals.

Scheduled students can enter a classroom name, choose an avatar, and play
Quick math while waiting. The teacher sees the name and requested avatar when
the student joins. Use the Rewards picker to confirm the avatar on the selected
roster profile. The classroom name and avatar preference are stored by invite in the
student’s browser.

## Configure the optional lesson services

The classroom service uses the teacher’s signed lesson capability and the
server-side `CLASSROOM_TEACHER_KEY` or existing `CLASSROOM_ACCESS_KEY`. Enter
the access key in **Lesson services** for the active lesson. The page keeps it
in memory. Leave optional services unconfigured until synthetic tests pass
against the account that will host them.

### Recording and replay

LiveKit’s [standard RoomComposite layouts](https://docs.livekit.io/transport/media/ingress-egress/egress/composite-recording/)
compose call media. A custom Egress template would need its own authenticated
read-only feed for the board and activity projection. The implemented capture
uses the visible teacher tab in desktop Chromium and mixes the active
LiveKit audio tracks. Keep the lesson content in view. Use
**Request permission** and confirm guardian permission where required. The
student sees recording status and can stop capture by withdrawing permission.
A loss or replacement of the student seat stops capture too.

Choose **Record this classroom tab** and share the TeacherChris tab. Review the
video after stopping. Publish when class ends to start the 24-hour replay
window, or discard the local preview before leaving. Copy the protected link
for authorized recipients. Building the reviewed recap after publishing adds
the link to its draft.

- Create a dedicated private R2 bucket and bind it as `RECORDINGS` using
  [the Cloudflare Worker bindings](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/).
  Use `replay/wrangler.example.toml` as the deployment configuration. Disable
  public bucket access. Keep the Worker’s upload origin aligned with Pages.
- Configure the same `REPLAY_SIGNING_KEY` as a Worker secret and a Vercel secret.
  Set `REPLAY_WORKER_URL` to the Worker’s HTTPS origin in Vercel. The Worker
  checks the lesson grant and expiry for each media retrieval and deletes
  expired objects on retrieval and through its one-minute scheduled cleanup.
- This browser capture supports one reviewed WebM per class. Capture stops
  around 85 MiB so uploads fit within the configured 90 MiB Worker limit.

### Parent recap and drafting

Save the current closeout to Rewards **Lesson Log** before choosing **Build from saved
Lesson Log**. The recap includes the saved goal, observed independent success,
next step, and completed activity types from this room. Edit the recap and
check the explicit send option. **Leave classroom** submits the reviewed recap.
If delivery is uncertain, retry the same reviewed text within an hour. To leave
without delivery, clear the send option.

- For synthetic delivery configure `RECAP_MODE=sandbox`, `RECAP_FROM`, and
  `RECAP_SANDBOX_TO` on Vercel. Configure `RECAP_OUTBOX_URL` to the Worker’s HTTPS
  origin and a separate `RECAP_SERVICE_KEY` on both services. Store
  `RESEND_API_KEY` on the Worker. Set up a verified sender with Resend.
- After the sandbox test, opt in with `RECAP_MODE=verified` and a private
  `RECAP_VERIFIED_PARENTS` JSON object keyed by Rewards student ID. Each entry
  requires an `address`, `verified: true`, and `enabled: true`. Verify each
  address before adding it. The outbox keeps a delivery fingerprint and status
  per room. It also uses [Resend’s idempotency key](https://resend.com/docs/dashboard/emails/idempotency-keys)
  for ambiguous or concurrent delivery retries.
- Add the approved provider key and model as Vercel secrets or environment
  variables. The names are `GROQ_API_KEY` and `GROQ_MODEL`, `GEMINI_API_KEY`
  and `GEMINI_MODEL`, and `SAMBANOVA_API_KEY` and `SAMBANOVA_MODEL`.
  The drafting form sends a general teaching topic and the selected draft type.
  Review draft wording before using it. Live grading and scores continue to
  use the activity’s configured answers and Rewards.
- Run `node mcp/replay-smoke.mjs` for in-memory storage, shortened expiry,
  concurrent email retries against a stub, and provider fallback tests. Set
  `ARCADE=1 DEPLOYED=1` for the arcade assertions in the published classroom
  smoke. Set `RECORDING_BROWSER_FIXTURE=1` for the optional local tab-capture
  test in desktop Chromium. Use an isolated display on Linux, for example
  `xvfb-run -a -s '-screen 0 1600x1100x24' npm run test:classroom --prefix mcp`.
  Set `RECORDING_FIXTURE_OUTPUT` to retain the synthetic WebM for inspection.

## Command-center visuals

`teach/fx.js` adds the decorative layer: a three.js starfield, a rotating
station hologram, a mission clock, and anime.js bursts when points are
awarded. It loads after the room and is optional. Without WebGL or with
`prefers-reduced-motion`, the room shows a still frame or the static CSS
backdrop and keeps every control. The bundled [three.js](https://threejs.org/)
0.160.1 and [anime.js](https://animejs.com/) 4.5.0 builds are MIT-licensed
(`teach/vendor/`). The hologram geometry (`teach/vendor/hud/command-station.json`)
was modeled with sculta-3d and converted to wireframe edges. Its source script
is kept outside this repository.

## Simple view, mission steps and the student play pen

The teaching room opens in a **simple view**: three lit steps (pick your
student → start the lesson and send the invite → teach, draw and award) and
only the controls a lesson needs. **🧰 All tools** in the header shows every
control (1-on-1 classes, goal settings, avatars, lesson ideas, the full
Rewards panel, board zoom, save and the card tray); the choice is remembered
in this browser.

Students get a **play pen** above the classroom until the teacher joins, and
again if the teacher leaves: **Number Blaster** (adding, taking away, times
tables), **Make Ten** (number bonds to 10 or 20) and **English Blox** (EngT).
When the teacher arrives, a banner and sound announce it and the games fold
away. Stars stay in the student's browser and never touch Rewards. English
Blox loads from `/EngT/` on this site (the EngT repository's GitHub Pages);
until that is published, the tile says the game is getting ready.

The play-pen rocket and sounds are Qwen-SVG-style code: an animated SVG
(`teach/play/rocket.svg`) and CodeAudio MDCT sound files (`teach/play/sfx/`)
decoded in the browser by `teach/play/codeaudio.js`.

To run the classroom regression against a local checkout with the live
classroom service, add `PAGES_ROOT=/path/to/TeacherChris` to the `DEPLOYED=1`
command. The tests switch to **All tools** automatically.

## Classroom Rewards fork

The room now loads its own copy of Rewards from `rewards/` instead of the main
Rewards app. It keeps the toolbar, goals, avatars, pets, orbs and Lesson Log,
but stores data under separate `tcrewards.` keys, ships no classes or students,
and has cloud sync and the AI summary helper switched off — so the main app's
other students never appear here. Add each learner with **New 1-on-1 class**.
If this browser already has 1-on-1 students that the room created in the main
Rewards app, the award panel offers **Bring them over** once; it copies only
those classes, with their points, and leaves the main app unchanged. Because
sync is off, the fork's data lives in this browser: use Rewards' own backup in
**All tools → Open full Rewards** to move it to another device.

## Board tools, dice and voice

The whiteboard toolbar uses icons (select, pen, colour dot, image, undo,
delete, save, pan and zoom); each keeps its name for screen readers and
tooltips. Choosing the pen turns the pointer into a pen in the current ink
colour. Previous/next whiteboard are arrows on the board itself, with the page
number on top and a scroll pad in the corner.

The dice button on the toolbar rolls two neon dice for both people at once.
Students also find **Space Dice** (roll and add) in the play pen.

**🎙** in the header takes voice commands, adapted from Teachers' Chair: "give
two points to Juwhan", "warning", "next board", "previous board", "pen",
"select", "undo", "roll the dice", "start the lesson", "copy the invite". Each
command presses an existing control and answers aloud. In Chrome, the browser's
speech service processes the audio; nothing is sent by TeacherChris itself.

English Blox in the play pen is served from the EngT repository's `gh-pages`
branch (https://youngstunners88.github.io/EngT/, built with `npm run build:itch`).
To update it, rebuild in EngT and push the new `out-itch/` to that branch.
