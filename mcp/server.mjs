import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { chromium } from "playwright-core";
import { z } from "zod";

const roomUrl = "https://youngstunners88.github.io/TeacherChris/teach/";
const debuggerPort = Number(process.env.TEACHER_CHRIS_CDP_PORT || 9222);
if (!Number.isInteger(debuggerPort) || debuggerPort < 1 || debuggerPort > 65535) {
  throw new Error("TEACHER_CHRIS_CDP_PORT must be a valid local port.");
}

let connection;
async function activeRoom() {
  connection ??= chromium.connectOverCDP(`http://127.0.0.1:${debuggerPort}`, { timeout: 3000 });
  let browser;
  try {
    browser = await connection;
  } catch {
    connection = undefined;
    throw new Error("Open Chromium with local debugging enabled, then open the teaching room.");
  }
  if (!browser.isConnected()) {
    connection = undefined;
    throw new Error("The classroom browser disconnected. Reopen it and try again.");
  }
  const rooms = browser.contexts().flatMap(context => context.pages())
    .filter(page => page.url() === roomUrl || page.url() === `${roomUrl}index.html`);
  if (rooms.length !== 1) throw new Error("Open exactly one TeacherChris teaching room in the classroom browser.");
  return rooms[0];
}

function register(server, name, description, inputSchema, method, readOnlyHint = true) {
  server.registerTool(name, { description, inputSchema, annotations: { readOnlyHint } }, async args => {
    try {
      const room = await activeRoom();
      const result = await room.evaluate(({ method, args, roomUrl }) => {
        if (location.href !== roomUrl && location.href !== `${roomUrl}index.html`) {
          throw new Error("The browser left the teaching room.");
        }
        if (!window.TeacherChrisRoom) throw new Error("The teaching room is still loading.");
        return window.TeacherChrisRoom[method](args);
      }, { method, args, roomUrl });
      return { content: [{ type: "text", text: JSON.stringify(result) }] };
    } catch (error) {
      return { isError: true, content: [{ type: "text", text: error.message }] };
    }
  });
}

const student = z.object({
  classId: z.string().min(1),
  studentId: z.string().min(1),
}).strict();

serveStdio(() => {
  const server = new McpServer({ name: "teacherchris-rewards", version: "1.0.0" });
  register(server, "rewards_list_students", "List stable student IDs and scores in the active classroom.", z.object({}), "listStudents");
  register(server, "rewards_get_class_goal", "Read the active classroom dance-break goal.", z.object({}), "getClassGoal");
  register(server, "rewards_get_leaderboard", "Read the active classroom leaderboard.", z.object({
    scope: z.enum(["today", "all"]).default("today"),
  }), "getLeaderboard");
  register(server, "rewards_award_points", "Award points to a student in the active class.", student.extend({
    amount: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(5)]),
  }), "awardPoints", false);
  register(server, "rewards_give_warning", "Give an individual warning to a student in the active class.", student, "giveWarning", false);
  return server;
});
