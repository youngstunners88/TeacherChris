import { createClassroomHandler } from "../handler.mjs";

export default function classroom(request, response) {
  let handle;
  try { handle = createClassroomHandler(process.env); }
  catch {
    response.writeHead(503, { "Cache-Control": "no-store" });
    response.end();
    return;
  }
  const operation = request.query?.operation ??
    new URL(request.url, "http://localhost").searchParams.get("operation");
  return handle(request, response, "/" + operation);
}
