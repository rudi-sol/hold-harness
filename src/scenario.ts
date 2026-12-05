export type PhaseKind = "setup" | "music" | "recording" | "silence" | "human" | "after_human";
export interface Step { label: string; kind: PhaseKind; durationMs: number; pcm?: string }
export interface Scenario { version: 1; sampleRate: 16000; steps: Step[] }
const kinds = new Set(["setup", "music", "recording", "silence", "human", "after_human"]);
export function parseScenario(value: unknown): Scenario {
  const s = value as Scenario;
  if (!s || s.version !== 1 || s.sampleRate !== 16000 || !Array.isArray(s.steps) || !s.steps.length)
    throw new Error("Expected version 1, sampleRate 16000, and nonempty steps");
  const labels = new Set<string>();
  for (const [i, p] of s.steps.entries()) {
    if (!p || typeof p.label !== "string" || !p.label.trim() || labels.has(p.label))
      throw new Error("Phase labels must be nonempty and unique");
    labels.add(p.label);
    if (p.kind === "setup" && i !== 0) throw new Error("setup must be first");
    if (p.kind === "after_human" && s.steps[i-1]?.kind !== "human")
      throw new Error("after_human must immediately follow human");
    if (!kinds.has(p.kind) || !Number.isSafeInteger(p.durationMs) || p.durationMs <= 0 || p.durationMs > 600000)
      throw new Error(`Invalid kind or durationMs: ${p.label}`);
    if (p.pcm !== undefined && (typeof p.pcm !== "string" || !p.pcm.trim()))
      throw new Error(`Invalid pcm path: ${p.label}`);
    if (["music", "recording", "human"].includes(p.kind) && !p.pcm)
      throw new Error(`Audio phase needs a pcm fixture: ${p.label}`);
    if (["setup", "silence", "after_human"].includes(p.kind) && p.pcm)
      throw new Error(`Silent input phase cannot have a pcm fixture: ${p.label}`);
  }
  return s;
}
