import { test, expect } from "bun:test";
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadAudio } from "../src/audio";
import type { Scenario } from "../src/scenario";
test("fixture paths are scenario-relative and partial frame survives loading", () => {
  const dir = mkdtempSync(join(tmpdir(), "hold-harness-"));
  try {
    mkdirSync(join(dir, "assets"));
    const fixture = Buffer.alloc(32 * 300, 7);
    writeFileSync(join(dir, "assets", "tone.pcm"), fixture);
    const scenario: Scenario = {version: 1, sampleRate: 16000, steps: [{label: "tone", kind: "music", pcm: "assets/tone.pcm", durationMs: 251}]};
    expect(loadAudio(scenario, join(dir, "scenario.json"))[0]).toEqual(fixture.subarray(0, 32 * 251));
  } finally {rmSync(dir, {recursive: true, force: true});}
});
test("short and odd-byte fixtures fail preflight", () => {
  const dir = mkdtempSync(join(tmpdir(), "hold-harness-"));
  try {
    const scenario: Scenario = {version: 1, sampleRate: 16000, steps: [{label: "bad", kind: "music", pcm: "bad.pcm", durationMs: 100}]};
    for (const length of [100, 3201]) {
      writeFileSync(join(dir, "bad.pcm"), Buffer.alloc(length));
      expect(() => loadAudio(scenario, join(dir, "scenario.json"))).toThrow("malformed or shorter");
    }
  } finally {rmSync(dir, {recursive: true, force: true});}
});
