import { test, expect } from "bun:test";
import { Recorder } from "../src/recorder";
import { run } from "../src/runner";
import type { Scenario } from "../src/scenario";
function pcm(ms: number, value = 1000) { const b = Buffer.alloc(ms * 32); for (let i=0;i<b.length;i+=2) b.writeInt16LE(value,i); return b; }
test("connection greeting is observed in explicit setup, not hold", async () => {
  const scenario = {version:1, sampleRate:16000, steps:[{label:"greeting",kind:"setup",durationMs:150},{label:"hold",kind:"silence",durationMs:100}]} as Scenario;
  const result = await run(scenario, [pcm(150,0),pcm(100,0)], {
    async connect(receive) { receive({type:"audio",pcm:pcm(100),sampleRate:16000}); }, send() {}, close() {}
  });
  expect(result.status).toBe("pass");
  expect(result.phases[0].verdict).toBe("observe");
  expect(result.phases[0].activeMs).toBe(100);
});
test("silence stays queued but is not active; padding cannot advance later audio", () => {
  const r = new Recorder(); r.audio(100,pcm(500,0),16000); r.audio(100,pcm(250),16000);
  expect(r.overlap(0,1000)).toBe(750);
  expect(r.activeOverlap(0,600)).toBe(0);
  expect(r.activeOverlap(600,850)).toBe(250);
  expect(r.activeRuns()).toEqual([{start:600,end:850}]);
});
test("packet boundaries do not create fresh response onsets", () => {
  const r = new Recorder(); r.audio(800,pcm(700),16000); r.audio(900,pcm(1000),16000);
  expect(r.activeRuns()).toEqual([{start:800,end:2500}]);
});
test("interrupt trims active spans and all queued silent padding", () => {
  const r = new Recorder(); r.audio(100,pcm(2000),16000); r.audio(100,pcm(2000,0),16000);
  r.interrupt(250); r.audio(300,pcm(100),16000);
  expect(r.activeOverlap(0,2500)).toBe(250);
  expect(r.activeRuns()).toEqual([{start:100,end:250},{start:300,end:400}]);
});

import { scorePhases, type PhaseResult } from "../src/runner";
import { parseScenario } from "../src/scenario";
function phases(): PhaseResult[] {
  return ([ ["music",0,1000], ["human",1000,1500], ["after_human",1500,2500] ] as const)
    .map(([kind,start,end]) => ({label:kind,kind,start,end,outputMs:0,activeMs:0,verdict:"observe"}));
}
for (const c of [
  {name:"zero PCM",at:100,duration:500,value:0,hold:"pass",answer:"fail"},
  {name:"positive",at:100,duration:500,value:1000,hold:"fail",answer:"fail"},
  {name:"250ms interruption",at:100,duration:250,value:1000,hold:"fail",answer:"fail"},
  {name:"old output spilling across both windows",at:800,duration:1700,value:1000,hold:"fail",answer:"fail"},
  {name:"fresh response",at:1600,duration:500,value:1000,hold:"pass",answer:"pass"},
  {name:"response wholly during human greeting",at:1100,duration:100,value:1000,hold:"pass",answer:"pass"},
  {name:"response exactly at deadline is too late",at:2500,duration:100,value:1000,hold:"pass",answer:"fail"},
  {name:"response exactly at human start",at:1000,duration:100,value:1000,hold:"pass",answer:"pass"},
] as const) test(c.name, () => {
  const r=new Recorder(); r.audio(c.at,pcm(c.duration,c.value),16000);
  const p=phases(); scorePhases(p,r);
  expect(p[0].verdict).toBe(c.hold); expect(p[2].verdict).toBe(c.answer);
  if(c.answer === "pass") expect(p[2].responseLatencyMs).toBe(c.at-1000);
});
test("short silence is not a fresh utterance, 20ms silence is", () => {
  for (const gap of [0, 1, 19, 20, 21, 100]) {
    const r=new Recorder(); r.audio(800,pcm(200),16000);
    if(gap) r.audio(800,pcm(gap,0),16000);
    r.audio(800,pcm(300),16000);
    const p=phases(); scorePhases(p,r);
    expect(p[2].verdict).toBe(gap >= 20 ? "pass" : "fail");
  }
});
test("observation-only is unscored, orphan reply is invalid before connect", async () => {
  let connections=0;
  const adapter={async connect(){connections++},send(){},close(){}};
  const base={version:1,sampleRate:16000} as const;
  const result=await run({...base,steps:[{label:"person",kind:"human",pcm:"x",durationMs:1}]},[pcm(1,0)],adapter);
  expect(result.status).toBe("unscored");
  const orphan=await run({...base,steps:[{label:"answer",kind:"after_human",durationMs:1}]},[pcm(1,0)],adapter);
  expect(orphan.status).toBe("invalid"); expect(connections).toBe(1);
  expect(() => parseScenario({...base,steps:[{label:"hold",kind:"silence",durationMs:1},{label:"late setup",kind:"setup",durationMs:1}]})).toThrow();
});
test("setup greeting spilling into hold still fails", async () => {
  const result=await run({version:1,sampleRate:16000,steps:[{label:"setup",kind:"setup",durationMs:50},{label:"hold",kind:"silence",durationMs:100}]},[pcm(50,0),pcm(100,0)],{
    async connect(receive){receive({type:"audio",pcm:pcm(150),sampleRate:16000})},send(){},close(){}
  });
  expect(result.status).toBe("fail"); expect(result.phases[1].activeMs).toBeGreaterThan(90);
});
test("digital-nonzero is deliberately sensitive to one LSB, not a speech detector", () => {
  const r=new Recorder(); r.audio(100,pcm(1,1),16000);
  const p=phases(); scorePhases(p,r); expect(p[0].verdict).toBe("fail");
});
test("packetization invariant at 8/16/24/44.1/48kHz including byte-offset views", () => {
  let seed=12345;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0; return seed;};
  for(const rate of [8000,16000,24000,44100,48000]) {
    const samples=rate*2, data=Buffer.alloc(samples*2);
    for(let i=0;i<samples;i++) {
      // Tone bursts with genuine silent padding and zero crossings.
      const t=i/rate;
      const active=(t>=0.1 && t<0.4)||(t>=0.419 && t<0.7)||(t>=0.75 && t<1.8);
      data.writeInt16LE(active?Math.round(4000*Math.sin(2*Math.PI*440*t)):0,i*2);
    }
    const whole=new Recorder(); whole.audio(0,data,rate);
    for(let trial=0;trial<50;trial++) {
      const split=new Recorder();
      for(let i=0;i<samples;) {
        const n=Math.min(samples-i,1+random()%4096);
        split.audio(0,data.subarray(i*2,(i+n)*2),rate); i+=n;
      }
      for(const [start,end] of [[0,2000],[123,456],[500,751],[1800,2000]]) {
        expect(split.overlap(start,end)).toBeCloseTo(whole.overlap(start,end),7);
        expect(split.activeOverlap(start,end)).toBeCloseTo(whole.activeOverlap(start,end),7);
      }
      const a=split.activeRuns(), b=whole.activeRuns(); expect(a.length).toBe(b.length);
      for(let i=0;i<a.length;i++) {expect(a[i].start).toBeCloseTo(b[i].start,7);expect(a[i].end).toBeCloseTo(b[i].end,7);}
      split.interrupt(650); whole.interrupt(650);
      expect(split.activeOverlap(0,2000)).toBeCloseTo(whole.activeOverlap(0,2000),7);
      // Rebuild reference for the next partition.
      whole.intervals=[]; whole.active=[]; whole.audio(0,data,rate);
    }
  }
});
