import { execFile, spawn, type ChildProcessByStdio } from "node:child_process";
import type { Readable } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import { DeepgramClient } from "@deepgram/sdk";
import type { ExtensionContext } from "@mariozechner/pi-coding-agent";
import { matchesKey, type KeyId } from "@mariozechner/pi-tui";
import type { DictationConfig } from "./config.js";
import { buildFfmpegArgs, resolveCaptureSourceName } from "./pipewire.js";
import {
  buildLiveTranscript,
  composeEditorText,
  createTranscriptState,
  reduceTranscriptEvent,
  type TranscriptState
} from "./transcript.js";

interface DeepgramConnection {
  on(event: "open", callback: () => void): void;
  on(event: "message", callback: (message: DeepgramMessage) => void): void;
  on(event: "close", callback: () => void): void;
  on(event: "error", callback: (error: Error) => void): void;
  connect(): DeepgramConnection;
  waitForOpen(): Promise<unknown>;
  sendMedia(message: Buffer): void;
  sendKeepAlive(message: { type: "KeepAlive" }): void;
  sendFinalize(message: { type: "Finalize" }): void;
  close(): void;
}

type DeepgramMessage =
  | {
      type: "Results";
      start?: number;
      duration?: number;
      is_final?: boolean;
      speech_final?: boolean;
      channel?: {
        alternatives?: Array<{
          transcript?: string;
        }>;
      };
    }
  | {
      type: "UtteranceEnd";
    }
  | {
      type?: string;
    };

type CaptureProcess = ChildProcessByStdio<null, Readable, Readable>;

interface ActiveDictation {
  ctx: ExtensionContext;
  baseText: string;
  transcript: TranscriptState;
  connection: DeepgramConnection;
  captureProcess?: CaptureProcess;
  captureTarget?: string;
  keepAliveTimer?: NodeJS.Timeout;
  stopping: boolean;
  stopPromise?: Promise<void>;
  seenFinals: Set<string>;
  lastRenderedText: string;
  captureStderr: string;
  savedSinkVolume?: number;
}

interface DuckingDiagnostics {
  currentSinkVolume?: number;
  savedSinkVolume?: number;
  lastDuckingEvent?: string;
}

const STATUS_KEY = "pi-deepgram";
const FINALIZE_WAIT_MS = 500;
const MAX_CAPTURE_STDERR = 4000;
const DUCK_FACTOR = 0.5;
const DUCK_FLOOR = 0.3;

export class DictationController {
  private active?: ActiveDictation;
  private lastDuckingEvent?: string;

  constructor(
    private readonly config: DictationConfig,
    private readonly apiKey: string
  ) {}

  async toggle(ctx: ExtensionContext): Promise<void> {
    if (this.active) {
      await this.stop(this.active, { commit: true });
      ctx.ui.notify("Deepgram dictation off", "info");
      return;
    }

    await this.start(ctx);
    if (this.active) {
      ctx.ui.notify(`Deepgram dictation on (Esc or ${this.config.toggleShortcut} to stop)`, "info");
    }
  }

  async stopCurrent(): Promise<boolean> {
    if (!this.active) return false;
    await this.stop(this.active, { commit: true });
    return true;
  }

  isActive(): boolean {
    return this.active !== undefined;
  }

  async getDuckingDiagnostics(): Promise<DuckingDiagnostics> {
    return {
      currentSinkVolume: await getDefaultSinkVolume().catch(() => undefined),
      savedSinkVolume: this.active?.savedSinkVolume,
      lastDuckingEvent: this.lastDuckingEvent
    };
  }

  handleTerminalInput(data: string): { consume?: boolean; data?: string } | undefined {
    const active = this.active;
    if (!active) return undefined;

    if (matchesKey(data, "escape" as KeyId)) {
      void this.stop(active, { commit: true });
      return { consume: true };
    }

    return undefined;
  }

  async shutdown(): Promise<void> {
    if (!this.active) return;
    await this.stop(this.active, { commit: true });
  }

