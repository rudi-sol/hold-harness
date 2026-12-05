import { SocketAdapter, decodePcm } from "./websocket";
/** Signed URL supplied by caller; this module never requests, persists, or logs credentials. */
export function elevenLabsAdapter(signedUrl: string) {
  let rate: number | undefined;
  return new SocketAdapter(signedUrl, {
    open(ws) { ws.send(JSON.stringify({ type: "conversation_initiation_client_data" })); },
    message(d: any, ws, emit) {
      if (d.type === "conversation_initiation_metadata") {
        const meta = d.conversation_initiation_metadata_event;
        if (meta.user_input_audio_format !== "pcm_16000" || !/^pcm_[1-9][0-9]*$/.test(meta.agent_output_audio_format))
          throw new Error("Only PCM16 input/output supported");
        rate = Number(meta.agent_output_audio_format.slice(4));
        return true;
      }
      if (d.type === "ping") ws.send(JSON.stringify({ type: "pong", event_id: d.ping_event.event_id }));
      else if (d.type === "audio") {
        if (!rate) throw new Error("Audio before format negotiation");
        emit({ type: "audio", pcm: decodePcm(d.audio_event.audio_base_64), sampleRate: rate });
      } else if (d.type === "interruption") emit({ type: "interruption" });
      // Text, tools, and VAD are intentionally not evidence of audible output.
      return false;
    },
    input(pcm) { return { user_audio_chunk: Buffer.from(pcm).toString("base64") }; }
  });
}
