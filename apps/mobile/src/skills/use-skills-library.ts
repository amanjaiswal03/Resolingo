import { useCallback, useEffect, useMemo, useState } from "react";
import { useFocusEffect } from "expo-router";
import { hasCurriculum, type CefrLevel, type Lesson, type Phrase } from "@resolingo/shared";
import { HOW_WOULD_YOU_SAY_ENABLED } from "@/features";
import { useLessonProgress } from "@/playback/LessonProgressProvider";
import { subscribeCompletedLessons, subscribeCurriculumLessons, type CurriculumLesson } from "@/services/lessons";
import { subscribePhrases } from "@/services/phrases";
import { buildSkills, phraseFamilies, progressForCard, reviewDaysThisWeek, type LanguagePair, type ProgressByCard, type ReviewProgress } from "./model";
import { subscribeSkillProgress } from "./progress";
import { curriculumProgress } from "./curriculum-progress";

const HISTORY_PAGE_SIZE = 40;

export function useSkillsLibrary(uid: string, { nativeLanguage, targetLanguage }: LanguagePair, level?: CefrLevel, active = true) {
  const { progress: playbackProgress } = useLessonProgress();
  const pair = useMemo(() => ({ nativeLanguage, targetLanguage }), [nativeLanguage, targetLanguage]);
  const [historyLimit, setHistoryLimit] = useState(HISTORY_PAGE_SIZE);
  const [lessons, setLessons] = useState<Lesson[] | null>(null);
  const [olderLessons, setOlderLessons] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [phrases, setPhrases] = useState<Phrase[] | null>(null);
  const [progress, setProgress] = useState<ProgressByCard | null>(null);
  const [error, setError] = useState<{ history?: boolean; phrases?: boolean; reviews?: boolean; curriculum?: boolean }>({});
  const [refresh, setRefresh] = useState(0);
  const [now, setNow] = useState(Date.now);
  const [curriculumLessons, setCurriculumLessons] = useState<{ level: CefrLevel; items: CurriculumLesson[] } | null>(null);

  useFocusEffect(useCallback(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []));
  useEffect(() => subscribeCompletedLessons(uid, historyLimit, (items, hasMore) => {
    setLessons(items);
    setOlderLessons(hasMore);
    setLoadingOlder(false);
    setError((previous) => previous.history ? { ...previous, history: false } : previous);
  }, () => {
    setError((previous) => ({ ...previous, history: true }));
    setLoadingOlder(false);
  }), [historyLimit, refresh, uid]);
  useEffect(() => {
    if (!HOW_WOULD_YOU_SAY_ENABLED) return;
    return subscribePhrases(uid, (items) => {
      setPhrases(items);
      setError((previous) => previous.phrases ? { ...previous, phrases: false } : previous);
    }, () => setError((previous) => ({ ...previous, phrases: true })));
  }, [refresh, uid]);
  useEffect(() => subscribeSkillProgress(uid, pair, (items) => {
    setProgress(items);
    setError((previous) => previous.reviews ? { ...previous, reviews: false } : previous);
  }, () => setError((previous) => ({ ...previous, reviews: true }))), [pair, refresh, uid]);
  useEffect(() => {
    if (!active || !hasCurriculum(targetLanguage) || !level) return;
    return subscribeCurriculumLessons(uid, nativeLanguage, targetLanguage, level, (items) => {
      setCurriculumLessons({ level, items });
      setError((previous) => previous.curriculum ? { ...previous, curriculum: false } : previous);
    }, () => setError((previous) => ({ ...previous, curriculum: true })));
  }, [active, level, nativeLanguage, refresh, targetLanguage, uid]);

  const skills = useMemo(() => buildSkills(lessons ?? [], phrases ?? [], pair), [lessons, pair, phrases]);
  const families = useMemo(() => phraseFamilies(skills.cards, pair), [pair, skills.cards]);
  const marked = useMemo(() => Object.fromEntries(skills.cards.flatMap((card) => {
    const result = progressForCard(card, progress ?? {});
    return result ? [[card.id, result] as const] : [];
  })), [progress, skills.cards]);
  const week = useMemo(() => reviewDaysThisWeek(progress ?? {}, now), [now, progress]);
  const curriculum = useMemo(() => {
    if (!hasCurriculum(targetLanguage) || !level || curriculumLessons?.level !== level) return null;
    return curriculumProgress(level, pair, curriculumLessons.items, progress ?? {}, now, playbackProgress);
  }, [curriculumLessons, level, now, pair, playbackProgress, progress, targetLanguage]);
  const loadingHistory = (!lessons && !error.history) || (HOW_WOULD_YOU_SAY_ENABLED && !phrases && !error.phrases);
  const historyUnavailable = !loadingHistory && !lessons && !phrases;

  const saved = (id: string, result: ReviewProgress) => {
    setProgress((previous) => {
      if ((previous?.[id]?.reviewedAt ?? 0) > result.reviewedAt) return previous;
      return { ...previous, [id]: result };
    });
    setNow(Date.now());
  };
  const retry = () => { setError({}); setRefresh((value) => value + 1); };
  const loadEarlier = () => {
    setLoadingOlder(true);
    setHistoryLimit((count) => count + HISTORY_PAGE_SIZE);
  };

  return {
    pair, skills, families, marked, week, now, progress, curriculum, error, loadingHistory, historyUnavailable,
    olderLessons, loadingOlder, loadEarlier, saved, retry,
  };
}
