import test from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_CONFIG, mergeConfig, resolveShortcutConfig } from "../src/config.js";

test("resolveShortcutConfig applies env overrides on top of file config", () => {
  const merged = resolveShortcutConfig(
    {
      toggleShortcut: "ctrl+alt+g"
    },
    {
      PI_DEEPGRAM_TOGGLE_SHORTCUT: "f8"
    }
  );

  assert.equal(merged.toggleShortcut, "f8");
});

test("default shortcut uses f8", () => {
  assert.equal(DEFAULT_CONFIG.toggleShortcut, "f8");
});

test("mergeConfig keeps defaults and overlays partial config", () => {
  const merged = mergeConfig({
    language: "nl",
    endpointingMs: 450,
    microphone: {
      device: "Yeti"
    }
  });

  assert.equal(merged.toggleShortcut, DEFAULT_CONFIG.toggleShortcut);
  assert.equal(merged.language, "nl");
  assert.equal(merged.endpointingMs, 450);
  assert.equal(merged.microphone.device, "Yeti");
  assert.equal(merged.microphone.sampleRate, DEFAULT_CONFIG.microphone.sampleRate);
});

test("mergeConfig ignores undefined overrides so defaults stay valid", () => {
  const merged = mergeConfig({
    toggleShortcut: undefined,
    microphone: {
      sampleRate: undefined
    }
  });

  assert.equal(merged.toggleShortcut, DEFAULT_CONFIG.toggleShortcut);
  assert.equal(merged.microphone.sampleRate, DEFAULT_CONFIG.microphone.sampleRate);
});
