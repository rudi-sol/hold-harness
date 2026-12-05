import { mkdirSync, writeFileSync } from "node:fs";
const dir = `${import.meta.dir}/../fixtures`;
mkdirSync(dir, {recursive: true});
// Original four-note loop, no sampled recording or external model.
// Intentionally plain: a transport/scoring fixture, not realistic hold music.
const rate = 16000, seconds = 4;
const pcm = Buffer.alloc(rate * seconds * 2);
const notes = [261.625565, 329.627557, 391.995436, 329.627557];
for (let sample = 0; sample < rate * seconds; sample++) {
  const t = sample / rate;
  const beat = t % 0.5;
  const envelope = Math.min(1, beat / 0.02, (0.5 - beat) / 0.04);
  const frequency = notes[Math.floor(t / 0.5) % notes.length];
  const signal = Math.sin(2 * Math.PI * frequency * t) + 0.2 * Math.sin(4 * Math.PI * frequency * t);
  pcm.writeInt16LE(Math.round(5000 * envelope * signal), sample * 2);
}
writeFileSync(`${dir}/tones.pcm`, pcm);
console.log("Generated fixtures/tones.pcm: 4s, mono signed 16-bit little-endian PCM, 16kHz");
