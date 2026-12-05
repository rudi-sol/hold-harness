import type { AgentAdapter, AgentEvent } from "../adapter";
export interface Protocol {
  open(ws: WebSocket): void;
  message(data: unknown, ws: WebSocket, emit: (event: AgentEvent) => void): boolean;
  input(pcm: Uint8Array): object;
}
/** Protocol.message returns true only once the remote end is ready for PCM input. */
export class SocketAdapter implements AgentAdapter {
  private ws?: WebSocket;
  private closing = false;
  constructor(private url: string, private protocol: Protocol, private timeoutMs = 5000) {}
  connect(emit: (event: AgentEvent) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      let ready = false;
      let ws: WebSocket;
      try { ws = this.ws = new WebSocket(this.url); }
      catch { reject(new Error("Unable to create agent socket")); return; }
      const timer = setTimeout(() => fail("Agent handshake timeout"), this.timeoutMs);
      const fail = (message: string) => {
        clearTimeout(timer);
        if (!ready) reject(new Error(message));
        else emit({ type: "error", message });
      };
      ws.onopen = () => { try { this.protocol.open(ws); } catch { fail("Agent initialization failed"); } };
      ws.onmessage = event => {
        try {
          if (this.protocol.message(JSON.parse(String(event.data)), ws, emit) && !ready) {
            ready = true;
            clearTimeout(timer);
            resolve();
          }
        } catch { fail("Malformed or unsupported agent message"); }
      };
      ws.onerror = () => fail("Agent socket error");
      ws.onclose = () => { if (!this.closing) fail("Agent disconnected before scenario completed"); };
    });
  }
  send(pcm: Uint8Array) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) throw new Error("Agent socket is not open");
    this.ws.send(JSON.stringify(this.protocol.input(pcm)));
  }
  close() { this.closing = true; this.ws?.close(); }
}
export function decodePcm(value: unknown): Buffer {
  if (typeof value !== "string" || !value.length || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value))
    throw new Error("Invalid base64 PCM");
  const pcm = Buffer.from(value, "base64");
  if (!pcm.length || pcm.length % 2 || pcm.toString("base64") !== value) throw new Error("Invalid PCM");
  return pcm;
}
