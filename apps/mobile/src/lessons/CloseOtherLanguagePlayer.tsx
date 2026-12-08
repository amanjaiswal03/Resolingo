import { useEffect } from "react";
import { usePlayback } from "@/playback/PlaybackProvider";
import { useSession } from "@/session/SessionProvider";
import { useLessonList } from "./delete-lesson";
import { lessonInTargetLanguage } from "./language-filter";

/** Closes the player when the learner switches away from the language of the lesson it holds. */
export function CloseOtherLanguagePlayer() {
  const { profile } = useSession();
  const { allLessons } = useLessonList();
  const { lessonId, close } = usePlayback();
  const targetLanguage = profile?.targetLanguage;
  const playing = lessonId ? allLessons.find((lesson) => lesson.id === lessonId) : undefined;
  const otherLanguage = playing !== undefined && targetLanguage !== undefined && !lessonInTargetLanguage(playing, targetLanguage);
  useEffect(() => {
    if (otherLanguage) close();
  }, [close, otherLanguage]);
  return null;
}
