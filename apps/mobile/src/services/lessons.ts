import { Image } from "react-native";
import { collection, doc, increment, limit, onSnapshot, orderBy, query, setDoc, updateDoc, where, type FirebaseFirestoreTypes } from "@react-native-firebase/firestore";
import { getDownloadURL, ref } from "@react-native-firebase/storage";
import { CurriculumReviewSchema, curriculumGoals, displayLessonSegment, visibleLessonText, LessonSchema, type CefrLevel, type Lesson, type UserProfile } from "@resolingo/shared";
import { firestore, storage } from "./firebase";
import { onServerDocSnapshot, onServerQuerySnapshot } from "./server-snapshot";

const iso = (value: unknown): string => {
  if (value && typeof value === "object" && "toDate" in value) return (value as FirebaseFirestoreTypes.Timestamp).toDate().toISOString();
  return typeof value === "string" ? value : new Date(0).toISOString();
};

export function subscribeProfile(uid: string, callback: (profile: UserProfile | null) => void, onError?: (error: Error) => void): () => void {
  return onServerDocSnapshot(doc(firestore, "users", uid), (snapshot) => {
    callback(snapshot.exists() ? ({ uid, ...snapshot.data() } as UserProfile) : null);
  }, onError);
}

function shown(value: unknown): unknown {
  return typeof value === "string" ? visibleLessonText(value) : value;
}

function shownSegments(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  return value.map((segment) => {
    if (!segment || typeof segment !== "object" || typeof (segment as { text?: unknown }).text !== "string") return segment;
    return displayLessonSegment(segment as { text: string; translation?: string; transliteration?: string });
  });
}

function mapLesson(document: FirebaseFirestoreTypes.QueryDocumentSnapshot | FirebaseFirestoreTypes.DocumentSnapshot): Lesson {
  const data = document.data();
  if (!data) throw new Error(`Lesson ${document.id} has no data.`);
  return LessonSchema.parse({
    ...data,
    title: shown(data.title),
    topic: shown(data.topic),
    summary: shown(data.summary),
    segments: shownSegments(data.segments),
    id: document.id,
    createdAt: iso(data.createdAt),
    updatedAt: iso(data.updatedAt),
  });
}

export function subscribeReadyCount(uid: string, quotaDate: string, callback: (count: number) => void): () => void {
  return onSnapshot(doc(firestore, "users", uid, "dailyUsage", quotaDate), (snapshot) => {
    const value = snapshot.data()?.readyCount;
    callback(typeof value === "number" && Number.isFinite(value) ? value : 0);
  }, () => callback(0));
}

export function subscribeLessons(uid: string, callback: (lessons: Lesson[]) => void, onError?: (error: Error) => void): () => void {
  const lessonsQuery = query(collection(firestore, "users", uid, "lessons"), orderBy("createdAt", "desc"), limit(50));
  const cached = new Map<string, { updatedAt: string; lesson: Lesson }>();
  return onServerQuerySnapshot(lessonsQuery, (snapshot) => {
    const lessons: Lesson[] = [];
    const live = new Set<string>();
    let firstError: Error | undefined;
    for (const document of snapshot.docs) {
      live.add(document.id);
      const data = document.data();
      const updatedAt = data?.updatedAt ? iso(data.updatedAt) : "";
      const previous = updatedAt ? cached.get(document.id) : undefined;
      if (previous && previous.updatedAt === updatedAt) {
        lessons.push(previous.lesson);
        continue;
      }
      try {
        const lesson = mapLesson(document);
        if (updatedAt) cached.set(document.id, { updatedAt, lesson });
        lessons.push(lesson);
      } catch {
        firstError ??= new Error(`Could not read lesson ${document.id}.`);
      }
    }
    for (const id of cached.keys()) if (!live.has(id)) cached.delete(id);
    callback(lessons);
    if (firstError) onError?.(firstError);
  }, onError);
}

export function subscribeLesson(uid: string, lessonId: string, callback: (lesson: Lesson | null) => void, onError?: (error: Error) => void): () => void {
  return onSnapshot(doc(firestore, "users", uid, "lessons", lessonId), (snapshot) => {
    try {
      callback(snapshot.exists() ? mapLesson(snapshot) : null);
    } catch {
      onError?.(new Error(`Could not read lesson ${lessonId}.`));
    }
  }, onError);
}

