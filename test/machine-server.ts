import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo, Socket } from "node:net";

// Only the handshake and initial shell snapshot needed to verify a read token.
export async function machineServer() {
  const token = randomUUID();
  const sockets = new Set<Socket>();
  const server = createServer((req, res) => {
    if (req.url === "/.well-known/t3/environment") {
      res.end(JSON.stringify({ label: "Build host", orchestrationProtocolVersion: 2 }));
    } else if (req.url === "/api/auth/websocket-ticket/rpc" && req.headers.authorization === "Bearer " + token) {
      res.end(JSON.stringify({ ticket: "test" }));
    } else res.writeHead(401).end();
  });
  server.on("connection", socket => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => socket.destroy());
  });
  server.on("upgrade", (req, socket) => {
    const key = createHash("sha1").update(req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
    socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + key + "\r\n\r\n");
    socket.once("data", () => {
      const snapshot = { kind: "snapshot", snapshot: { projects: [], threads: [] } };
      const body = Buffer.from(JSON.stringify({ _tag: "Chunk", requestId: "1", values: [snapshot] }));
      socket.write(Buffer.concat([Buffer.from([0x81, body.length]), body]));
      socket.on("data", chunk => {
        if (chunk[0] === 0x88) socket.end(Buffer.from([0x88, 0]));
      });
    });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  return {
    url: "http://127.0.0.1:" + (server.address() as AddressInfo).port,
    token,
    close() {
      for (const socket of sockets) socket.destroy();
      server.close();
    },
  };
}
