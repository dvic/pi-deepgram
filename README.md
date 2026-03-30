# pi-deepgram

Realtime Deepgram dictation extension for pi.

## Requirements

- `DEEPGRAM_API_KEY` must be set
- Linux microphone access

If `DEEPGRAM_API_KEY` is missing, the extension registers nothing.

## Install

```bash
pi install /absolute/path/to/pi-deepgram
```

Or load it directly while developing:

```bash
pi -e /absolute/path/to/pi-deepgram
```

## Usage

- `f8` toggles dictation on/off
- while dictating, `Escape` stops dictation and is consumed by the extension
- `Escape` does **not** abort the pi session while dictation is active
- while dictating, default audio sink volume is ducked to 50% with a 0.30 floor, then restored on stop

Current capture backend:

- `ffmpeg -f pulse` on PipeWire/Pulse compatibility

Debug command:

- `/voice-check` prints effective auth/config, shortcut config, microphone settings, and visible microphone devices
- non-interactive check: `pi -p -e . /voice-check`

## Config

Config file locations:

- `~/.pi/agent/pi-deepgram.json`
- `.pi/pi-deepgram.json`

Project config overrides global config.

Example:

```json
{
  "toggleShortcut": "f8",
  "model": "nova-3",
  "language": "en",
  "endpointingMs": 300,
  "utteranceEndMs": 1000,
  "punctuate": true,
  "smartFormat": true,
  "keepAliveMs": 5000,
  "microphone": {
    "sampleRate": 16000,
    "channels": 1,
    "framesPerBuffer": 1600
  }
}
```

`microphone.device` can be a PipeWire source id or source name. If omitted, the current default source from `pactl get-default-source` is used.

Env overrides:

- `PI_DEEPGRAM_TOGGLE_SHORTCUT`
- `PI_DEEPGRAM_MODEL`
- `PI_DEEPGRAM_LANGUAGE`
- `PI_DEEPGRAM_ENDPOINTING_MS`
- `PI_DEEPGRAM_UTTERANCE_END_MS`
- `PI_DEEPGRAM_PUNCTUATE`
- `PI_DEEPGRAM_SMART_FORMAT`
- `PI_DEEPGRAM_KEEP_ALIVE_MS`
- `PI_DEEPGRAM_SAMPLE_RATE`
- `PI_DEEPGRAM_CHANNELS`
- `PI_DEEPGRAM_FRAMES_PER_BUFFER`
- `PI_DEEPGRAM_MIC_DEVICE`
