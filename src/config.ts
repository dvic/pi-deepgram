import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { getAgentDir } from "@mariozechner/pi-coding-agent";

export interface MicrophoneConfig {
  sampleRate: number;
  channels: number;
  framesPerBuffer: number;
  device?: number | string;
}

export interface DictationConfig {
  toggleShortcut: string;
  model: string;
  language?: string;
  endpointingMs: number;
  utteranceEndMs: number;
  punctuate: boolean;
  smartFormat: boolean;
  keepAliveMs: number;
  microphone: MicrophoneConfig;
}

export interface PartialDictationConfig {
  toggleShortcut?: string;
  model?: string;
  language?: string;
  endpointingMs?: number;
  utteranceEndMs?: number;
  punctuate?: boolean;
  smartFormat?: boolean;
  keepAliveMs?: number;
  microphone?: Partial<MicrophoneConfig>;
}

export const DEFAULT_CONFIG: DictationConfig = {
  toggleShortcut: "f8",
  model: "nova-3",
  language: undefined,
  endpointingMs: 300,
  utteranceEndMs: 1000,
  punctuate: true,
  smartFormat: true,
  keepAliveMs: 5000,
  microphone: {
    sampleRate: 16000,
    channels: 1,
    framesPerBuffer: 1600
  }
};

function readConfigFile(path: string): PartialDictationConfig {
  if (!existsSync(path)) return {};

  const raw = readFileSync(path, "utf8");
  const parsed = JSON.parse(raw) as PartialDictationConfig;
  return parsed ?? {};
}

function parseNumber(value: string | undefined): number | undefined {
  if (!value?.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function parseBoolean(value: string | undefined): boolean | undefined {
  if (!value?.trim()) return undefined;
  if (value === "true") return true;
  if (value === "false") return false;
  return undefined;
}

function parseDevice(value: string | undefined): number | string | undefined {
  if (!value?.trim()) return undefined;
  const numeric = parseNumber(value);
  return numeric ?? value;
}

export function resolveShortcutConfig(
  fileConfig: PartialDictationConfig,
  env: NodeJS.ProcessEnv = process.env
): PartialDictationConfig {
  return {
    ...fileConfig,
    toggleShortcut: env.PI_DEEPGRAM_TOGGLE_SHORTCUT ?? fileConfig.toggleShortcut
  };
}

function applyEnvOverrides(
  fileConfig: PartialDictationConfig,
  env: NodeJS.ProcessEnv = process.env
): PartialDictationConfig {
  const shortcutConfig = resolveShortcutConfig(fileConfig, env);

  return {
    ...shortcutConfig,
    model: env.PI_DEEPGRAM_MODEL ?? shortcutConfig.model,
    language: env.PI_DEEPGRAM_LANGUAGE ?? shortcutConfig.language,
    endpointingMs: parseNumber(env.PI_DEEPGRAM_ENDPOINTING_MS) ?? shortcutConfig.endpointingMs,
    utteranceEndMs: parseNumber(env.PI_DEEPGRAM_UTTERANCE_END_MS) ?? shortcutConfig.utteranceEndMs,
    punctuate: parseBoolean(env.PI_DEEPGRAM_PUNCTUATE) ?? shortcutConfig.punctuate,
    smartFormat: parseBoolean(env.PI_DEEPGRAM_SMART_FORMAT) ?? shortcutConfig.smartFormat,
    keepAliveMs: parseNumber(env.PI_DEEPGRAM_KEEP_ALIVE_MS) ?? shortcutConfig.keepAliveMs,
    microphone: {
      ...shortcutConfig.microphone,
      sampleRate: parseNumber(env.PI_DEEPGRAM_SAMPLE_RATE) ?? shortcutConfig.microphone?.sampleRate,
      channels: parseNumber(env.PI_DEEPGRAM_CHANNELS) ?? shortcutConfig.microphone?.channels,
      framesPerBuffer:
        parseNumber(env.PI_DEEPGRAM_FRAMES_PER_BUFFER) ?? shortcutConfig.microphone?.framesPerBuffer,
      device: parseDevice(env.PI_DEEPGRAM_MIC_DEVICE) ?? shortcutConfig.microphone?.device
    }
  };
}

export function mergeConfig(config: PartialDictationConfig = {}): DictationConfig {
  return {
    toggleShortcut: config.toggleShortcut ?? DEFAULT_CONFIG.toggleShortcut,
    model: config.model ?? DEFAULT_CONFIG.model,
    language: config.language ?? DEFAULT_CONFIG.language,
    endpointingMs: config.endpointingMs ?? DEFAULT_CONFIG.endpointingMs,
    utteranceEndMs: config.utteranceEndMs ?? DEFAULT_CONFIG.utteranceEndMs,
    punctuate: config.punctuate ?? DEFAULT_CONFIG.punctuate,
    smartFormat: config.smartFormat ?? DEFAULT_CONFIG.smartFormat,
    keepAliveMs: config.keepAliveMs ?? DEFAULT_CONFIG.keepAliveMs,
    microphone: {
      sampleRate: config.microphone?.sampleRate ?? DEFAULT_CONFIG.microphone.sampleRate,
      channels: config.microphone?.channels ?? DEFAULT_CONFIG.microphone.channels,
      framesPerBuffer: config.microphone?.framesPerBuffer ?? DEFAULT_CONFIG.microphone.framesPerBuffer,
      device: config.microphone?.device ?? DEFAULT_CONFIG.microphone.device
    }
  };
}

export function loadConfig(
  cwd: string = process.cwd(),
  env: NodeJS.ProcessEnv = process.env,
  agentDir: string = getAgentDir()
): DictationConfig {
  const globalConfig = readConfigFile(join(agentDir, "pi-deepgram.json"));
  const projectConfig = readConfigFile(join(cwd, ".pi", "pi-deepgram.json"));

  const mergedFiles: PartialDictationConfig = {
    ...globalConfig,
    ...projectConfig,
    microphone: {
      ...globalConfig.microphone,
      ...projectConfig.microphone
    }
  };

  return mergeConfig(applyEnvOverrides(mergedFiles, env));
}