  private async start(ctx: ExtensionContext): Promise<void> {
    const connection = (await this.createConnection()) as DeepgramConnection;
    const active: ActiveDictation = {
      ctx,
      baseText: ctx.ui.getEditorText(),
      transcript: createTranscriptState(),
      connection,
      stopping: false,
      seenFinals: new Set<string>(),
      lastRenderedText: ctx.ui.getEditorText(),
      captureStderr: ""
    };

    this.active = active;
    this.setStatus(active);

    connection.on("message", (message) => {
      this.onMessage(active, message);
    });
    connection.on("error", (error) => {
      void this.fail(active, error);
    });
    connection.on("close", () => {
      if (!active.stopping) {
        void this.fail(active, new Error("Deepgram connection closed"));
      }
    });

    try {
      connection.connect();
      await connection.waitForOpen();
      await this.duckAudio(active);
      this.startCapture(active);
      active.keepAliveTimer = setInterval(() => {
        try {
          active.connection.sendKeepAlive({ type: "KeepAlive" });
        } catch {
          // Ignore keep-alive errors during shutdown/races.
        }
      }, this.config.keepAliveMs);
    } catch (error) {
      await this.fail(active, toError(error));
    }
  }

  private async createConnection(): Promise<DeepgramConnection> {
    const client = new DeepgramClient({ apiKey: this.apiKey });

    return (await client.listen.v1.connect({
      model: this.config.model,
      language: this.config.language,
      encoding: "linear16",
      sample_rate: this.config.microphone.sampleRate,
      channels: this.config.microphone.channels,
      interim_results: true,
      endpointing: this.config.endpointingMs,
      utterance_end_ms: this.config.utteranceEndMs,
      punctuate: this.config.punctuate,
      smart_format: this.config.smartFormat
    } as never)) as DeepgramConnection;
  }

  private startCapture(active: ActiveDictation): void {
    const target = resolveCaptureSourceName(this.config.microphone);
    const args = buildFfmpegArgs(this.config.microphone, target);
    const captureProcess = spawn("ffmpeg", args, {
      stdio: ["ignore", "pipe", "pipe"]
    });

    active.captureProcess = captureProcess;
    active.captureTarget = target;

    captureProcess.stdout.on("data", (chunk: Buffer) => {
      if (active.stopping) return;

      try {
        active.connection.sendMedia(chunk);
      } catch (error) {
        void this.fail(active, toError(error));
      }
    });

    captureProcess.stderr.on("data", (chunk: Buffer) => {
      active.captureStderr = (active.captureStderr + chunk.toString("utf8")).slice(-MAX_CAPTURE_STDERR);
    });

    captureProcess.on("error", (error) => {
      void this.fail(active, error);
    });

    captureProcess.on("exit", (code, signal) => {
      if (active.stopping) return;
      const suffix = active.captureStderr.trim() ? `: ${active.captureStderr.trim()}` : "";
      const reason = signal ? `signal ${signal}` : `exit code ${code ?? "unknown"}`;
      void this.fail(active, new Error(`ffmpeg capture stopped unexpectedly (${reason})${suffix}`));
    });
  }

  private onMessage(active: ActiveDictation, message: DeepgramMessage): void {
    if (this.active !== active || active.stopping) return;

    if (isUtteranceEndMessage(message)) {
      active.transcript = reduceTranscriptEvent(active.transcript, { type: "utterance_end" });
      this.render(active);
      return;
    }

    if (!isResultsMessage(message)) return;

    const transcript = message.channel?.alternatives?.[0]?.transcript?.trim() ?? "";
    const eventKey = `${message.start ?? 0}:${message.duration ?? 0}:${transcript}`;

    if (message.is_final && active.seenFinals.has(eventKey)) {
      return;
    }

    if (message.is_final) {
      active.seenFinals.add(eventKey);
    }

    active.transcript = reduceTranscriptEvent(active.transcript, {
      type: "results",
      transcript,
      isFinal: message.is_final === true,
      speechFinal: message.speech_final === true
    });
    this.render(active);
  }

  private render(active: ActiveDictation): void {
    const dictatedText = buildLiveTranscript(active.transcript);
    const nextEditorText = composeEditorText(active.baseText, dictatedText);
    if (nextEditorText === active.lastRenderedText) return;

    active.ctx.ui.setEditorText(nextEditorText);
    active.lastRenderedText = nextEditorText;
    this.setStatus(active);
  }

  private setStatus(active: ActiveDictation): void {
    const live = active.transcript.interim.trim() ? " …" : "";
    active.ctx.ui.setStatus(STATUS_KEY, active.ctx.ui.theme.fg("accent", `🎙 voice${live}`));
  }

  private clearStatus(active: ActiveDictation): void {
    active.ctx.ui.setStatus(STATUS_KEY, undefined);
  }

  private async stop(active: ActiveDictation, options: { commit: boolean }): Promise<void> {
    if (active.stopPromise) {
      await active.stopPromise;
      return;
    }

    active.stopPromise = this.stopInner(active, options);
    await active.stopPromise;
  }

