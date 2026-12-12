import { createServer } from "node:http";
import { createClassroomHandler } from "./handler.mjs";

const { PORT = "8787", BIND_HOST = "127.0.0.1" } = process.env;
createServer(createClassroomHandler(process.env)).listen(Number(PORT), BIND_HOST);
