import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from "react";
import { useSegments } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export const MINI_PLAYER_HEIGHT = 76;
const TAB_BAR_CONTENT_HEIGHT = 56;

export function tabBarBottomPadding(safeAreaBottom: number): number {
  return safeAreaBottom + 6;
}

export function tabBarHeight(safeAreaBottom: number): number {
  return TAB_BAR_CONTENT_HEIGHT + tabBarBottomPadding(safeAreaBottom);
}

export type LessonPlaybackState = "loading" | "playing" | "paused" | "finished";

type PlayerControls = { pause: () => void; play: () => void };

type Playback = {
  lessonId: string | null;
  playbackState: LessonPlaybackState;
  expanded: boolean;
  /** Space screens should keep clear above the docked bar. */
  contentInset: number;
  /** Distance from the bottom of the window to the mini player's dock. */
  dockBottom: number;
  open: (id: string, options?: { expand?: boolean }) => void;
  /** Lessons the learner has already opened, so Today can retire its ready card. */
  openedLessonIds: ReadonlySet<string>;
  openedLessonsReady: boolean;
  expand: () => void;
  collapse: () => void;
  close: () => void;
  pause: () => void;
  continueLesson: (id: string) => void;
  registerControls: (id: string, controls: PlayerControls) => () => void;
  reportPlaybackState: (id: string, state: LessonPlaybackState) => void;
  stopExample: () => void;
  registerExamplePause: (handler: () => void) => () => void;
};

const PlaybackContext = createContext<Playback | null>(null);
const OPENED_LESSONS_KEY = "opened-lesson-ids";
const OPENED_LESSON_LIMIT = 40;

function readOpenedIds(raw: string | null): Set<string> {
  if (!raw) return new Set();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id): id is string => typeof id === "string").slice(-OPENED_LESSON_LIMIT));
  } catch {
    return new Set();
  }
}

export function PlaybackProvider({ children }: PropsWithChildren) {
  const segments = useSegments();
  const insets = useSafeAreaInsets();
  const [lessonId, setLessonId] = useState<string | null>(null);
  const [playbackState, setPlaybackState] = useState<LessonPlaybackState>("loading");
  const [expanded, setExpanded] = useState(false);
  const [openedLessonIds, setOpenedLessonIds] = useState<ReadonlySet<string>>(new Set());
  const [openedLessonsReady, setOpenedLessonsReady] = useState(false);
  const lessonIdRef = useRef<string | null>(null);
  const controlsRef = useRef<{ id: string; controls: PlayerControls } | null>(null);
  const examplePauseRef = useRef<(() => void) | null>(null);
  const openedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    let active = true;
    void SecureStore.getItemAsync(OPENED_LESSONS_KEY).then((raw) => {
      if (!active) return;
      const ids = readOpenedIds(raw);
      openedRef.current = ids;
      setOpenedLessonIds(ids);
    }).catch(() => undefined).finally(() => {
      if (active) setOpenedLessonsReady(true);
    });
    return () => { active = false; };
  }, []);
  const rememberOpened = useCallback((id: string) => {
    if (openedRef.current.has(id)) return;
    const ids = new Set(openedRef.current);
    ids.add(id);
    const capped = new Set([...ids].slice(-OPENED_LESSON_LIMIT));
    openedRef.current = capped;
    setOpenedLessonIds(capped);
    void SecureStore.setItemAsync(OPENED_LESSONS_KEY, JSON.stringify([...capped])).catch(() => undefined);
  }, []);
  const open = useCallback((id: string, options?: { expand?: boolean }) => {
    const expand = options?.expand ?? true;
    if (lessonIdRef.current !== id) setPlaybackState("loading");
    lessonIdRef.current = id;
    setLessonId(id);
    setExpanded(expand);
    rememberOpened(id);
  }, [rememberOpened]);
  const expand = useCallback(() => setExpanded(true), []);
  const collapse = useCallback(() => setExpanded(false), []);
  const close = useCallback(() => {
    lessonIdRef.current = null;
    setLessonId(null);
    setPlaybackState("loading");
    setExpanded(false);
  }, []);
  const registerControls = useCallback((id: string, controls: PlayerControls) => {
    const registration = { id, controls };
    controlsRef.current = registration;
    return () => {
      if (controlsRef.current === registration) controlsRef.current = null;
    };
  }, []);
  const pause = useCallback(() => controlsRef.current?.controls.pause(), []);
  const continueLesson = useCallback((id: string) => {
    const active = controlsRef.current;
    if (lessonIdRef.current === id && active?.id === id) active.controls.play();
  }, []);
  const reportPlaybackState = useCallback((id: string, state: LessonPlaybackState) => {
    if (lessonIdRef.current === id) setPlaybackState(state);
  }, []);
  const stopExample = useCallback(() => examplePauseRef.current?.(), []);
  const registerExamplePause = useCallback((handler: () => void) => {
    examplePauseRef.current = handler;
    return () => {
      if (examplePauseRef.current === handler) examplePauseRef.current = null;
    };
  }, []);
  const onTabs = segments[0] === "(tabs)";
  const dockBottom = onTabs ? tabBarHeight(insets.bottom) : insets.bottom;
  // Reserve the dock while a lesson is open so the page doesn’t reflow as the player slides over it.
  const contentInset = lessonId != null ? MINI_PLAYER_HEIGHT + (onTabs ? 0 : insets.bottom) : 0;
  const value = useMemo(
    () => ({ lessonId, playbackState, expanded, contentInset, dockBottom, open, openedLessonIds, openedLessonsReady, expand, collapse, close, pause, continueLesson, registerControls, reportPlaybackState, stopExample, registerExamplePause }),
    [close, collapse, contentInset, continueLesson, dockBottom, expand, expanded, lessonId, open, openedLessonIds, openedLessonsReady, pause, playbackState, registerControls, registerExamplePause, reportPlaybackState, stopExample],
  );
  return <PlaybackContext.Provider value={value}>{children}</PlaybackContext.Provider>;
}

export function usePlayback(): Playback {
  const value = useContext(PlaybackContext);
  if (!value) throw new Error("Playback is unavailable.");
  return value;
}
