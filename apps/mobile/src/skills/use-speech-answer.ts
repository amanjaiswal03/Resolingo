import { useCallback, useEffect, useRef, useState } from "react";
import { requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from "expo-audio";
import { File } from "expo-file-system";
import { MAX_PHRASE_AUDIO_SECONDS } from "@resolingo/shared";
import { api } from "@/services/api";
import { track } from "@/services/telemetry";
import { SPEECH_RECORDING } from "@/say/speech-recording";
import { initialVoiceActivity, stepVoiceActivity, usableLevel, type VadStop } from "@/say/voice-activity";
import { waitForSessionSettle } from "./audio-session-settle";

export type SpeechAnswer =
  | { kind: "heard"; heard: string }
  | { kind: "no-speech" }
  | { kind: "permission" }
  | { kind: "failed"; message: string };
type Phase = "idle" | "listening" | "checking";

function messageOf(error: unknown): string {
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string" && error.message.trim()) {
    return error.message.replace(/^\[.*?\]\s*/, "");
  }
  return "Please try again.";
}

function discard(uri: string | null | undefined) {
  if (!uri) return;
  try { new File(uri).delete(); } catch { /* already gone */ }
}

/** dBFS to 0..1 for the listening meter. */
export function meterLevel(db: number | undefined): number {
  if (db == null || !Number.isFinite(db)) return 0.12;
  return (Math.min(0, Math.max(-60, db)) + 60) / 60;
}

/**
 * Record one spoken answer, stop by itself after a pause, and transcribe it in
 * the target language. Mirrors the recording flow in Say.
 */
