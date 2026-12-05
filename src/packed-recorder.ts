// Packed activity storage. Packet decoding/scoring policy remains the baseline's.
import { Recorder, POLICY, type Interval } from "./recorder";

const PAIRS = 4096;
export class PackedActivity {
  private chunks: Float64Array[] = [];
  length = 0;

  private chunk(index: number) { return this.chunks[Math.floor(index / PAIRS)]; }
  private start(index: number) { return this.chunk(index)[(index % PAIRS) * 2]; }
  private end(index: number) { return this.chunk(index)[(index % PAIRS) * 2 + 1]; }
  private setEnd(index: number, end: number) {
    this.chunk(index)[(index % PAIRS) * 2 + 1] = end;
  }

  append(start: number, end: number) {
    if (this.length && Math.abs(this.end(this.length - 1) - start) < 1e-7) {
      this.setEnd(this.length - 1, end);
      return;
    }
    const index = this.length++;
    const offset = (index % PAIRS) * 2;
    if (offset === 0) this.chunks.push(new Float64Array(PAIRS * 2));
    this.chunk(index)[offset] = start;
    this.setEnd(index, end);
  }

  interrupt(at: number) {
    while (this.length && this.start(this.length - 1) >= at) this.length--;
    this.chunks.length = Math.ceil(this.length / PAIRS);
    if (this.length) this.setEnd(this.length - 1, Math.min(at, this.end(this.length - 1)));
  }

  overlap(start: number, end: number) {
    let lo = 0, hi = this.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (this.end(mid) <= start) lo = mid + 1;
      else hi = mid;
    }
    let sum = 0;
    for (let i = lo; i < this.length && this.start(i) < end; i++) {
      sum += Math.max(0, Math.min(end, this.end(i)) - Math.max(start, this.start(i)));
    }
    return sum;
  }

  runs(): Interval[] {
    const runs: Interval[] = [];
    for (let i = 0; i < this.length; i++) {
      const start = this.start(i), end = this.end(i);
      const previous = runs.at(-1);
      if (previous && start - previous.end < POLICY.freshGapMs - 1e-7) previous.end = end;
      else runs.push({ start, end });
    }
    return runs;
  }
}

// Keep baseline timing and decoding. Only one packet's object spans survive
// long enough to copy their endpoints into the packed history.
export class PackedRecorder {
  private packet = new Recorder();
  private activity = new PackedActivity();
  get intervals() { return this.packet.intervals; }

  audio(at: number, pcm: Uint8Array, rate: number) {
    this.packet.audio(at, pcm, rate);
    for (const span of this.packet.active) this.activity.append(span.start, span.end);
    this.packet.active.length = 0;
  }
  interrupt(at: number) { this.packet.interrupt(at); this.activity.interrupt(at); }
  overlap(start: number, end: number) { return this.packet.overlap(start, end); }
  activeOverlap(start: number, end: number) { return this.activity.overlap(start, end); }
  activeRuns() { return this.activity.runs(); }
}
