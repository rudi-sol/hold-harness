// Local protocol-v1 starter. Replace the silent callback with your agent.
import { decodePcm } from "../src/adapters/websocket";

type OnInput = (input: Uint8Array, reply: (pcm: Uint8Array) => void) => void;
export function startPeer(port = 8080, makeAgent: () => OnInput = () => () => {}) {
  const server = Bun.serve<{ ready: boolean; onInput: OnInput }>({
    hostname: "127.0.0.1", port,
    fetch(req, server) {
      if (new URL(req.url).pathname !== "/agent") return new Response(null, { status: 404 });
      if (server.upgrade(req, { data: { ready: false, onInput: makeAgent() } })) return;
      return new Response("WebSocket required", { status: 426 });
    },
    websocket: {
      message(ws, raw) {
        try {
          if (typeof raw !== "string") throw Error();
          const m = JSON.parse(raw);
          if (!ws.data.ready) {
            if (m.type !== "hello" || m.version !== 1 || m.format !== "pcm_s16le" ||
                m.channels !== 1 || m.sampleRate !== 16000) throw Error();
            ws.send(JSON.stringify({ type: "ready", version: 1, format: "pcm_s16le",
              channels: 1, sampleRate: 16000 }));
            ws.data.ready = true;
            return;
          }
          if (m.type !== "input") throw Error();
          ws.data.onInput(decodePcm(m.pcm), pcm => {
            ws.send(JSON.stringify({ type: "audio", sampleRate: 16000,
              pcm: Buffer.from(pcm).toString("base64") }));
          });
        } catch { ws.close(1002, "Invalid protocol message or agent input"); }
      },
    },
  });
  return { url: `ws://127.0.0.1:${server.port}/agent`, stop: () => server.stop(true) };
}

if (import.meta.main) {
  const peer = startPeer(8080, () => {
    // Create one agent per call here. Feed it input and pass output frames to reply.
    return (_input, _reply) => {}; // Silence demonstrates the transport, not intelligence.
  });
  console.log(peer.url);
}
