import { decodePcm } from "./websocket";
export { plainAdapter as fakeAdapter } from "./plain";
export interface FakeAction { atInputMs: number; durationMs: number }
/** Local-only test peer. Actions keyed to received input, avoiding wall-clock timer races. */
export function startFake(actions: FakeAction[], options: { disconnectAtMs?: number } = {}) {
  let inputBytes = 0;
  const server = Bun.serve<{ elapsed: number; next: number }>({
    hostname: "127.0.0.1", port: 0,
    fetch(req, server) {
      if (server.upgrade(req, { data: { elapsed: 0, next: 0 } })) return;
      return new Response("WebSocket required", { status: 400 });
    },
    websocket: {
      message(ws, message) {
        const data = JSON.parse(String(message));
        if (data.type === "hello") { ws.send(JSON.stringify({ type: "ready", version: 1, format: "pcm_s16le", sampleRate: 16000, channels: 1 })); return; }
        if (data.type !== "input") { ws.close(); return; }
        const pcm = decodePcm(data.pcm);
        inputBytes += pcm.length;
        // Arrival of the frame marks its START, not the end of its playout.
        while (ws.data.next < actions.length && actions[ws.data.next].atInputMs <= ws.data.elapsed) {
          const action = actions[ws.data.next++];
          const output = Buffer.alloc(action.durationMs * 32);
          for (let i = 0; i < output.length / 2; i++) output.writeInt16LE(Math.round(4000 * Math.sin(2 * Math.PI * 440 * i / 16000)), i * 2);
          ws.send(JSON.stringify({ type: "audio", pcm: output.toString("base64"), sampleRate: 16000 }));
        }
        if (options.disconnectAtMs !== undefined && ws.data.elapsed >= options.disconnectAtMs) ws.close();
        ws.data.elapsed += pcm.length / 32;
      }
    }
  });
  return { url: `ws://127.0.0.1:${server.port}`, stop: () => server.stop(true), inputBytes: () => inputBytes };
}
