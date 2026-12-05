import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { loadAudio } from "../src/audio";
import { parseScenario } from "../src/scenario";

test("spoken transfer ships the complete checked clips at their scenario durations", () => {
  const path = join(import.meta.dir, "../examples/transfer.json");
  const scenario = parseScenario(JSON.parse(readFileSync(path, "utf8")));
  const audio = loadAudio(scenario, path);
  const digests = audio.filter((_, i) => scenario.steps[i].pcm)
    .map(clip => createHash("sha256").update(clip).digest("hex"));
  expect(digests).toEqual([
    "9fb7a78d2544531035ca64ef01ec24344eefe1516402d917c10acb6b8e4dfebe",
    "f90debfdc27950bebf3e64204afa61e25ef92eea446d994005a043f86f1fda32",
  ]);
});