  private async stopInner(active: ActiveDictation, options: { commit: boolean }): Promise<void> {
    if (this.active !== active) return;

    active.stopping = true;
    if (active.keepAliveTimer) {
      clearInterval(active.keepAliveTimer);
      active.keepAliveTimer = undefined;
    }

    if (active.captureProcess && !active.captureProcess.killed) {
      active.captureProcess.kill("SIGTERM");
    }

    try {
      active.connection.sendFinalize({ type: "Finalize" });
      await delay(FINALIZE_WAIT_MS);
    } catch {
      // Ignore finalize races while shutting down.
    }

    try {
      active.connection.close();
    } catch {
      // Ignore close races.
    }

    await this.restoreAudio(active);

    if (options.commit) {
      this.render(active);
    } else {
      active.ctx.ui.setEditorText(active.baseText);
    }

    this.clearStatus(active);
    if (this.active === active) {
      this.active = undefined;
    }
  }

  private async fail(active: ActiveDictation, error: Error): Promise<void> {
    if (this.active !== active) return;

    active.stopping = true;
    if (active.keepAliveTimer) {
      clearInterval(active.keepAliveTimer);
      active.keepAliveTimer = undefined;
    }

    if (active.captureProcess && !active.captureProcess.killed) {
      active.captureProcess.kill("SIGTERM");
    }

    try {
      active.connection.close();
    } catch {
      // Ignore close races.
    }

    await this.restoreAudio(active);

    this.clearStatus(active);
    this.active = undefined;
    active.ctx.ui.notify(`Deepgram dictation failed: ${error.message}`, "error");
  }

  private async duckAudio(active: ActiveDictation): Promise<void> {
    try {
      const currentVolume = await getDefaultSinkVolume();
      if (currentVolume === undefined) {
        this.lastDuckingEvent = "duck skipped: could not read current sink volume";
        active.ctx.ui.notify(this.lastDuckingEvent, "warning");
        return;
      }
      active.savedSinkVolume = currentVolume;
      const duckedVolume = Math.max(currentVolume * DUCK_FACTOR, DUCK_FLOOR);
      await setDefaultSinkVolume(duckedVolume);
      this.lastDuckingEvent = `ducked sink volume ${currentVolume.toFixed(2)} -> ${duckedVolume.toFixed(2)}`;
      active.ctx.ui.notify(this.lastDuckingEvent, "info");
    } catch (error) {
      this.lastDuckingEvent = `duck failed: ${toError(error).message}`;
      active.ctx.ui.notify(this.lastDuckingEvent, "warning");
    }
  }

  private async restoreAudio(active: ActiveDictation): Promise<void> {
    const savedVolume = active.savedSinkVolume;
    if (savedVolume === undefined) return;
    active.savedSinkVolume = undefined;

    try {
      await setDefaultSinkVolume(savedVolume);
      this.lastDuckingEvent = `restored sink volume to ${savedVolume.toFixed(2)}`;
      active.ctx.ui.notify(this.lastDuckingEvent, "info");
    } catch (error) {
      this.lastDuckingEvent = `restore failed: ${toError(error).message}`;
      active.ctx.ui.notify(this.lastDuckingEvent, "warning");
    }
  }
}

async function getDefaultSinkVolume(): Promise<number | undefined> {
  const { stdout } = await execFileText("wpctl", ["get-volume", "@DEFAULT_AUDIO_SINK@"]).catch(() => ({ stdout: "" }));
  const match = stdout.match(/([0-9]+(?:\.[0-9]+)?)/);
  if (!match) return undefined;

  const volume = Number(match[1]);
  return Number.isFinite(volume) ? volume : undefined;
}

async function setDefaultSinkVolume(volume: number): Promise<void> {
  await execFileText("wpctl", ["set-volume", "@DEFAULT_AUDIO_SINK@", volume.toFixed(2)]);
}

function execFileText(command: string, args: string[]): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(command, args, { encoding: "utf8" }, (error, stdout, stderr) => {
      if (error) {
        reject(error);
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

function isResultsMessage(
  message: DeepgramMessage
): message is Extract<DeepgramMessage, { type: "Results" }> {
  return message.type === "Results";
}

function isUtteranceEndMessage(
  message: DeepgramMessage
): message is Extract<DeepgramMessage, { type: "UtteranceEnd" }> {
  return message.type === "UtteranceEnd";
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}
