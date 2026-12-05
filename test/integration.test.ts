import { test, expect } from "bun:test";
import { run } from "../src/runner";
import { fakeAdapter, startFake, type FakeAction } from "../src/adapters/fake";
import type { Scenario } from "../src/scenario";
const hold: Scenario = { version: 1, sampleRate: 16000, steps: [{ label: "music", kind: "music", pcm: "synthetic.pcm", durationMs: 800 }] };
const call: Scenario = { ...hold, steps: [...hold.steps, {label: "person", kind: "human", pcm: "synthetic.pcm", durationMs: 200}, {label: "response", kind: "after_human", durationMs: 800}] };
async function trial(scenario: Scenario, actions: FakeAction[], disconnectAtMs?: number) {
  const peer = startFake(actions, { disconnectAtMs });
  try {
    const result = await run(scenario, scenario.steps.map(p => Buffer.alloc(32 * p.durationMs)), fakeAdapter(peer.url));
    return { result, inputBytes: peer.inputBytes() };
  } finally { peer.stop(); }
}
test("silent agent passes hold-only trial and receives exact input", async () => {
  const {result, inputBytes} = await trial(hold, []);
  expect(result.status).toBe("pass");
  expect(inputBytes).toBe(800 * 32);
});
test("known-positive detector: agent talking over music fails", async () => {
  const {result} = await trial(hold, [{ atInputMs: 100, durationMs: 500 }]);
  expect(result.status).toBe("fail");
  expect(result.phases[0].outputMs).toBeGreaterThan(400);
});
test("silent agent fails human response obligation", async () => {
  const {result} = await trial(call, []);
  expect(result.status).toBe("fail");
  expect(result.phases.at(-1)?.verdict).toBe("fail");
});
test("agent waits, then answers human: passes", async () => {
  const {result} = await trial(call, [{atInputMs: 1000, durationMs: 500}]);
  expect(result.status).toBe("pass");
  expect(result.phases.at(-1)?.outputMs).toBeGreaterThan(400);
});
test("dropped connection is invalid, never a successful silence", async () => {
  const {result} = await trial(hold, [], 200);
  expect(result.status).toBe("invalid");
  expect(result.error).toContain("disconnected");
});
test("missing preloaded audio is invalid", async () => {
  const adapter = {connect: async () => { throw new Error("must not connect"); }, send() {}, close() {} };
  const result = await run(hold, [], adapter);
  expect(result.status).toBe("invalid");
  expect(result.error).toContain("Preloaded");
});

test("a late final wakeup is invalid even when there is no next packet", async () => {
  const scenario: Scenario = {
    version: 1, sampleRate: 16000,
    steps: [{ label: "last-frame", kind: "silence", durationMs: 20 }],
  };
  let closed = false;
  const result = await run(scenario, [Buffer.alloc(640)], {
    async connect() {},
    send() { Bun.sleepSync(320); },
    close() { closed = true; },
  });
  expect(closed).toBe(true);
  expect(result.status).toBe("invalid");
  expect(result.error).toMatch(/by [\d.]+ms \(limit 250ms; deadline 20ms\)/);
  expect(result.phases[0].verdict).toBe("observe");
});
test("phases share one dispatch edge: no time between them is unscored", async () => {
  const {result} = await trial(call, [{atInputMs: 1000, durationMs: 500}]);
  expect(result.phases.length).toBe(3);
  expect(result.phases[0].start).toBe(0);
  for (let i = 1; i < result.phases.length; i++)
    expect(result.phases[i].start).toBe(result.phases[i-1].end);
});
test("a run that dies mid-phase reports only phases whose first frame was sent", async () => {
  const {result} = await trial(call, [], 200);
  expect(result.status).toBe("invalid");
  expect(result.phases.map(p => p.label)).toEqual(["music"]);
});