export function useSpeechAnswer(options: { trackMisses?: boolean } = {}) {
  const recorder = useAudioRecorder(SPEECH_RECORDING);
  const status = useAudioRecorderState(recorder, 120);
  const [phase, setPhase] = useState<Phase>("idle");
  const phaseRef = useRef<Phase>("idle");
  const mounted = useRef(false);
  const lifetime = useRef(0);
  const starting = useRef(false);
  const finishing = useRef(false);
  const cancelled = useRef(false);
  const sawRecording = useRef(false);
  const activity = useRef(initialVoiceActivity());
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);
  const receive = useRef<((answer: SpeechAnswer) => void) | null>(null);
  const peakDb = useRef(-160);
  const attempts = useRef(0);

  const setBoth = (next: Phase) => {
    phaseRef.current = next;
    setPhase(next);
  };
  const stopPoll = () => {
    if (poll.current) clearInterval(poll.current);
    poll.current = null;
  };

  const finish = useCallback(async (reason: "user" | "cancel" | VadStop) => {
    if (!mounted.current || finishing.current || phaseRef.current !== "listening") return;
    const activeLifetime = lifetime.current;
    const isCurrent = () => mounted.current && lifetime.current === activeLifetime;
    finishing.current = true;
    stopPoll();
    const cancel = reason === "cancel" || cancelled.current;
    const { heardSpeech, sawLevel } = activity.current;
    let durationMs = 0;
    let uri: string | null | undefined;
    const deliver = receive.current;
    const noteMiss = (why: string) => {
      if (options.trackMisses) void track("speech_check_missed", { why, attempt: attempts.current, durationMs, peakDb: Math.round(peakDb.current) }).catch(() => undefined);
    };
    receive.current = null;
    try {
      const current = recorder.getStatus();
      durationMs = Math.min(MAX_PHRASE_AUDIO_SECONDS * 1000, Math.round(current.durationMillis || 0));
      const missed = reason === "no-speech" || (sawLevel && !heardSpeech) || durationMs < 300;
      setBoth(cancel || missed ? "idle" : "checking");
      uri = recorder.uri ?? current.url;
      await recorder.stop().catch(() => undefined);
      if (!isCurrent() || cancel || cancelled.current) return discard(uri);
      uri = recorder.uri ?? recorder.getStatus().url ?? uri;
      if (!uri || missed) {
        discard(uri);
        noteMiss(!uri ? "no-file" : reason === "no-speech" ? "quiet" : durationMs < 300 ? "short" : "no-voice");
        deliver?.({ kind: "no-speech" });
        return;
      }
      const audioBase64 = await new File(uri).base64();
      discard(uri);
      if (!isCurrent() || cancelled.current) return;
      const result = await api.checkSpokenPhrase({ audioBase64, mimeType: "audio/m4a", durationMs });
      if (isCurrent() && !cancelled.current) deliver?.({ kind: "heard", heard: result.heard });
    } catch (error) {
      discard(uri);
      if (isCurrent() && !cancel && !cancelled.current) {
        const message = messageOf(error);
        const silent = /catch|silent/i.test(message);
        if (silent) noteMiss("server-silent");
        deliver?.(silent ? { kind: "no-speech" } : { kind: "failed", message });
      }
    } finally {
      if (isCurrent()) {
        finishing.current = false;
        cancelled.current = false;
        sawRecording.current = false;
        activity.current = initialVoiceActivity();
        setBoth("idle");
      }
    }
  }, [recorder, options.trackMisses]);

  // Recording mode stays on between answers. Switching the session to playback-only and back after every
  // answer left later recordings silent on some phones. It goes back to playback when the review closes.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      lifetime.current += 1;
      starting.current = false;
      finishing.current = false;
      phaseRef.current = "idle";
      stopPoll();
      receive.current = null;
      // expo-audio releases the recorder and stops any active recording on unmount.
      void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
    };
  }, [recorder]);

  const start = async (onAnswer: (answer: SpeechAnswer) => void) => {
    if (!mounted.current || starting.current || finishing.current || phaseRef.current !== "idle") return;
    const activeLifetime = lifetime.current;
    const isCurrent = () => mounted.current && lifetime.current === activeLifetime;
    starting.current = true;
    cancelled.current = false;
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!isCurrent() || cancelled.current) return;
      if (!permission.granted) {
        onAnswer({ kind: "permission" });
        return;
      }
      await waitForSessionSettle();
      if (!isCurrent() || cancelled.current) return;
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      if (!isCurrent() || cancelled.current) return;
      await recorder.prepareToRecordAsync();
      if (!isCurrent() || cancelled.current) return;
      receive.current = onAnswer;
      sawRecording.current = false;
      activity.current = initialVoiceActivity();
      peakDb.current = -160;
      attempts.current += 1;
      setBoth("listening");
      recorder.record({ forDuration: MAX_PHRASE_AUDIO_SECONDS });
      stopPoll();
      poll.current = setInterval(() => {
        if (!isCurrent() || phaseRef.current !== "listening" || finishing.current) return;
        const current = recorder.getStatus();
        if (current.isRecording) sawRecording.current = true;
        if (typeof current.metering === "number" && current.metering > peakDb.current) peakDb.current = current.metering;
        const stepped = stepVoiceActivity(activity.current, {
          durationMs: current.durationMillis,
          meteringDb: usableLevel(current.metering),
          capMs: MAX_PHRASE_AUDIO_SECONDS * 1000,
        });
        activity.current = stepped.state;
        if (stepped.stop) void finish(stepped.stop);
        else if (sawRecording.current && !current.isRecording) void finish(activity.current.heardSpeech ? "cap" : "no-speech");
      }, 200);
    } catch (error) {
      if (!isCurrent() || cancelled.current) return;
      stopPoll();
      receive.current = null;
      setBoth("idle");
      onAnswer({ kind: "failed", message: messageOf(error) });
    } finally {
      if (isCurrent()) starting.current = false;
    }
  };

  return {
    phase,
    level: phase === "listening" ? meterLevel(status.metering) : 0,
    start,
    stop: () => void finish("user"),
    cancel: () => {
      cancelled.current = true;
      void finish("cancel");
    },
  };
}
