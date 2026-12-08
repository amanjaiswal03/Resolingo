import { createContext, useCallback, useContext, useEffect, useRef, useState, type PropsWithChildren } from "react";
import { Alert, AppState } from "react-native";
import { randomUUID } from "expo-crypto";
import { showHowWouldYouSayLesson } from "@/features";
import { isPreparingLesson } from "@/lesson/lesson-flow";
import { useLessonList } from "@/lessons/delete-lesson";
import { calendarDateInZone } from "@/lessons/group-by-date";
import { api } from "@/services/api";
import { subscribeReadyCount } from "@/services/lessons";
import { report, track } from "@/services/telemetry";
import { useSession } from "@/session/SessionProvider";
import { countsTowardCap, dailyCapBlocksStart, lessonsReadyToday } from "./daily-quota";
import { newLessonsLeftLabel, type DailyLessonType, type PendingTodayLesson } from "./today-hero";

type PendingCreation = PendingTodayLesson & { requestId: string; targetLanguage?: string | undefined };
type LessonCreation = {
  today: string;
  capReached: boolean;
  busy: boolean;
  availability: string | null;
  pending: PendingCreation | null;
  start: (type: DailyLessonType, curriculumGoalId?: string) => boolean;
};

const Context = createContext<LessonCreation | null>(null);

export function LessonCreationProvider({ children }: PropsWithChildren) {
  const { user, profile } = useSession();
  // The daily limit and the one-at-a-time rule count lessons in every language.
  const { allLessons: lessons, heldReadyDates } = useLessonList();
  const timezone = profile?.timezone;
  const uid = user?.uid;
  const [calendar, setCalendar] = useState<{ timezone: string; date: string } | null>(null);
  const [recorded, setRecorded] = useState<{ date: string; count: number } | null>(null);
  const [storedPending, setPending] = useState<PendingCreation | null>(null);
  const pendingRef = useRef<PendingCreation | null>(null);
  const requesting = useRef(false);
  const mounted = useRef(true);
  const today = !timezone ? "" : calendar?.timezone === timezone ? calendar.date : calendarDateInZone(timezone);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (!timezone) return;
    const refresh = () => {
      const date = calendarDateInZone(timezone);
      setCalendar((current) => current?.timezone === timezone && current.date === date ? current : { timezone, date });
    };
    const timer = setInterval(refresh, 60_000);
    const subscription = AppState.addEventListener("change", (state) => { if (state === "active") refresh(); });
    return () => { clearInterval(timer); subscription.remove(); };
  }, [timezone]);

  useEffect(() => {
    if (!uid || !today) return;
    return subscribeReadyCount(uid, today, (count) => setRecorded({ date: today, count }));
  }, [today, uid]);

  const used = lessonsReadyToday(
    lessons.filter((lesson) => lesson.quotaDate === today && lesson.status === "ready" && countsTowardCap(lesson)).length,
    heldReadyDates.filter((date) => date === today).length,
    recorded?.date === today ? recorded.count : 0,
  );
  const unlimited = profile?.unlimitedLessons === true;
  const capReached = dailyCapBlocksStart(used, unlimited);
  const active = lessons.some((lesson) => showHowWouldYouSayLesson(lesson.type) && isPreparingLesson(lesson.status));
  const pending = storedPending?.date === today ? storedPending : null;
  const pendingStatus = pending ? lessons.find((lesson) => lesson.id === pending.lessonId)?.status : undefined;
  const busy = active || pending !== null;
  const quotaCopy = newLessonsLeftLabel(used, unlimited);
  const availability = !capReached && busy
    ? "A lesson is preparing. You can make another when it’s ready."
    : quotaCopy;

  const savePending = (next: PendingCreation) => {
    pendingRef.current = next;
    setPending(next);
  };
  const clearPending = useCallback((requestId: string) => {
    if (pendingRef.current?.requestId !== requestId) return;
    pendingRef.current = null;
    setPending(null);
  }, []);
  useEffect(() => {
    if (pending && (pendingStatus === "ready" || pendingStatus === "failed")) clearPending(pending.requestId);
  }, [clearPending, pending, pendingStatus]);

  const start = (type: DailyLessonType, curriculumGoalId?: string) => {
    if (!uid || !today || requesting.current || pendingRef.current?.date === today || active || capReached) return false;
    const requestId = randomUUID();
    const next = { requestId, lessonId: requestId, date: today, type, targetLanguage: profile?.targetLanguage };
    requesting.current = true;
    savePending(next);
    void (async () => {
      try {
        const result = await api.createDailyLesson(type, requestId, curriculumGoalId);
        if (!mounted.current) return;
        if (result.lessonId !== requestId && pendingRef.current?.requestId === requestId) {
          savePending({ ...next, lessonId: result.lessonId });
        }
        if (profile?.telemetryConsent) void track("lesson_requested", { type });
      } catch (error) {
        report(error);
        if (!mounted.current) return;
        clearPending(requestId);
        Alert.alert("Couldn’t start a lesson", error instanceof Error ? error.message : "Please try again.");
      } finally {
        requesting.current = false;
      }
    })();
    return true;
  };

  // A lesson requested in another language keeps preparing, but only shows once the learner switches back.
  const shownPending = pending && (!pending.targetLanguage || pending.targetLanguage === profile?.targetLanguage) ? pending : null;
  return <Context.Provider value={{ today, capReached, busy, availability, pending: shownPending, start }}>{children}</Context.Provider>;
}

export function useLessonCreation() {
  const value = useContext(Context);
  if (!value) throw new Error("Lesson creation is unavailable outside the tabs.");
  return value;
}
