import { useSyncExternalStore } from "react";
import * as SecureStore from "expo-secure-store";
import { parseSpeakAlong, type SpeakAlongChoice } from "./lesson-flow";

const SPEAK_ALONG_KEY = "speak-along-choice";
const listeners = new Set<() => void>();
let choice: SpeakAlongChoice | null | undefined;
let initialRead: Promise<void> | undefined;
let pendingWrite = Promise.resolve();

function updateChoice(next: SpeakAlongChoice | null) {
  if (choice === next) return;
  choice = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (choice === undefined && !initialRead) {
    initialRead = SecureStore.getItemAsync(SPEAK_ALONG_KEY).catch(() => null).then((raw) => {
      if (choice === undefined) updateChoice(parseSpeakAlong(raw));
    });
  }
  return () => { listeners.delete(listener); };
}

function getChoice() {
  return choice ?? null;
}

function remember(next: SpeakAlongChoice) {
  updateChoice(next);
  // Persist changes in tap order, even when the learner switches lessons during a write.
  pendingWrite = pendingWrite.then(() => SecureStore.setItemAsync(SPEAK_ALONG_KEY, next)).catch(() => undefined);
}

export function useSpeakAlong() {
  return { choice: useSyncExternalStore(subscribe, getChoice), remember };
}
