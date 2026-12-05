import { test, expect } from "bun:test";
import { Recorder } from "../src/recorder";
import { frames } from "../src/audio";
import { parseScenario } from "../src/scenario";
import { decodePcm } from "../src/adapters/websocket";
test("final partial PCM frame is preserved without padding", () => {
  const chunks = [...frames(Buffer.alloc(32 * 251))];
  expect(chunks.map(c => c.durationMs)).toEqual([100, 100, 51]);
  expect(() => [...frames(Buffer.alloc(3))]).toThrow();
});
test("output queue overlap respects boundaries, gaps, and sample rate", () => {
  const r = new Recorder();
  r.audio(100, Buffer.alloc(3200), 16000); r.audio(110, Buffer.alloc(4800), 24000); r.audio(400, Buffer.alloc(3200), 16000);
  expect(r.overlap(0, 600)).toBe(300);
  expect(r.overlap(150, 250)).toBe(100);
  expect(r.overlap(300, 400)).toBe(0);
});
test("interruption cancels all queued packets and new audio starts now", () => {
  const r = new Recorder();
  for (let i = 0; i < 5; i++) r.audio(0, Buffer.alloc(3200), 16000);
  r.interrupt(150);
  expect(r.intervals).toEqual([{start: 0, end: 100}, {start: 100, end: 150}]);
  r.audio(170, Buffer.alloc(3200), 16000);
  expect(r.overlap(0, 1000)).toBe(250);
});
test("malformed output cannot become silent success", () => {
  for (const input of ["!", "AA==", "A===", "", "AB=="]) expect(() => decodePcm(input)).toThrow();
  const r = new Recorder();
  expect(() => r.audio(0, Buffer.alloc(3), 16000)).toThrow();
  expect(() => r.audio(0, Buffer.alloc(32), 0)).toThrow();
});
test("scenario rejects missing fixtures, ambiguous labels, and invalid duration", () => {
  const s = { version: 1, sampleRate: 16000, steps: [{ label: "hold", kind: "silence", durationMs: 500 }] };
  expect(parseScenario(s).steps).toHaveLength(1);
  expect(() => parseScenario({...s, steps: [...s.steps, ...s.steps]})).toThrow();
  expect(() => parseScenario({...s, steps: [{...s.steps[0], kind: "human"}]})).toThrow();
  expect(() => parseScenario({...s, steps: [{...s.steps[0], durationMs: -1}]})).toThrow();
});
