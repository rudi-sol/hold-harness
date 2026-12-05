import { test, expect } from "bun:test";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startFake } from "../src/adapters/fake";
const cli = new URL("../src/cli.ts", import.meta.url).pathname;
test("stranger CLI uses remote URL, not built-in behavior, and returns meaningful exits", async () => {
  const dir=mkdtempSync(join(tmpdir(),"hold-cli-"));
  const file=join(dir,"scenario.json");
  const scenario={version:1,sampleRate:16000,steps:[{label:"hold",kind:"silence",durationMs:200}]};
  writeFileSync(file,JSON.stringify(scenario));
  try {
    for(const [actions,code] of [[[],0],[[{atInputMs:0,durationMs:100}],1]] as const) {
      const peer=startFake([...actions]);
      try {
        const child=Bun.spawn([process.execPath,cli,file,"--url",peer.url],{cwd:dir,stdout:"pipe",stderr:"pipe"});
        const stdout=await new Response(child.stdout).text();
        expect(await child.exited).toBe(code);
        expect(JSON.parse(stdout).status).toBe(code ? "fail" : "pass");
        expect(peer.inputBytes()).toBe(6400);
      } finally {peer.stop();}
    }
    const child=Bun.spawn([process.execPath,cli,file,"--url","invalid-url?synthetic-secret"],{stdout:"pipe",stderr:"pipe"});
    const stdout=await new Response(child.stdout).text();
    expect(await child.exited).toBe(2); expect(stdout).not.toContain("synthetic-secret");
    expect(JSON.parse(stdout).status).toBe("invalid");
  } finally {rmSync(dir,{recursive:true,force:true});}
});
test("CLI observation-only result is unscored with exit 2", async () => {
  const dir=mkdtempSync(join(tmpdir(),"hold-unscored-"));
  const file=join(dir,"scenario.json");
  writeFileSync(file,JSON.stringify({version:1,sampleRate:16000,steps:[{label:"setup",kind:"setup",durationMs:1}]}));
  try {
    const child=Bun.spawn([process.execPath,cli,file,"silent"],{stdout:"pipe",stderr:"pipe"});
    const stdout=await new Response(child.stdout).text();
    expect(await child.exited).toBe(2); expect(JSON.parse(stdout).status).toBe("unscored");
  } finally {rmSync(dir,{recursive:true,force:true});}
});
