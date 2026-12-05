# hold-harness

Test whether a voice agent stays quiet on hold and answers after pickup.
Run these commands from this directory with Bun (tested with 1.3.11).
No account or npm install needed.

```sh
bun src/cli.ts examples/transfer.json respond  # pass: fresh output after pickup
bun src/cli.ts examples/transfer.json silent   # fail: no reply
bun examples/generate.ts
bun src/cli.ts examples/hold.json silent       # pass: digitally quiet
bun src/cli.ts examples/hold.json interrupt    # fail: output during music
```

To try your own agent, start `bun examples/peer.ts` in another terminal,
then run `bun src/cli.ts examples/transfer.json --url ws://127.0.0.1:8080/agent`.
The example peer is silent until you wire in your agent, so expect a missing
reply on the first run.

JSON goes to stdout. Exit 0 = pass, 1 = behavioral failure, 2 = invalid or unscored
(observation-only). The built-in fake emits tones based on input position; it does
not recognize speech. ElevenLabs is tested against a local protocol simulation
only and is not wired into the CLI.

## Bring your own audio

Use audio you have permission to use; nothing is uploaded except to your chosen
agent endpoint. Convert each file: `ffmpeg -i source.wav -ar 16000 -ac 1 -f s16le person.pcm`.
Files are raw mono signed PCM16LE, with no WAV header. Paths resolve relative to
the scenario JSON. Short or odd-byte files fail before connecting; long files are
trimmed. Exact durations and partial final frames are preserved.

```json
{"version":1,"sampleRate":16000,"steps":[
  {"label":"greeting","kind":"setup","durationMs":1000},
  {"label":"hold","kind":"silence","durationMs":5000},
  {"label":"person","kind":"human","durationMs":1500,"pcm":"person.pcm"},
  {"label":"answer deadline","kind":"after_human","durationMs":2500}
]}
```

Labels must be unique; durations are integer milliseconds in 1..600000.
`music`, `recording`, and `human` require PCM files. Other kinds send zeros and
forbid files. `setup` is optional and first-only: it observes connection greetings,
including audio received before connect resolves, queued at t=0. Greetings that
spill into hold still count. `after_human` must immediately follow `human`.

## What is measured

The JSON includes the versioned `digital-nonzero-v1` policy. Any nonzero PCM sample
in `music`, `recording`, or `silence` fails that phase. Zero padding stays in the
playout queue but contributes no `activeMs`. `outputMs` counts all queued samples.
A reply passes if a new active run starts in [human start, answer deadline); a gap
of at least 20ms separates runs, not a packet boundary. Answering during the human
turn is allowed. Response onset and latency from human start are reported.
This intentionally sensitive baseline accepts even a click as a reply and fails
comfort noise during hold. It is neither a VAD nor evidence of a relevant answer.

Each phase ends at the instant the next phase's first frame is dispatched, so no
output falls between phases unscored. Playout starts at max(receipt time, previous queued end). Interruption cancels all
queued output after receipt. This local estimate is not remote playback proof.
Malformed transport, disconnects, or input pacing >250ms late invalidate the run.
Private recording/human labels cannot make identical audio distinguishable; use
contextual evidence when authoring scenarios. Details: [MEASUREMENT.md](MEASUREMENT.md).

## Plain WebSocket protocol v1

All messages are JSON text; both directions use mono PCM16LE at 16000 Hz.
Harness sends `{"type":"hello","version":1,"format":"pcm_s16le","sampleRate":16000,"channels":1}`.
Peer replies with the same fields and `"type":"ready"` within five seconds, before
sending audio. Harness then sends `{"type":"input","pcm":"<base64>"}` frames.
Peer sends `{"type":"audio","pcm":"<base64>","sampleRate":16000}` or
`{"type":"interruption"}`. PCM must be nonempty canonical base64 of whole samples.
Duplicate readiness, unknown messages, or format changes invalidate the run.
Keep the socket open through the scenario; the harness closes it when done.

## Licenses and fixture credits

Code is MIT. The original generated four-note tone loop is CC0-1.0; rebuild it
with `examples/generate.ts` (16kHz mono, four seconds). The transfer scenario uses
[Asterisk Core Sounds](https://downloads.asterisk.org/pub/telephony/sounds/)
recordings by Allison Smith, © 2003–2010, with financial contributions by Digium.
The [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) clips in
`fixtures/asterisk/` are resampled adaptations (the transfer pair is also zero-padded) under that same
license, **not MIT**. The same voice asks you to hold, then says “Hello” after
a pause. This stages a pickup; it does not establish that any speaker is live.
