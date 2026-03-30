import test from "node:test";
import assert from "node:assert/strict";

import {
  appendCommittedTranscript,
  composeEditorText,
  createTranscriptState,
  reduceTranscriptEvent
} from "../src/transcript.js";

test("appendCommittedTranscript inserts spaces between sentence chunks", () => {
  let text = "";
  text = appendCommittedTranscript(text, "hello world");
  text = appendCommittedTranscript(text, "this is pi");

  assert.equal(text, "hello world this is pi");
});

test("appendCommittedTranscript avoids double spaces around punctuation", () => {
  let text = "hello";
  text = appendCommittedTranscript(text, ", world");
  text = appendCommittedTranscript(text, "!");

  assert.equal(text, "hello, world!");
});

test("composeEditorText appends dictated text to existing editor text sanely", () => {
  assert.equal(composeEditorText("Fix this", "hello world"), "Fix this hello world");
  assert.equal(composeEditorText("Fix this ", "hello world"), "Fix this hello world");
  assert.equal(composeEditorText("", "hello world"), "hello world");
});

test("reduceTranscriptEvent tracks interim and final transcript state", () => {
  let state = createTranscriptState();

  state = reduceTranscriptEvent(state, {
    type: "results",
    transcript: "hello",
    isFinal: false,
    speechFinal: false
  });

  assert.equal(state.interim, "hello");
  assert.equal(state.committed, "");

  state = reduceTranscriptEvent(state, {
    type: "results",
    transcript: "hello world",
    isFinal: true,
    speechFinal: true
  });

  assert.equal(state.interim, "");
  assert.equal(state.committed, "hello world");
});

test("reduceTranscriptEvent keeps committed text on utterance end", () => {
  const state = reduceTranscriptEvent(
    {
      committed: "already final",
      interim: "still changing"
    },
    { type: "utterance_end" }
  );

  assert.equal(state.committed, "already final");
  assert.equal(state.interim, "still changing");
});
