import http from "node:http";
import { Server } from "socket.io";
import { connectDatabase } from "./config/db.js";
import { env } from "./config/env.js";
import { createApp } from "./app.js";
import { configureSocket } from "./socket.js";

await connectDatabase();
let app;
const httpServer = http.createServer((req, res) => app(req, res));
const io = new Server(httpServer, {
  cors: { origin: [env.CLIENT_URL, env.OPERATIONS_URL], credentials: true }
});
configureSocket(io);
app = createApp(io);
httpServer.listen(env.PORT, () => console.log(`API listening on port ${env.PORT}`));