export function subscribeCompletedLessons(
  uid: string,
  count: number,
  callback: (lessons: Lesson[], hasMore: boolean) => void,
  onError: (error: Error) => void,
): () => void {
  const completed = query(collection(firestore, "users", uid, "lessons"),
    where("completed", "==", true), orderBy("updatedAt", "desc"), limit(count + 1));
  return onServerQuerySnapshot(completed, (snapshot) => {
    const lessons: Lesson[] = [];
    for (const document of snapshot.docs.slice(0, count)) {
      try { lessons.push(mapLesson(document)); }
      catch { continue; }
    }
    callback(lessons, snapshot.size > count);
  }, onError);
}

export type CurriculumLesson = Pick<Lesson, "id" | "type" | "completed" | "createdAt" | "updatedAt" | "curriculumReview"> & { goalId: string };

export function subscribeCurriculumLessons(
  uid: string, nativeLanguage: UserProfile["nativeLanguage"], targetLanguage: UserProfile["targetLanguage"], level: CefrLevel,
  receive: (lessons: CurriculumLesson[]) => void, onError: (error: Error) => void,
): () => void {
  const goals = curriculumGoals(targetLanguage, level).map(({ id }) => id);
  if (!goals.length) {
    receive([]);
    return () => undefined;
  }
  const lessons = query(collection(firestore, "users", uid, "lessons"), where("curriculumGoalId", "in", goals));
  return onServerQuerySnapshot(lessons, (snapshot) => {
    receive(snapshot.docs.flatMap((document) => {
      const data = document.data();
      if (data.nativeLanguage !== nativeLanguage || data.targetLanguage !== targetLanguage || data.status !== "ready" ||
          (data.type !== "conversation" && data.type !== "grammar")) return [];
      const review = CurriculumReviewSchema.safeParse(data.curriculumReview);
      return [{
        id: document.id, goalId: String(data.curriculumGoalId), type: data.type,
        completed: data.completed === true, createdAt: iso(data.createdAt), updatedAt: iso(data.updatedAt),
        ...(review.success ? { curriculumReview: review.data } : {}),
      }];
    }).sort((left, right) => right.createdAt.localeCompare(left.createdAt)));
  }, onError);
}

const artworkUrls = new Map<string, Promise<string | undefined>>();

/** Resolves the artwork download URL once per path. Missing or unreadable artwork falls back to the badge. */
export function resolveArtworkUrl(artworkPath: string | undefined): Promise<string | undefined> {
  if (!artworkPath) return Promise.resolve(undefined);
  let pending = artworkUrls.get(artworkPath);
  if (!pending) {
    pending = getDownloadURL(ref(storage, artworkPath)).then((url) => {
      void Image.prefetch(url);
      return url;
    }).catch(() => {
      artworkUrls.delete(artworkPath);
      return undefined;
    });
    artworkUrls.set(artworkPath, pending);
  }
  return pending;
}

export async function resolveAudioUrls(lesson: Lesson): Promise<Lesson> {
  const [segments, artworkUrl] = await Promise.all([
    Promise.all(lesson.segments.map(async (segment) => ({
      ...segment,
      audioUrl: segment.audioPath ? await getDownloadURL(ref(storage, segment.audioPath)) : undefined,
    }))),
    resolveArtworkUrl(lesson.artworkPath),
  ]);
  return { ...lesson, segments, ...(artworkUrl ? { artworkUrl } : {}) };
}

export async function markLessonCompleted(uid: string, lessonId: string): Promise<void> {
  await updateDoc(doc(firestore, "users", uid, "lessons", lessonId), { completed: true, updatedAt: new Date() });
}

/** Saved playback positions, newest first. Offline writes come back from the local cache. */
export function subscribeLessonProgress(
  uid: string,
  callback: (entries: { lessonId: string; data: unknown }[]) => void,
  onError?: (error: Error) => void,
): () => void {
  const progressQuery = query(collection(firestore, "users", uid, "lessonProgress"), orderBy("updatedAt", "desc"), limit(100));
  return onSnapshot(progressQuery, (snapshot) => {
    callback(snapshot.docs.map((document: FirebaseFirestoreTypes.QueryDocumentSnapshot) => ({ lessonId: document.id, data: document.data() })));
  }, onError);
}

export async function saveLessonProgress(uid: string, lessonId: string, progress: { positionMs: number; durationMs: number; updatedAt: number }, listening?: { deltaMs: number; legacyListenedMs: number }): Promise<void> {
  await setDoc(doc(firestore, "users", uid, "lessonProgress", lessonId), {
    ...progress,
    ...(listening ? { listenedMs: increment(listening.deltaMs) } : {}),
    ...(listening && listening.legacyListenedMs > 0 ? { legacyListenedMs: listening.legacyListenedMs } : {}),
  }, { merge: true });
}
