import { lessonDisplayText, targetAnswerText, type LanguageId, type LessonSegment } from "@resolingo/shared";
import type { PlaybackClip } from "./timeline";

export type AnswerWindow = {
  id: string;
  startSeconds: number;
  endSeconds: number;
  feedbackAtSeconds: number;
  expected: string;
  /** Other wordings that also count as correct. */
  accepted?: string[];
};

/** Every wording that counts as a correct answer, the model line first. */
export function answerModels(window: Pick<AnswerWindow, "expected" | "accepted">): string[] {
  return [window.expected, ...(window.accepted ?? [])];
}

export type PracticePrompt = AnswerWindow & {
  answerId: string;
  translation?: string;
  modelAudioUrl?: string;
};

export type AnswerPlan = { language: LanguageId; windows: PracticePrompt[] };

/** Use measured durations of the joined file and only drill pairs with a clear model answer. */
export function answerPlan(segments: LessonSegment[], clips: PlaybackClip[], durationsMs: number[]): AnswerPlan | null {
  if (clips.length !== durationsMs.length || durationsMs.some((ms) => !Number.isFinite(ms) || ms <= 0)) return null;

  let clipEndMs = 0;
  let language: LanguageId | undefined;
  const windows: PracticePrompt[] = [];
  const followingSegment = new Map(segments.map((segment, index) => [segment.id, segments[index + 1]?.id]));
  for (const [index, clip] of clips.entries()) {
    const duration = durationsMs[index]!;
    clipEndMs += duration;
    const prompt = clip.segments[0];
    const answerClip = clips[index + 1];
    const answer = answerClip?.segments[0];
    const pause = prompt?.pauseAfterMs;
    // A teacher cue in the teaching language, or a model the learner repeats: a speaker's line
    // ("Repeat after Leo", the model, the pause, then the model again), or the grammar teacher's
    // own target-language sentence ("Repeat after me").
    const cue = prompt?.kind === "drill" && prompt.speaker === "teacher" && prompt.language !== answer?.language;
    const echo = prompt?.kind === "example" && answer?.kind === "drill"
      && prompt.language === answer.language && sameLine(prompt.text, answer.text);
    if (clip.segments.length !== 1 ||
        !prompt || !answer || !pause || pause < 1_200 || duration < pause ||
        (!cue && !echo) ||
        prompt.phase === "notice" || prompt.phase === "check" ||
        (answer.kind !== "drill" && answer.kind !== "example") ||
        followingSegment.get(prompt.id) !== answer.id ||
        (language && language !== answer.language)) continue;
    // Grade against the target words only, so a lesson saved with a gloss as its
    // answer ("'Das Kind' means 'The Child'") still accepts "Das Kind".
    const expected = targetAnswerText(lessonDisplayText(answer.text), {
      language: answer.language,
      ...(answer.translation ? { translation: lessonDisplayText(answer.translation) } : {}),
    }).trim();
    if (!expected) continue;
    const accepted = (answer.accepted ?? []).map((text) => lessonDisplayText(text).trim()).filter(Boolean);
    language = answer.language;
    windows.push({
      id: prompt.id,
      // Keep the cue and microphone inside the baked silence, including on older lessons.
      startSeconds: (clipEndMs - pause + 60) / 1_000,
      endSeconds: (clipEndMs - 220) / 1_000,
      // Leave some silence for the player to stop before the model starts.
      feedbackAtSeconds: (clipEndMs - 100) / 1_000,
      expected,
      ...(accepted.length ? { accepted } : {}),
      answerId: answer.id,
      ...(answer.translation ? { translation: lessonDisplayText(answer.translation) } : {}),
      ...(answerClip.segments.length === 1 ? { modelAudioUrl: answerClip.audioUrl } : {}),
    });
  }
  return language ? { language, windows } : null;
}

function sameLine(left: string, right: string): boolean {
  const plain = (text: string) => lessonDisplayText(text).toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return plain(left) === plain(right);
}
