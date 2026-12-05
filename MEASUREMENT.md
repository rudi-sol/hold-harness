# Reading a hold-harness verdict

A passing transfer means the peer returned digital silence while it was on
hold and started a new run of nonzero audio in time for pickup. A single
click can pass the pickup test. This is a check on audio timing, not on
whether the agent understood or said anything.

## Read one run

- **Quiet phases** (music, recording, silence): any nonzero output sample
  overlapping the phase fails it. All-zero packets are fine.
- **Pickup** (human followed by after_human): a run must start at or after
  the start of the human clip and strictly before the end of after_human.
  Answering over the human is allowed. Sound already playing at pickup is
  not a new reply. Packet boundaries do not restart a run: it takes at
  least 20 ms without active samples to separate two runs.
- **Timing:** latency is measured from the *start* of the human clip, not
  from its last word. For a human clip starting at 1000 ms with an answer
  deadline of 2500 ms, an onset at 1100 ms qualifies (100 ms latency);
  one at 2500 ms does not.
- **Setup:** an optional first setup phase observes greetings without
  scoring them. Output received during connection is queued at time zero.
  If it spills into a quiet phase, that overlap counts.

Under the reported policy, `digital-nonzero-v1`, `outputMs` includes
zero padding; `activeMs` counts only nonzero samples. A peer streaming
zeros throughout hold can therefore have positive outputMs and still pass.

## Where not to trust the verdict

- Comfort noise fails quiet even if nobody spoke. A click or unrelated
  tone can satisfy pickup even if nobody answered. The threshold is digital
  zero, not a model of hearing.
- Playout is estimated locally. A packet starts at receipt or when the
  previous queued packet ends, whichever comes later. An interruption
  discards queued sound from its receipt time onward. Neither packet receipt
  nor this queue tells us what a remote caller actually heard.
- Phase edges are local dispatch times. Sound that a peer sent before pickup
  can sit in the playout queue and be scored as starting after it; a reply
  timed after pickup is not proof the peer was answering the pickup.
- Scenario labels are not audible evidence. If a recording and a live
  pickup both begin with the same “Hello”, the peer cannot distinguish them
  by that prefix. Give it a distinguishable cue before expecting a decision.
  The built-in responding peer uses timing; its pass tests the harness,
  not speech recognition.

Exit 1 means a scored behavior failed. Exit 2 is not evidence of a bad
agent: it also covers invalid inputs, transport or pacing errors, and
observation-only scenarios with no scored obligation.
