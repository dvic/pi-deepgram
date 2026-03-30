import type { ExtensionAPI, ExtensionContext } from "@mariozechner/pi-coding-agent";
import { type KeyId } from "@mariozechner/pi-tui";
import { listAudioDevicesQuiet } from "./pipewire.js";
import { loadConfig } from "./config.js";
import { DictationController } from "./controller.js";

export default function deepgramExtension(pi: ExtensionAPI): void {
  const apiKey = process.env.DEEPGRAM_API_KEY?.trim();
  if (!apiKey) {
    console.warn("pi-deepgram: DEEPGRAM_API_KEY not set; extension disabled");
    return;
  }

  const config = loadConfig();
  const controller = new DictationController(config, apiKey);
  let detachTerminalInput: (() => void) | undefined;

  const attachTerminalInput = (ctx: ExtensionContext) => {
    detachTerminalInput?.();
    detachTerminalInput = ctx.ui.onTerminalInput((data) => controller.handleTerminalInput(data));
  };

  pi.registerShortcut(config.toggleShortcut as KeyId, {
    description: "Toggle Deepgram dictation",
    handler: async (ctx) => {
      await controller.toggle(ctx);
    }
  });

  pi.registerCommand("voice-check", {
    description: "Show Deepgram dictation config and microphone devices",
    handler: async (_args, ctx) => {
      const ducking = await controller.getDuckingDiagnostics();
      const lines = [
        "pi-deepgram check",
        "",
        "auth",
        "  DEEPGRAM_API_KEY: set",
        "",
        "commands",
        "  /voice-check",
        "",
        "shortcuts",
        `  toggle: ${config.toggleShortcut}`,
        "",
        "state",
        `  active: ${controller.isActive()}`,
        "  escapeStopsVoice: true",
        "  escapeAbortsPiSessionWhileRecording: false",
        `  currentSinkVolume: ${ducking.currentSinkVolume?.toFixed(2) ?? "unknown"}`,
        `  savedSinkVolume: ${ducking.savedSinkVolume?.toFixed(2) ?? "none"}`,
        `  lastDuckingEvent: ${ducking.lastDuckingEvent ?? "none"}`,
        "",
        "capture",
        "  backend: ffmpeg (pulse on PipeWire)",
        "  ducking: enabled (0.5x, floor 0.30)",
        "",
        "deepgram",
        `  model: ${config.model}`,
        `  language: ${config.language ?? "auto"}`,
        "  encoding: linear16",
        `  sampleRate: ${config.microphone.sampleRate}`,
        `  channels: ${config.microphone.channels}`,
        `  endpointingMs: ${config.endpointingMs}`,
        `  utteranceEndMs: ${config.utteranceEndMs}`,
        `  punctuate: ${String(config.punctuate)}`,
        `  smartFormat: ${String(config.smartFormat)}`,
        `  keepAliveMs: ${config.keepAliveMs}`,
        "",
        "microphone",
        `  sampleRate: ${config.microphone.sampleRate}`,
        `  channels: ${config.microphone.channels}`,
        `  framesPerBuffer: ${config.microphone.framesPerBuffer}`,
        `  device: ${config.microphone.device ?? "default-source"}`
      ];

      try {
        const devices = listAudioDevicesQuiet();
        lines.push("", "devices", `  count: ${devices.length}`);
        for (const device of devices.slice(0, 12)) {
          lines.push(
            `  [${device.id}] ${device.name} • ${device.sampleSpec} • ${device.state}${device.isDefault ? " • default" : ""}`
          );
        }
        if (devices.length > 12) {
          lines.push(`  ... ${devices.length - 12} more`);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        lines.push("", "devices", `  error: ${message}`);
      }

      const report = lines.join("\n");
      if (ctx.hasUI) {
        ctx.ui.notify(report, "info");
      } else {
        console.log(report);
      }
    }
  });

  pi.on("session_start", async (_event, ctx) => {
    attachTerminalInput(ctx);
  });

  pi.on("session_switch", async (_event, ctx) => {
    await controller.shutdown();
    attachTerminalInput(ctx);
  });

  pi.on("session_before_switch", async () => {
    await controller.shutdown();
  });

  pi.on("session_before_fork", async () => {
    await controller.shutdown();
  });

  pi.on("session_shutdown", async () => {
    detachTerminalInput?.();
    detachTerminalInput = undefined;
    await controller.shutdown();
  });
}
