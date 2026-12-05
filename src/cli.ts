import { readFileSync } from "node:fs";
import { parseScenario } from "./scenario";
import { loadAudio } from "./audio";
import { run } from "./runner";
import { fakeAdapter, startFake } from "./adapters/fake";
import { plainAdapter } from "./adapters/plain";
const [path, ...args] = process.argv.slice(2);
const remote = args[0] === "--url";
const behavior = args[0] ?? "respond";
let peer: ReturnType<typeof startFake> | undefined;
try {
  if (!path || (remote ? args.length !== 2 || !args[1] : args.length > 1 || !["respond", "silent", "interrupt"].includes(behavior)))
    throw new Error("Usage: bun src/cli.ts scenario.json [respond|silent|interrupt] OR scenario.json --url ws://host/path");
  const scenario = parseScenario(JSON.parse(readFileSync(path, "utf8")));
  const audio = loadAudio(scenario, path);
  let elapsed = 0;
  const actions = scenario.steps.flatMap(step => {
    const start = elapsed; elapsed += step.durationMs;
    return behavior !== "silent" && (step.kind === "after_human" || (behavior === "interrupt" && step.kind === "music"))
      ? [{ atInputMs: start, durationMs: 500 }] : [];
  });
  if (!remote) peer = startFake(actions);
  const adapter = remote ? plainAdapter(args[1]) : fakeAdapter(peer!.url);
  const result = await run(scenario, audio, adapter);
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.status === "pass" ? 0 : result.status === "fail" ? 1 : 2;
} catch (error) { console.error(String(error)); process.exitCode = 2; }
finally { peer?.stop(); }
