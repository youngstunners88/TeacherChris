# TeacherChris

The [teaching room](https://youngstunners88.github.io/TeacherChris/teach/) puts a Rewards toolbar beside LiveKit Meet. The existing portfolio stays at the site root.

1. Open the teaching room in the browser profile you use for Rewards on GitHub Pages.
2. Select a Rewards class, click **Start a call**, and join in LiveKit Meet. Use **Copy invite** to share the call with students.
3. Select a student, then tap **+1**, **+2**, **+3**, **+5**, or **Warning**. When the dance break is ready, take the break and click **Done with the break · Start next goal**.

The class meter updates with each action. **Open full Rewards** shows the original Rewards interface. If your browser blocks embedded camera or microphone access, use **Open call in a separate tab** and arrange the windows side by side. Use the Meet link for student video access. The teaching-room URL provides teacher controls using the current browser's Rewards data.

The room loads the existing Rewards deployment from the same GitHub Pages origin. The adapter calls the deployed app's actions in its own frame. Local storage, migrations, and cloud sync stay in Rewards. Data stored under a different origin, such as an Electron app or a custom host, is available here only through the existing sync or backup/restore. Use one teacher session per class during the lesson to avoid concurrent updates colliding under Rewards' existing merge behavior.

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

## Verify

Run `REWARDS_SRC=/absolute/path/to/Rewards/src npm test --prefix mcp` with Chromium installed. Set `CHROME_BIN` to select a different browser executable. The test uses an isolated browser profile, disables Rewards cloud sync, and uses a stand-in for the call frame. Run `DEPLOYED=1 npm test --prefix mcp` to exercise the published TeacherChris and Rewards files with the same isolation.
