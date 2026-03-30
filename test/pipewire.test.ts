import test from "node:test";
import assert from "node:assert/strict";

import { buildFfmpegArgs, parsePactlSourcesShort, resolveCaptureSourceName } from "../src/pipewire.js";

test("buildFfmpegArgs produces raw mono PCM args for Deepgram", () => {
  const args = buildFfmpegArgs(
    {
      sampleRate: 16000,
      channels: 1,
      framesPerBuffer: 1600
    },
    "default"
  );

  assert.deepEqual(args, [
    "-f",
    "pulse",
    "-i",
    "default",
    "-ac",
    "1",
    "-ar",
    "16000",
    "-sample_fmt",
    "s16",
    "-f",
    "s16le",
    "-loglevel",
    "error",
    "pipe:1"
  ]);
});

test("buildFfmpegArgs includes source name when configured", () => {
  const args = buildFfmpegArgs(
    {
      sampleRate: 16000,
      channels: 1,
      framesPerBuffer: 1600,
      device: "alsa_input.usb-headset.mono-fallback"
    },
    "alsa_input.usb-headset.mono-fallback"
  );

  assert.equal(args[3], "alsa_input.usb-headset.mono-fallback");
});

test("resolveCaptureSourceName accepts explicit source names", () => {
  const source = resolveCaptureSourceName({
    sampleRate: 16000,
    channels: 1,
    framesPerBuffer: 1600,
    device: "alsa_input.usb-headset.mono-fallback"
  });

  assert.equal(source, "alsa_input.usb-headset.mono-fallback");
});

test("parsePactlSourcesShort marks the default source", () => {
  const devices = parsePactlSourcesShort(
    [
      "53\talsa_output.usb-headset.monitor\tPipeWire\ts16le 2ch 48000Hz\tSUSPENDED",
      "54\talsa_input.usb-headset.mono-fallback\tPipeWire\ts16le 1ch 48000Hz\tRUNNING"
    ].join("\n"),
    "alsa_input.usb-headset.mono-fallback"
  );

  assert.equal(devices.length, 2);
  assert.equal(devices[1]?.isDefault, true);
  assert.equal(devices[1]?.id, 54);
  assert.equal(devices[1]?.name, "alsa_input.usb-headset.mono-fallback");
});
