import { test, expect } from "bun:test";
import { elevenLabsAdapter } from "../src/adapters/elevenlabs";
import { fakeAdapter } from "../src/adapters/fake";
import { run } from "../src/runner";
import type { AgentEvent } from "../src/adapter";
function peer(onMessage: (ws: any, data: any) => void) {
  const server = Bun.serve({hostname: "127.0.0.1", port: 0,
    fetch(req, s) { if (s.upgrade(req)) return; return new Response("", {status: 400}); },
    websocket: {message(ws, raw) { onMessage(ws, JSON.parse(String(raw))); }}
  });
  return {url: `ws://127.0.0.1:${server.port}`, stop: () => server.stop(true)};
}
const meta = (output = "pcm_24000", input = "pcm_16000") => ({type: "conversation_initiation_metadata", conversation_initiation_metadata_event: {agent_output_audio_format: output, user_input_audio_format: input}});
test("ElevenLabs contract: negotiation, ping, input, audio and interruption", async () => {
  let input: string | undefined;
  let pong: number | undefined;
  const p = peer((ws, data) => {
    if (data.type === "conversation_initiation_client_data") {
      ws.send(JSON.stringify(meta()));
      ws.send(JSON.stringify({type: "ping", ping_event: {event_id: 23}}));
    } else if (data.type === "pong") pong = data.event_id;
    else if (data.user_audio_chunk) {
      input = data.user_audio_chunk;
      ws.send(JSON.stringify({type: "audio", audio_event: {audio_base_64: Buffer.alloc(4800).toString("base64")}}));
      ws.send(JSON.stringify({type: "interruption"}));
    }
  });
  const adapter = elevenLabsAdapter(p.url);
  const events: AgentEvent[] = [];
  let finish!: () => void;
  const done = new Promise<void>(r => {finish = r;});
  try {
    await adapter.connect(e => {events.push(e); if (e.type === "interruption") finish();});
    adapter.send(Buffer.alloc(3200));
    await Promise.race([done, Bun.sleep(1000).then(() => {throw new Error("no interruption");})]);
    expect(pong).toBe(23);
    expect(Buffer.from(input!, "base64").length).toBe(3200);
    expect(events[0].type).toBe("audio");
    if (events[0].type === "audio") expect(events[0].sampleRate).toBe(24000);
    expect(events[1].type).toBe("interruption");
  } finally {adapter.close(); p.stop();}
});
for (const [output, input] of [["ulaw_8000", "pcm_16000"], ["pcm_16000", "ulaw_8000"], ["pcm_invalid", "pcm_16000"]]) {
  test(`unsupported formats ${output}/${input} fail handshake`, async () => {
    const p = peer((ws) => ws.send(JSON.stringify(meta(output, input))));
    const adapter = elevenLabsAdapter(p.url);
    try { await expect(adapter.connect(() => {})).rejects.toThrow("unsupported"); }
    finally {adapter.close(); p.stop();}
  });
}
test("handshake timeout is bounded", async () => {
  const p = peer(() => {});
  const adapter = fakeAdapter(p.url, 25);
  try { await expect(adapter.connect(() => {})).rejects.toThrow("timeout"); }
  finally {adapter.close(); p.stop();}
});
test("malformed audio after readiness invalidates a trial", async () => {
  const p = peer((ws, d) => {
    if (d.type === "hello") ws.send(JSON.stringify({type: "ready", version:1, format:"pcm_s16le", sampleRate:16000, channels:1}));
    else ws.send(JSON.stringify({type: "audio", pcm: "!!!", sampleRate: 16000}));
  });
  try {
    const result = await run({version: 1, sampleRate: 16000, steps: [{label: "hold", kind: "silence", durationMs: 200}]}, [Buffer.alloc(6400)], fakeAdapter(p.url));
    expect(result.status).toBe("invalid");
  } finally {p.stop();}
});
test("audio before negotiated format rejects rather than assuming rate", async () => {
  const p = peer(ws => ws.send(JSON.stringify({type: "audio", audio_event: {audio_base_64: "AAA="}})));
  const adapter = elevenLabsAdapter(p.url);
  try { await expect(adapter.connect(() => {})).rejects.toThrow(); }
  finally {adapter.close(); p.stop();}
});

test("bad connection URL does not enter the error report", async () => {
  const adapter = elevenLabsAdapter("not-a-websocket-url?synthetic-secret");
  try {
    await expect(adapter.connect(() => {})).rejects.toThrow("Unable to create agent socket");
  } finally {adapter.close();}
});

const ready = {type:"ready",version:1,format:"pcm_s16le",sampleRate:16000,channels:1};
for (const bad of [ {...ready,sampleRate:24000}, {...ready,channels:2}, {...ready,format:"wav"}, {...ready,version:2}, {type:"ready"}, {type:"audio",pcm:"AAA=",sampleRate:16000} ]) {
  test(`plain protocol rejects unnegotiated format: ${JSON.stringify(bad)}`, async () => {
    const p=peer(ws=>ws.send(JSON.stringify(bad)));
    const adapter=fakeAdapter(p.url,100);
    try {await expect(adapter.connect(()=>{})).rejects.toThrow();}
    finally {adapter.close();p.stop();}
  });
}
test("plain protocol catches sample-rate change after readiness", async () => {
  const p=peer((ws,d)=>ws.send(JSON.stringify(d.type === "hello" ? ready : {type:"audio",pcm:"AAA=",sampleRate:24000})));
  try {
    const result=await run({version:1,sampleRate:16000,steps:[{label:"hold",kind:"silence",durationMs:50}]},[Buffer.alloc(1600)],fakeAdapter(p.url));
    expect(result.status).toBe("invalid");
  } finally {p.stop();}
});
