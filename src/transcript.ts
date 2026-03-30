export interface TranscriptState {
  committed: string;
  interim: string;
}

export type TranscriptEvent =
  | {
      type: "results";
      transcript: string;
      isFinal: boolean;
      speechFinal: boolean;
    }
  | {
      type: "utterance_end";
    };

const NO_SPACE_BEFORE = /^[,.;:!?)}\]]/;
const NO_SPACE_AFTER = /[\s([{/\-–—]$/;

function normalizeChunk(text: string): string {
  return text.trim();
}

function joinText(left: string, right: string): string {
  const normalizedRight = normalizeChunk(right);
  if (!left) return normalizedRight;
  if (!normalizedRight) return left;
  if (NO_SPACE_AFTER.test(left) || NO_SPACE_BEFORE.test(normalizedRight)) {
    return `${left}${normalizedRight}`;
  }
  return `${left} ${normalizedRight}`;
}

export function createTranscriptState(): TranscriptState {
  return { committed: "", interim: "" };
}

export function appendCommittedTranscript(existing: string, next: string): string {
  return joinText(existing, next);
}

export function buildLiveTranscript(state: TranscriptState): string {
  return joinText(state.committed, state.interim);
}

export function composeEditorText(baseText: string, dictatedText: string): string {
  if (!dictatedText.trim()) return baseText;
  return joinText(baseText, dictatedText);
}

export function reduceTranscriptEvent(state: TranscriptState, event: TranscriptEvent): TranscriptState {
  if (event.type === "utterance_end") {
    return state;
  }

  if (!event.isFinal) {
    return {
      ...state,
      interim: normalizeChunk(event.transcript)
    };
  }

  return {
    committed: appendCommittedTranscript(state.committed, event.transcript),
    interim: ""
  };
}
