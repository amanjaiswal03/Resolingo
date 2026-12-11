import { defineSecret, defineString } from "firebase-functions/params";

export const REGION = "europe-west1";
export const EXPO_ACCESS_TOKEN = defineSecret("EXPO_ACCESS_TOKEN");
export const DEFAULT_GEMINI_LESSON_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_GEMINI_LOCATION = "eu";
export const GEMINI_LESSON_MODEL = defineString("GEMINI_LESSON_MODEL", {
  default: DEFAULT_GEMINI_LESSON_MODEL,
  description: "Vertex AI Gemini model used for structured lesson generation",
});
export const GEMINI_LOCATION = defineString("GEMINI_LOCATION", {
  default: DEFAULT_GEMINI_LOCATION,
  description: "Vertex AI location. gemini-3.5-flash-lite is not in europe-west1; eu keeps processing in the EU.",
});
/** gemini-3.1-flash-tts-preview is retired on Feb 28, 2027. 3.8 Flash TTS replaces it. */
export const DEFAULT_GEMINI_TTS_MODEL = "gemini-3.8-flash-tts";
/** The global endpoint serves Gemini 3.8 Flash TTS. */
export const DEFAULT_GEMINI_TTS_LOCATION = "global";
export const GEMINI_TTS_MODEL = defineString("GEMINI_TTS_MODEL", {
  default: DEFAULT_GEMINI_TTS_MODEL,
  description: "Vertex speech model. gemini-3.8-flash-tts is the Gemini 3.8 Flash TTS id.",
});
/** Faster, cheaper model for tutor lines in the learner's own language. */
export const DEFAULT_GEMINI_TTS_LITE_MODEL = "gemini-3.8-flash-lite-tts";
export const GEMINI_TTS_LITE_MODEL = defineString("GEMINI_TTS_LITE_MODEL", {
  default: DEFAULT_GEMINI_TTS_LITE_MODEL,
  description: "Vertex speech model for native-language tutor lines and answer feedback. Set to off to use GEMINI_TTS_MODEL for every line.",
});
export const GEMINI_TTS_LOCATION = defineString("GEMINI_TTS_LOCATION", {
  default: DEFAULT_GEMINI_TTS_LOCATION,
  description: "Vertex location for TTS. global serves gemini-3.8-flash-tts.",
});
export const TTS_CONCURRENCY = defineString("TTS_CONCURRENCY", {
  default: "8",
  description: "How many lesson clips render at once per lesson (1-24). Lower it if gemini_tts_fallback logs show 429s.",
});
export const TTS_VOICE_TIER = defineString("TTS_VOICE_TIER", {
  default: "wavenet",
  description: "Cloud TTS fallback tier when Gemini TTS fails: wavenet (default), standard, neural2, or chirp3",
});
export const DAILY_LIMIT = 3;
export const MAX_TASK_ATTEMPTS = 3;
export const DELETE_ACCOUNT_TIMEOUT_SECONDS = 540;
/** Gemini 3.1 Flash Image. Imagen 4 Fast 404s in europe-west1 and was discontinued. */
export const DEFAULT_ARTWORK_MODEL = "gemini-3.1-flash-image";
/** Vertex serves this image model on the global endpoint. */
export const DEFAULT_ARTWORK_LOCATION = "global";
export const ARTWORK_MODEL = defineString("ARTWORK_MODEL", {
  default: DEFAULT_ARTWORK_MODEL,
  description: "Vertex image model for lesson artwork. Set to off to stop generating artwork.",
});
export const ARTWORK_LOCATION = defineString("ARTWORK_LOCATION", {
  default: DEFAULT_ARTWORK_LOCATION,
  description: "Vertex location for the lesson artwork model.",
});
