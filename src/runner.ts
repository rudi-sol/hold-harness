import type { AgentAdapter } from "./adapter";
import { parseScenario, type Scenario, type PhaseKind } from "./scenario";
import { frames, BYTES_PER_MS } from "./audio";
import { type Recorder, POLICY } from "./recorder";
import { PackedRecorder } from "./packed-recorder";
export interface PhaseResult { label: string; kind: PhaseKind; start: number; end: number; outputMs: number; activeMs: number; responseOnsetMs?: number; responseLatencyMs?: number; verdict: "pass" | "fail" | "observe" }
export interface RunResult { status: "pass" | "fail" | "invalid" | "unscored"; policy: typeof POLICY; error?: string; phases: PhaseResult[]; output: { start: number; end: number }[] }
type RunRecorder = Pick<Recorder, "intervals" | "audio" | "interrupt" | "overlap" | "activeOverlap" | "activeRuns">;
export async function run(
  scenario: Scenario, audio: Buffer[], adapter: AgentAdapter,
  recorder: RunRecorder = new PackedRecorder(),
): Promise<RunResult> {
  const phases: PhaseResult[] = [];
  let origin: number | undefined;
  let failure: string | undefined;
  const now = () => origin === undefined ? 0 : performance.now() - origin;
  try {
    parseScenario(scenario);
    if (audio.length !== scenario.steps.length || audio.some((pcm, i) => pcm.length !== scenario.steps[i].durationMs * BYTES_PER_MS))
      throw new Error("Preloaded audio does not match scenario");
    await adapter.connect(event => {
      try {
        if (event.type === "error") failure = event.message;
        else if (event.type === "interruption") recorder.interrupt(now());
        else recorder.audio(now(), event.pcm, event.sampleRate);
      } catch (error) { failure = String(error); }
    });
    origin = performance.now();
    let deadline = 0;
    function checkDeadline(time: number) {
      const lateMs = time - deadline;
      if (lateMs > 250)
        throw new Error(`Input pacing missed deadline by ${lateMs.toFixed(3)}ms (limit 250ms; deadline ${deadline}ms)`);
    }
    for (const [i, step] of scenario.steps.entries()) {
      const phase: PhaseResult = { label: step.label, kind: step.kind, start: 0, end: 0, outputMs: 0, activeMs: 0, verdict: "observe" };
      let firstFrame = true;
      for (const frame of frames(audio[i])) {
        if (failure) throw new Error(failure);
        // A stalled producer cannot validly measure a real-time interaction.
        const dispatch = now();
        checkDeadline(dispatch);
        if (firstFrame) {
          // Local dispatch, not arrival at the peer. Keep setup output at t=0.
          if (i > 0) {
            phases[i-1].end = dispatch;
            phase.start = dispatch;
          }
          phases.push(phase);
          firstFrame = false;
        }
        adapter.send(frame.pcm);
        deadline += frame.durationMs;
        await Bun.sleep(Math.max(0, deadline - now()));
      }
      // Provisional until the next dispatch; retained on terminal or invalid runs.
      phase.end = now();
      checkDeadline(phase.end);
    }
    if (failure) throw new Error(failure);
    scorePhases(phases, recorder);
    return { status: phases.some(p => p.verdict === "fail") ? "fail" : phases.some(p => p.verdict === "pass") ? "pass" : "unscored", policy: POLICY, phases, output: recorder.intervals };

  } catch (error) {
    return { status: "invalid", policy: POLICY, error: String(error), phases, output: recorder.intervals };
  } finally { adapter.close(); }
}

/** A fresh active run may begin during the human turn, but not before it. */
export function scorePhases(phases: PhaseResult[], recorder: RunRecorder) {
  const runs = recorder.activeRuns();
  for (const [i, p] of phases.entries()) {
    p.outputMs = recorder.overlap(p.start, p.end);
    p.activeMs = recorder.activeOverlap(p.start, p.end);
    delete p.responseOnsetMs; delete p.responseLatencyMs;
    if (p.kind === "setup" || p.kind === "human") p.verdict = "observe";
    else if (p.kind === "after_human") {
      const human = phases[i-1];
      if (human?.kind !== "human") throw new Error("Orphan response window");
      const response = runs.find(r => r.start >= human.start && r.start < p.end);
      p.verdict = response ? "pass" : "fail";
      if (response) {
        p.responseOnsetMs = response.start;
        p.responseLatencyMs = response.start - human.start;
      }
    } else p.verdict = p.activeMs > POLICY.quietToleranceMs ? "fail" : "pass";
  }
}
