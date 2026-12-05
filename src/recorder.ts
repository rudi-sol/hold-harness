export interface Interval { start: number; end: number }
export const POLICY = Object.freeze({
  id: "digital-nonzero-v1", activeSampleThreshold: 0, freshGapMs: 20,
  quietToleranceMs: 0, responseAnchor: "human-start", minimumResponseMs: 0,
});
function overlap(spans: Interval[], start: number, end: number) {
  return spans.reduce((sum, s) => sum + Math.max(0, Math.min(end, s.end) - Math.max(start, s.start)), 0);
}
/** Local playout estimate; digital activity, not speech recognition. Times in ms. */
export class Recorder {
  intervals: Interval[] = [];
  active: Interval[] = [];
  audio(at: number, pcm: Uint8Array, rate: number) {
    if (!Number.isFinite(at) || at < 0 || !(pcm instanceof Uint8Array) || !pcm.length || pcm.length % 2 || !Number.isSafeInteger(rate) || rate <= 0)
      throw new Error("Invalid PCM output packet");
    const start = Math.max(at, this.intervals.at(-1)?.end ?? 0);
    const count = pcm.length / 2;
    this.intervals.push({ start, end: start + count / rate * 1000 });
    const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    let begin: number | undefined;
    for (let i = 0; i <= count; i++) {
      const active = i < count && Math.abs(view.getInt16(i * 2, true)) > POLICY.activeSampleThreshold;
      if (active && begin === undefined) begin = i;
      if (!active && begin !== undefined) {
        const span = {start: start + begin / rate * 1000, end: start + i / rate * 1000};
        const previous = this.active.at(-1);
        if (previous && Math.abs(previous.end - span.start) < 1e-7) previous.end = span.end;
        else this.active.push(span);
        begin = undefined;
      }
    }
  }
  interrupt(at: number) {
    if (!Number.isFinite(at) || at < 0) throw new Error("Invalid interruption time");
    const trim = (spans: Interval[]) => spans.filter(s => s.start < at).map(s => ({ start: s.start, end: Math.min(s.end, at) }));
    this.intervals = trim(this.intervals);
    this.active = trim(this.active);
  }
  overlap(start: number, end: number) { return overlap(this.intervals, start, end); }
  activeOverlap(start: number, end: number) { return overlap(this.active, start, end); }
  activeRuns(): Interval[] {
    const runs: Interval[] = [];
    for (const span of this.active) {
      const previous = runs.at(-1);
      if (previous && span.start - previous.end < POLICY.freshGapMs - 1e-7) previous.end = span.end;
      else runs.push({...span});
    }
    return runs;
  }
}
