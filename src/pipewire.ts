import { spawnSync } from "node:child_process";
import type { MicrophoneConfig } from "./config.js";

export interface AudioDeviceInfo {
  id: number;
  name: string;
  driver: string;
  sampleSpec: string;
  state: string;
  isDefault: boolean;
}

export function getDefaultSourceQuiet(): string | undefined {
  const result = spawnSync("pactl", ["get-default-source"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"]
  });

  if (result.status !== 0) return undefined;
  const source = result.stdout.trim();
  return source.length > 0 ? source : undefined;
}

export function parsePactlSourcesShort(stdout: string, defaultSource?: string): AudioDeviceInfo[] {
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => {
      const [id, name, driver, sampleSpec, state] = line.split("\t");
      return {
        id: Number(id),
        name,
        driver,
        sampleSpec,
        state,
        isDefault: name === defaultSource
      } satisfies AudioDeviceInfo;
    });
}

export function listAudioDevicesQuiet(): AudioDeviceInfo[] {
  const defaultSource = getDefaultSourceQuiet();
  const result = spawnSync("pactl", ["list", "sources", "short"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"]
  });

  if (result.status !== 0) {
    throw new Error(result.error?.message ?? `pactl failed with exit code ${result.status ?? "unknown"}`);
  }

  return parsePactlSourcesShort(result.stdout, defaultSource);
}

export function resolveCaptureSourceName(config: MicrophoneConfig): string | undefined {
  if (config.device === undefined) {
    return getDefaultSourceQuiet();
  }

  if (typeof config.device === "number") {
    return listAudioDevicesQuiet().find((device) => device.id === config.device)?.name;
  }

  const trimmed = config.device.trim();
  if (trimmed.length === 0) {
    return getDefaultSourceQuiet();
  }

  if (/^\d+$/.test(trimmed)) {
    const id = Number(trimmed);
    return listAudioDevicesQuiet().find((device) => device.id === id)?.name;
  }

  return trimmed;
}

export function buildFfmpegArgs(config: MicrophoneConfig, source = resolveCaptureSourceName(config)): string[] {
  const inputSource = source && source.length > 0 ? source : "default";

  return [
    "-f",
    "pulse",
    "-i",
    inputSource,
    "-ac",
    String(config.channels),
    "-ar",
    String(config.sampleRate),
    "-sample_fmt",
    "s16",
    "-f",
    "s16le",
    "-loglevel",
    "error",
    "pipe:1"
  ];
}
