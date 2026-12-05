import { expect, test } from "bun:test";
import { PackedActivity, PackedRecorder } from "../src/packed-recorder";
import { Recorder } from "../src/recorder";

test("packed spans match PCM baseline after rate changes, byte offsets, gaps and cuts", () => {
  const ref = new Recorder(), packed = new PackedRecorder();
  let seed = 314159;
  function next() { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed; }
  let arrival = 0;
  for (let packet = 0; packet < 220; packet++) {
    const rate = [8000, 16000, 24000, 44100, 48000][packet % 5];
    const bytes = Buffer.alloc(2 * (1 + next() % 1000) + 1).subarray(1);
    for (let i = 0; i < bytes.length; i += 2) bytes.writeInt16LE(next() % 3 - 1, i);
    arrival += next() % 29;
    ref.audio(arrival, bytes, rate);
    packed.audio(arrival, bytes, rate);

    if (packet % 37 === 36) {
      const cut = arrival + 0.03125;
      ref.interrupt(cut); packed.interrupt(cut);
    }
    expect(packed.intervals).toEqual(ref.intervals);
    expect(packed.activeRuns()).toEqual(ref.activeRuns());
    const a = next() % Math.ceil(arrival + 1);
    expect(packed.activeOverlap(a + 0.001, a + 7.003)).toBe(ref.activeOverlap(a + 0.001, a + 7.003));
  }
});

test("cancellation at a chunk seam, followed by reuse", () => {
  for (const cut of [0, 8190.5, 8191, 8192, 8192.5, 8193, 9000]) {
    const packed = new PackedActivity(), ref = new Recorder();
    for (let i = 0; i < 9000; i += 2) {
      ref.active.push({start: i, end: i + 1});
      packed.append(i, i + 1);
    }
    ref.interrupt(cut); packed.interrupt(cut);
    packed.append(cut + 21, cut + 22);
    ref.active.push({start: cut + 21, end: cut + 22});
    expect(packed.overlap(0, 9500)).toBe(ref.activeOverlap(0, 9500));
    expect(packed.runs()).toEqual(ref.activeRuns());
    expect(packed.length).toBe(ref.active.length);
  }
});
