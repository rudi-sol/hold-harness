import { expect, test } from "bun:test";
import { startPeer } from "../examples/peer";
import { join } from "node:path";

test("example peer receives the hold and can send an audible interruption", async () => {
  let bytes = 0, answered = false;
  const peer = startPeer(0, () => (pcm, reply) => {
    bytes += pcm.length;
    if (!answered && pcm.some(x => x !== 0)) { answered = true; reply(pcm); }
  });
  try {
    const dir = join(import.meta.dir, "..");
    const p = Bun.spawn([process.execPath, "src/cli.ts", "examples/transfer.json", "--url", peer.url],
      {cwd: dir, stdout: "pipe"});
    const report = JSON.parse(await new Response(p.stdout).text());
    expect(report.status).toBe("fail");
    expect(report.phases[0].verdict).toBe("fail");
    expect(report.phases[0].activeMs).toBeGreaterThan(0);
    expect(await p.exited).toBe(1);
    expect(answered).toBe(true);
    expect(bytes).toBe(7212 * 32);
  } finally { peer.stop(); }
}, 10000);
