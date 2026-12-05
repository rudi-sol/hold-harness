import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import type { Scenario } from "./scenario";
export const SAMPLE_RATE = 16000;
export const BYTES_PER_MS = SAMPLE_RATE * 2 / 1000;
export interface Frame { pcm: Buffer; durationMs: number }
/** Exact final frame: never truncate or pad the phase's duration. */
export function* frames(pcm: Buffer, frameMs = 100): Generator<Frame> {
  if (pcm.length % 2 || !Number.isSafeInteger(frameMs) || frameMs <= 0)
    throw new Error("PCM must have whole s16le samples; frameMs must be positive integer");
  for (let offset = 0; offset < pcm.length; offset += frameMs * BYTES_PER_MS) {
    const chunk = pcm.subarray(offset, offset + frameMs * BYTES_PER_MS);
    yield { pcm: chunk, durationMs: chunk.length / BYTES_PER_MS };
  }
}
/** Preflight ALL audio before connecting to an agent (including a paid one). */
export function loadAudio(scenario: Scenario, scenarioPath: string): Buffer[] {
  return scenario.steps.map(step => {
    const length = step.durationMs * BYTES_PER_MS;
    if (!step.pcm) return Buffer.alloc(length);
    const pcm = readFileSync(resolve(dirname(scenarioPath), step.pcm));
    if (pcm.length % 2 || pcm.length < length)
      throw new Error(`Fixture is malformed or shorter than phase: ${step.label}`);
    return pcm.subarray(0, length);
  });
}
