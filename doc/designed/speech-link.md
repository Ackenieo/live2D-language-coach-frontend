# Speech Link Plan - Frontend

> Goal: define the frontend side of the realtime speech link, including WebSocket receive flow, WebAudio playback, lip-frame generation, Live2D parameter mapping, and interrupt cleanup.

## 1. Positioning

`speech-link` is the frontend runtime layer that connects realtime AI audio to Live2D motion.

The frontend owns:

- receiving backend WebSocket audio and subtitle messages
- playing AI audio with WebAudio
- generating A/I/U/E/O lip frames from audio energy and subtitle text
- binding lip frames to the actual WebAudio playback timeline
- writing mouth parameters directly into the Live2D runtime
- clearing playback and mouth state on interrupt, stop, or disconnect

The frontend does not own:

- connecting directly to Bailian
- asking the main model for lip-sync JSON
- doing heavy ASR or forced alignment in v1

## 2. Current Gap

Current implementation is a useful starting point, but it is not precise enough for viseme sync:

- `CallPage.tsx` stores `mouthOpen` in React state.
- `useAudioCapture.ts` calculates one volume value per received audio chunk.
- `Live2DStage.tsx` applies mouth movement through a React prop.
- `live2dEngine.ts` only exposes `setMouthOpen`, which writes `ParamMouthOpenY`.

The planned implementation should move high-frequency mouth updates out of React state and into a playback-clock-driven loop.

## 3. WebSocket Inputs

Audio:

- backend sends AI audio as WebSocket `ArrayBuffer`
- format: PCM Int16
- sample rate: 24000 Hz
- channels: 1

Subtitle JSON:

```json
{ "type": "ai_subtitle", "responseId": "response-xxx", "text": "Certainly" }
{ "type": "ai_subtitle_complete", "responseId": "response-xxx", "text": "Certainly. Do you have a reservation?" }
```

If `responseId` is missing, the frontend should still work by using the current active assistant response.

## 4. Core Synchronization Rule

Mouth movement must follow WebAudio playback time.

Do:

```text
audio chunk received
  -> decode PCM to Float32Array
  -> enqueue audio into WebAudio
  -> record scheduledStartTime
  -> generate lip frames relative to chunk start
  -> convert frames to absolute playback time
  -> requestAnimationFrame reads AudioContext.currentTime
  -> write current frame to Live2D parameters
```

Do not:

- move the mouth when the WebSocket audio packet arrives
- use React state for per-frame mouth animation
- wait for final transcript before playing audio
- rewrite lip frames that have already been played

This keeps the mouth aligned with the sound the user actually hears, even when network packets arrive early or the playback queue has buffered audio.

## 5. Data Types

Recommended types:

```ts
export type Viseme = 'sil' | 'A' | 'I' | 'U' | 'E' | 'O';

export type LipParams = Partial<Record<
  | 'ParamMouthOpenY'
  | 'ParamJawOpen'
  | 'ParamMouthForm'
  | 'ParamMouthpucker'
  | 'ParamMouthShrug',
  number
>>;

export type LipFrame = {
  timeSec: number;
  viseme: Viseme;
  envelope: number;
  params: LipParams;
};

export type ScheduledAudioChunk = {
  responseId?: string;
  startTimeSec: number;
  durationSec: number;
  frames: LipFrame[];
};
```

`timeSec` should be absolute `AudioContext.currentTime`, not relative wall-clock time.

## 6. Lip Frame Generation

### Audio Energy

For each audio chunk:

- split PCM into 10 ms windows
- calculate RMS for each window
- normalize RMS into `envelope` from `0` to `1`
- apply a noise gate for silence
- use fast attack and slower release to avoid jitter

Audio energy controls how open the mouth is.

### Text Viseme Guess

Subtitle text is used to choose A/I/U/E/O shapes:

- `A`: wide open vowels such as "a", "ah"
- `I`: narrow smile vowels such as "ee", "i", "y"
- `U`: rounded small vowels such as "u", "oo", "you"
- `E`: mid-front vowels such as "e", "eh", "ai"
- `O`: rounded open vowels such as "o", "oh", "aw"
- `sil`: silence, punctuation pause, or low audio energy

