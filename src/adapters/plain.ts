import { SocketAdapter, decodePcm } from "./websocket";
/** Account-free JSON protocol v1; fixed mono PCM16LE at 16kHz in both directions. */
export function plainAdapter(url: string, timeoutMs = 5000) {
  let ready = false;
  return new SocketAdapter(url, {
    open(ws) { ws.send(JSON.stringify({type:"hello", version:1, format:"pcm_s16le", sampleRate:16000, channels:1})); },
    message(value: unknown, _ws, emit) {
      const data = value as Record<string, unknown> | null;
      if (!data || typeof data !== "object") throw new Error("Expected object");
      if (data.type === "ready") {
        if (ready || data.version !== 1 || data.format !== "pcm_s16le" || data.sampleRate !== 16000 || data.channels !== 1)
          throw new Error("Unsupported format or duplicate readiness");
        ready = true; return true;
      }
      if (!ready) throw new Error("Event before format negotiation");
      if (data.type === "audio") {
        if (data.sampleRate !== 16000) throw new Error("Output rate changed");
        emit({type:"audio",pcm:decodePcm(data.pcm),sampleRate:16000});
      } else if (data.type === "interruption") emit({type:"interruption"});
      else throw new Error("Unknown protocol event");
      return false;
    },
    input(pcm) { return {type:"input",pcm:Buffer.from(pcm).toString("base64")}; }
  }, timeoutMs);
}