If text is late or missing, voiced frames can fall back to `A` or the previous non-silent viseme. Late subtitle data may update only future frames that have not played yet.

## 7. Yumi Live2D Parameter Mapping

The Yumi model provides mouth parameters beyond simple open/close:

- `ParamMouthOpenY`
- `ParamJawOpen`
- `ParamMouthForm`
- `ParamMouthpucker`
- `ParamMouthShrug`
- `ParamMouthX`

Recommended v1 shapes:

```ts
const VISEME_SHAPES = {
  sil: {
    ParamMouthOpenY: 0,
    ParamJawOpen: 0,
    ParamMouthForm: 0,
    ParamMouthpucker: 0,
    ParamMouthShrug: 0,
  },
  A: {
    ParamMouthOpenY: 1.0,
    ParamJawOpen: 0.9,
    ParamMouthForm: 0,
    ParamMouthpucker: 0,
    ParamMouthShrug: 0,
  },
  I: {
    ParamMouthOpenY: 0.35,
    ParamJawOpen: 0.15,
    ParamMouthForm: 1.0,
    ParamMouthpucker: -0.3,
    ParamMouthShrug: 0,
  },
  U: {
    ParamMouthOpenY: 0.35,
    ParamJawOpen: 0.25,
    ParamMouthForm: -0.2,
    ParamMouthpucker: 1.0,
    ParamMouthShrug: 0.2,
  },
  E: {
    ParamMouthOpenY: 0.55,
    ParamJawOpen: 0.35,
    ParamMouthForm: 0.7,
    ParamMouthpucker: -0.2,
    ParamMouthShrug: 0,
  },
  O: {
    ParamMouthOpenY: 0.75,
    ParamJawOpen: 0.55,
    ParamMouthForm: -0.2,
    ParamMouthpucker: 0.85,
    ParamMouthShrug: 0,
  },
} satisfies Record<Viseme, LipParams>;
```

Final parameter values should be multiplied by the audio `envelope`, then smoothed before being written to the model.

## 8. Planned Frontend Modules

### `lipSync`

Responsibilities:

- generate energy frames from PCM
- infer A/I/U/E/O from subtitle text
- combine viseme shape and energy envelope
- update future frames when subtitle text arrives late

### `audioPlayback`

Responsibilities:

- own the output `AudioContext`
- queue PCM chunks
- schedule chunks with stable `scheduledStartTime`
- expose `currentTime`
- stop and clear queue on interrupt

### `setLipFrame`

Responsibilities:

- live in `live2dEngine.ts`
- write multiple mouth parameters in one call
- clamp values to safe ranges
- avoid React state for high-frequency updates

### `speechLink`

Responsibilities:

- integrate WebSocket audio, subtitle text, playback queue, and lip-sync state
- start one `requestAnimationFrame` loop while audio is active
- stop loop when queue is empty
- reset mouth parameters to `sil` on cleanup

## 9. Interrupt and Cleanup Rules

On user interruption, call stop, disconnect, or session end:

- stop current WebAudio source
- clear queued audio chunks
- clear queued lip frames
- increment playback generation so old callbacks are ignored
- immediately write `sil` mouth parameters
- stop the animation loop if no audio is active

This prevents old AI audio and old mouth frames from leaking into the next turn.

## 10. Acceptance Criteria

- AI audio starts quickly and remains binary over WebSocket.
- Mouth opening follows the actual audio playback energy.
- A/I/U/E/O shapes are driven by subtitle prediction where available.
- Mouth movement uses `AudioContext.currentTime`, not packet receive time.
- React does not re-render per mouth frame.
- Stop, interrupt, and disconnect reset mouth state immediately.
- The feature still works when subtitle metadata such as `responseId` is absent.

## 11. Future Upgrade Path

If the backend later receives true phoneme or viseme marks from a TTS provider, frontend `speech-link` should accept optional `lip_sync` events:

```json
{
  "type": "lip_sync",
  "responseId": "response-xxx",
  "frames": [
    { "tMs": 0, "viseme": "A", "mouthOpen": 0.4 },
    { "tMs": 32, "viseme": "O", "mouthOpen": 0.7 }
  ]
}
```

Those frames should override only future, unplayed predicted frames. The audio playback clock remains the single source of truth for timing.

