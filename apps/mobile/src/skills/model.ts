import {
  conversationSkills, grammarTopics, incompleteReviewAnswer, isEmptyDrill, lessonDisplayText, phraseSimilarity,
  reviewAnswersByMeaning, reviewModelLines, singleVocabularyWord, targetAnswerText,
  vocabularyCategoryLabels, vocabularyWordInLine,
  curriculumCheckId, learningReviewKey, MAX_REVIEW_INTERVAL_DAYS, normalizeLearningReview,
  type CefrLevel, type ConversationSkill, type CurriculumEvidence, type CurriculumGoal, type LanguageId, type Lesson, type Phrase, type VocabularyCategory,
} from "@resolingo/shared";
import { grammarGoal, grammarGoals, inferConversationGoal, phraseConversationGoal } from "./goals";

export type LanguagePair = { nativeLanguage: LanguageId; targetLanguage: LanguageId };
export type ReviewRating = "got-it" | "almost" | "forgot";
export type ReviewMode = "recall" | "recognition";
/** A lesson credit comes from a spoken answer checked inside a lesson. */
export type ProgressMode = ReviewMode | "lesson";
export type ReviewProgress = {
  attemptId: string;
  lastRating: ReviewRating;
  lastMode: ProgressMode;
  recallRating: ReviewRating | null;
  reviewedAt: number;
  dueAt: number;
  intervalDays: number;
  curriculumEvidence?: CurriculumEvidence;
};
export type ProgressByCard = Record<string, ReviewProgress>;

export type SkillCard = {
  id: string;
  target: string;
  meaning: string;
  otherMeanings?: string[];
  previousIds?: string[];
  practicedAt?: string;
  lessonCount?: number;
  audioPath?: string;
  phraseId?: string;
  prompt?: string;
  curriculumGoalId?: string;
  selfRated?: boolean;
  listeningOptions?: readonly string[];
};

export type SkillGroup = {
  id: string;
  title: string;
  /** Grammar rules in this group, with the example cards each rule's lessons taught. */
  patterns?: { id: string; title: string; description?: string; cardIds?: string[] }[];
  cards: SkillCard[];
  reviewCards?: SkillCard[];
};

export type Skills = {
  grammar: SkillGroup[];
  conversations: SkillGroup[];
  phrases: SkillCard[];
  wordGroups: SkillGroup[];
  cards: SkillCard[];
};

const LEVELS: CefrLevel[] = ["A1", "A2", "B1", "B2", "C1"];
const DAY_MS = 86_400_000;
const MAX_SESSION_QUESTIONS = 5;

export const languagePairKey = ({ nativeLanguage, targetLanguage }: LanguagePair) =>
  `${nativeLanguage}_${targetLanguage}`;

const normalize = normalizeLearningReview;
const phraseKey = learningReviewKey;

export function curriculumReviewId(goalId: string, pair: LanguagePair): string {
  return curriculumCheckId(goalId, pair.nativeLanguage, pair.targetLanguage, "transfer");
}

export function curriculumReviewCard(
  goal: CurriculumGoal, review: NonNullable<Lesson["curriculumReview"]>, pair: LanguagePair,
): SkillCard {
  return {
    id: curriculumReviewId(goal.id, pair), target: goal.transfer.text, meaning: review.translation,
    prompt: review.prompt, curriculumGoalId: goal.id,
    ...(goal.level === "B2" || goal.level === "C1" ? { selfRated: true } : {}),
  };
}

export function lessonLanguagePair(lesson: Lesson): LanguagePair | null {
  const narratedIntro = lesson.segments.find((segment) => segment.kind === "narration" && segment.phase === "intro" && segment.speaker === "teacher");
  const first = lesson.segments[0];
  const narrator = narratedIntro ?? (first?.kind === "narration" && first.speaker === "teacher" ? first : undefined);
  const nativeLanguage = lesson.nativeLanguage ?? narrator?.language;
  if (!nativeLanguage) return null;
  const targets = new Set(lesson.segments.map((segment) => segment.language).filter((language) => language !== nativeLanguage));
  const [inferred] = targets;
  const targetLanguage = lesson.targetLanguage ?? (targets.size === 1 ? inferred : undefined);
  return targetLanguage && nativeLanguage !== targetLanguage ? { nativeLanguage, targetLanguage } : null;
}

function belongsTo(value: LanguagePair | null, pair: LanguagePair): boolean {
  return value?.nativeLanguage === pair.nativeLanguage && value.targetLanguage === pair.targetLanguage;
}

/** The card a lesson line or saved phrase becomes, so progress from a lesson lands on the same card. */
export function makeCard(target: string, meaning: string, pair: LanguagePair): SkillCard | null {
  const spoken = lessonDisplayText(target).trim();
  const translated = lessonDisplayText(meaning).trim();
  const targetKey = normalize(spoken, pair.targetLanguage);
  const meaningKey = normalize(translated, pair.nativeLanguage);
  if (!targetKey || !meaningKey) return null;
  return { id: phraseKey([targetKey]), previousIds: [phraseKey([targetKey, meaningKey])], target: spoken, meaning: translated };
}

type ReviewModels = ReturnType<typeof reviewAnswersByMeaning>;

function lessonCards(lesson: Lesson, pair: LanguagePair, models: ReviewModels): SkillCard[] {
  const clips = new Map<string, number>();
  for (const segment of lesson.segments) {
    if (segment.audioPath) clips.set(segment.audioPath, (clips.get(segment.audioPath) ?? 0) + 1);
  }
  const rejectedMeanings = new Set<string>();
  const collect = (dialogueOnly: boolean) => reviewModelLines(lesson.segments, pair.targetLanguage).flatMap((segment) => {
    if (dialogueOnly ? segment.kind !== "dialogue" : segment.kind !== "drill" && segment.kind !== "example") return [];
    if (segment.phase === "review") return [];
    const text = targetAnswerText(segment.text, { language: pair.targetLanguage, translation: segment.translation });
    if (isEmptyDrill(text, lesson.speakerNames)) return [];
    if (incompleteReviewAnswer({ text, translation: segment.translation }, pair.targetLanguage, pair.nativeLanguage, models)) {
      if (!dialogueOnly) rejectedMeanings.add(normalize(segment.translation, pair.nativeLanguage));
      return [];
    }
    const card = makeCard(text, segment.translation, pair);
    if (!card) return [];
    return [{
      ...card,
      practicedAt: lesson.updatedAt,
      ...(segment.audioPath && clips.get(segment.audioPath) === 1 && text === segment.text.trim() ? { audioPath: segment.audioPath } : {}),
    }];
  });
  const drills = collect(false);
  if (lesson.type !== "conversation") return drills;
  if (!drills.length) return collect(true);
  if (!rejectedMeanings.size) return drills;
  return [...drills, ...collect(true).filter((card) => rejectedMeanings.has(normalize(card.meaning, pair.nativeLanguage)))];
}

const legacyVocabularyCategory: Record<ConversationSkill, VocabularyCategory> = {
  "meet-people": "people",
  "ask-for-help": "conversation",
  "order-food": "food",
  "get-around": "travel",
  "shop-and-pay": "shopping",
  "make-plans": "time",
  "handle-appointments": "health",
  everyday: "other",
};

type VocabularyCard = { card: SkillCard; category: VocabularyCategory; priority: number };

function lessonWords(lesson: Lesson, pair: LanguagePair, models: ReviewModels): VocabularyCard[] {
  const context = lesson.type === "conversation"
    ? lesson.conversationSkill ?? inferConversationGoal(lesson.topic || lesson.title, lesson.summary)
    : undefined;
  const spoken = lesson.segments.filter((segment) => segment.language === pair.targetLanguage && segment.phase !== "warmup");
  const lines = reviewModelLines(spoken, pair.targetLanguage);
  const entries = [
    ...(lesson.vocabulary ?? []),
    ...spoken.flatMap((segment) => segment.translation && ["dialogue", "drill", "example"].includes(segment.kind)
      ? [{ text: segment.text, translation: segment.translation, category: undefined, verifiedWord: undefined }] : []),
  ];
  const paths = new Map<string, number>();
  for (const segment of lesson.segments) {
    if (segment.audioPath) paths.set(segment.audioPath, (paths.get(segment.audioPath) ?? 0) + 1);
  }
  return entries.flatMap(({ text, translation, category, verifiedWord }) => {
    const word = singleVocabularyWord(text, pair.targetLanguage, verifiedWord);
    if (!word || isEmptyDrill(word, lesson.speakerNames)
      || incompleteReviewAnswer({ text: word, translation }, pair.targetLanguage, pair.nativeLanguage, models)) return [];
    // Older entries and standalone buildup pieces must be real words in the lesson's model lines.
    if (!verifiedWord && !lines.some((line) => vocabularyWordInLine(word, line.text, pair.targetLanguage))) return [];
    const card = makeCard(word, translation, pair);
    if (!card) return [];
    const key = normalize(card.target, pair.targetLanguage);
    const clip = spoken.find((segment) => segment.audioPath && paths.get(segment.audioPath) === 1
      && normalize(lessonDisplayText(segment.text), pair.targetLanguage) === key);
    const goal = phraseConversationGoal(card.target, card.meaning) ?? context;
    return [{
      card: { ...card, practicedAt: lesson.updatedAt, ...(clip?.audioPath ? { audioPath: clip.audioPath } : {}) },
      category: category ?? (goal ? legacyVocabularyCategory[goal] : "other"),
      priority: category && category !== "other" ? 2 : goal && goal !== "everyday" ? 1 : 0,
    }];
  });
}

export function buildSkills(lessons: readonly Lesson[], saved: readonly Phrase[], pair: LanguagePair): Skills {
  const grammar = new Map<string, SkillGroup>();
  const conversations = new Map<string, SkillGroup>();
  const cards = new Map<string, SkillCard>();
  const vocabulary: (VocabularyCard & { lessonId: string })[] = [];
  const memberships = new Map<SkillGroup, Set<string>>();
  const preferredGroup = new Map<string, { group: SkillGroup; priority: number }>();
  const sources = new Map<string, Set<string>>();
  const linkedLessons = new Map<string, Lesson>();
  const catalog = new Map(LEVELS.flatMap((level) => grammarTopics(pair.targetLanguage, level)).map((topic) => [topic.id, topic]));

  const claim = (card: SkillCard, group: SkillGroup, priority: number) => {
    const ids = memberships.get(group) ?? new Set<string>();
    ids.add(card.id);
    memberships.set(group, ids);
    const previous = preferredGroup.get(card.id);
    if (!previous || previous.priority < priority) preferredGroup.set(card.id, { group, priority });
  };

  const merge = (card: SkillCard, lessonId?: string) => {
    const prior = cards.get(card.id);
    const original = prior ?? card;
    const meanings = new Map<string, string>();
    for (const value of [original.meaning, ...(original.otherMeanings ?? []), card.meaning]) {
      const key = normalize(value, pair.nativeLanguage);
      if (!meanings.has(key)) meanings.set(key, value);
    }
    if (lessonId) {
      const seen = sources.get(card.id) ?? new Set<string>();
      seen.add(lessonId);
      sources.set(card.id, seen);
    }
    const practicedAt = original.practicedAt ?? card.practicedAt;
    const audioPath = original.audioPath ?? card.audioPath;
    const count = sources.get(card.id)?.size;
    cards.set(card.id, {
      ...original,
      otherMeanings: [...meanings.values()].slice(1),
      previousIds: [...new Set([...(original.previousIds ?? []), ...(card.previousIds ?? [])])],
      ...(practicedAt ? { practicedAt } : {}),
      ...(count ? { lessonCount: count } : {}),
      ...(audioPath ? { audioPath } : {}),
      ...(!original.phraseId && card.phraseId ? { phraseId: card.phraseId } : {}),
    });
  };

  const completed = lessons.filter((lesson) => lesson.completed && lesson.status === "ready" && belongsTo(lessonLanguagePair(lesson), pair))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  const models = reviewAnswersByMeaning(
    completed.flatMap((lesson) => reviewModelLines(lesson.segments, pair.targetLanguage)),
    pair.targetLanguage, pair.nativeLanguage,
  );
  for (const lesson of completed) {
    for (const word of lessonWords(lesson, pair, models)) vocabulary.push({ lessonId: lesson.id, ...word });
    if (lesson.type === "phrase") {
      if (lesson.phraseId && !linkedLessons.has(lesson.phraseId)) linkedLessons.set(lesson.phraseId, lesson);
      continue;
    }
    const examples = lessonCards(lesson, pair, models);
    if (lesson.type === "conversation") {
      const context = lesson.conversationSkill ?? inferConversationGoal(lesson.topic || lesson.title, lesson.summary);
      for (const card of examples) {
        merge(card, lesson.id);
        const direct = phraseConversationGoal(card.target, card.meaning);
        const id = direct ?? context ?? "everyday";
        let group = conversations.get(id);
        if (!group) {
          group = { id, title: conversationSkills[id], cards: [] };
          conversations.set(id, group);
        }
        claim(card, group, direct ? 4 : id !== "everyday" ? 3 : 1);
      }
      continue;
    }

    const topic = lesson.topic.trim() || lesson.title;
    const normalizedTopic = normalize(topic, pair.nativeLanguage);
    const rule = catalog.get(lesson.ruleId ?? "") ?? [...catalog.values()].find((entry) =>
      normalize(entry.title, pair.nativeLanguage) === normalizedTopic);
    const patternId = rule?.id || lesson.ruleId || normalizedTopic;
    const goal = grammarGoal(patternId);
    let group = grammar.get(goal);
    if (!group) {
      group = { id: goal, title: grammarGoals[goal], cards: [], patterns: [] };
      grammar.set(goal, group);
    }
    if (!group.patterns?.some(({ id }) => id === patternId)) {
      const explanation = lesson.segments.find((segment) =>
        segment.kind === "explanation" && segment.phase === "rule" && segment.language === pair.nativeLanguage)?.text;
      const description = explanation ? lessonDisplayText(explanation).trim() : rule?.insight ?? rule?.focus;
      group.patterns?.push({ id: patternId, title: rule?.title ?? topic, ...(description ? { description } : {}) });
    }
    const pattern = group.patterns?.find(({ id }) => id === patternId);
    for (const card of examples) {
      merge(card, lesson.id);
      claim(card, group, 2);
      if (pattern && !pattern.cardIds?.includes(card.id)) pattern.cardIds = [...(pattern.cardIds ?? []), card.id];
    }
  }

  for (const phrase of saved) {
    if (!belongsTo(phrase, pair)) continue;
    const card = makeCard(phrase.translation, phrase.nativeText, pair);
    if (!card) continue;
    const linked = linkedLessons.get(phrase.id);
    merge({
      ...card,
      ...(linked ? { practicedAt: linked.updatedAt } : {}),
      ...(phrase.audioPath ? { audioPath: phrase.audioPath } : {}),
      phraseId: phrase.id,
    }, linked?.id);
  }

  const wordCategories = new Map<string, VocabularyCard>();
  for (const word of vocabulary) {
    merge(word.card, word.lessonId);
    const previous = wordCategories.get(word.card.id);
    if (!previous || word.priority > previous.priority) wordCategories.set(word.card.id, word);
  }
  const byCategory = new Map<VocabularyCategory, SkillCard[]>();
  for (const [id, { category }] of wordCategories) {
    const card = cards.get(id);
    if (!card) continue;
    const group = byCategory.get(category);
    if (group) group.push(card);
    else byCategory.set(category, [card]);
  }
  const all = [...cards.values()];
  for (const card of all) preferredGroup.get(card.id)?.group.cards.push(card);
  for (const [group, ids] of memberships) {
    group.reviewCards = [...ids].flatMap((id) => cards.get(id) ?? []);
  }
  return {
    grammar: [...grammar.values()],
    conversations: [...conversations.values()].filter((group) => group.cards.length > 0),
    phrases: all.filter((card) => card.phraseId),
    wordGroups: Object.entries(vocabularyCategoryLabels).flatMap(([id, title]) => {
      const group = byCategory.get(id as VocabularyCategory);
      return group ? [{ id, title, cards: group }] : [];
    }),
    cards: all,
  };
}

export function progressForCard(card: SkillCard, progress: ProgressByCard): ReviewProgress | undefined {
  const records = [card.id, ...(card.previousIds ?? [])].flatMap((id) => progress[id] ?? []);
  records.sort((left, right) => right.reviewedAt - left.reviewedAt);
  const latest = records[0];
  const recall = records.find((record) => record.recallRating !== null);
  return latest && recall ? { ...latest, recallRating: recall.recallRating } : latest;
}

export function reviewIsDue(progress: ReviewProgress | undefined, now: number): boolean {
  return !progress || progress.dueAt <= now;
}

export function scheduleReview(previous: ReviewProgress | undefined, input: {
  attemptId: string; mode: ReviewMode; rating: ReviewRating; now: number; listeningCheck?: boolean;
}): ReviewProgress {
  const { attemptId, mode, rating, now, listeningCheck } = input;
  const repeatRecall = previous?.lastMode === mode && previous.lastRating === "got-it" ? previous : undefined;
  const nextRecall = repeatRecall
    ? Math.min(MAX_REVIEW_INTERVAL_DAYS, repeatRecall.intervalDays * (repeatRecall.dueAt <= now ? 2 : 1))
    : 3;
  const intervalDays = rating === "forgot" ? 1
    : rating === "almost" || (mode === "recognition" && !listeningCheck) ? 2
    : nextRecall;
  return {
    attemptId, lastRating: rating, lastMode: mode,
    recallRating: mode === "recall" ? rating : previous?.recallRating ?? null,
    intervalDays, reviewedAt: now, dueAt: now + intervalDays * DAY_MS,
  };
}

export type ReviewQuestion =
  | { card: SkillCard; mode: "recall" }
  | { card: SkillCard; mode: "recognition"; options: string[] };

export function curriculumQuestion(card: SkillCard): ReviewQuestion {
  if (!card.listeningOptions) return { card, mode: "recall" };
  const options = [...card.listeningOptions];
  for (let index = options.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [options[index], options[swap]] = [options[swap]!, options[index]!];
  }
  return { card, mode: "recognition", options };
}

function clearlyDifferent(left: string, right: string) {
  const contains = (longer: string, shorter: string) => ` ${longer} `.includes(` ${shorter} `);
  return !contains(left, right) && !contains(right, left);
}

export function reviewQuestions(pool: readonly SkillCard[], progress: ProgressByCard, pair: LanguagePair, now: number, dueOnly: boolean, families?: ReadonlyMap<string, string>): ReviewQuestion[] {
  const status = (card: SkillCard) => progressForCard(card, progress);
  const candidates = pool.filter((card) => !dueOnly || reviewIsDue(status(card), now));
  const priority = (card: SkillCard) => {
    const review = status(card);
    if (!review) return 2;
    if (!reviewIsDue(review, now)) return 3;
    return review.lastRating === "got-it" ? 1 : 0;
  };
  candidates.sort((left, right) => priority(left) - priority(right)
    || (status(left)?.dueAt ?? now) - (status(right)?.dueAt ?? now));
  // One phrase from each family of variations, so a near-twin is never a giveaway.
  const picked: SkillCard[] = [];
  const usedFamilies = new Set<string>();
  for (const card of candidates) {
    if (picked.length === MAX_SESSION_QUESTIONS) break;
    const family = families?.get(card.id) ?? card.id;
    if (usedFamilies.has(family)) continue;
    usedFamilies.add(family);
    picked.push(card);
  }
  return picked.map((card, index) => {
    if (index !== 2 || card.otherMeanings?.length) return { card, mode: "recall" };
    const target = normalize(card.target, pair.targetLanguage);
    const used = new Set([normalize(card.meaning, pair.nativeLanguage)]);
    const alternatives: string[] = [];
    for (const candidate of pool) {
      const meaning = normalize(candidate.meaning, pair.nativeLanguage);
      if ([...used].some((other) => !clearlyDifferent(other, meaning)) || normalize(candidate.target, pair.targetLanguage) === target) continue;
      used.add(meaning);
      alternatives.push(candidate.meaning);
      if (alternatives.length === 2) break;
    }
    if (alternatives.length < 2) return { card, mode: "recall" };
    alternatives.splice(Math.floor(Math.random() * 3), 0, card.meaning);
    return { card, mode: "recognition", options: alternatives };
  });
}


export const MASTERY_LEVELS = ["New", "Learning", "Familiar", "Strong", "Mastered"] as const;
export type MasteryLevel = 0 | 1 | 2 | 3 | 4;

/**
 * Strength of one phrase from its spaced-review state. A correct recall sets a
 * 3-day interval (Familiar), and each on-time correct recall doubles it, so
 * Strong takes two spaced recalls in a row and Mastered takes four.
 */
export function masteryLevel(progress: ReviewProgress | undefined): MasteryLevel {
  if (!progress) return 0;
  if (progress.lastRating !== "got-it" || progress.intervalDays <= 2) return 1;
  if (progress.intervalDays >= 24) return 4;
  if (progress.intervalDays >= 6) return 3;
  return 2;
}

export type SkillMastery = { percent: number; level: MasteryLevel; counts: [number, number, number, number, number] };

export function skillMastery(cards: readonly SkillCard[], progress: ProgressByCard): SkillMastery {
  const counts: SkillMastery["counts"] = [0, 0, 0, 0, 0];
  let total = 0;
  for (const card of cards) {
    const level = masteryLevel(progressForCard(card, progress));
    counts[level] += 1;
    total += level;
  }
  if (!cards.length) return { percent: 0, level: 0, counts };
  const average = total / cards.length;
  return { percent: Math.round(average / 4 * 100), level: Math.floor(average + 1e-9) as MasteryLevel, counts };
}

const HOUR_MS = 3_600_000;
/** Lessons alone can lift a phrase to Familiar. Strong and Mastered need spaced reviews. */
export const LESSON_CREDIT_CAP: MasteryLevel = 2;

/**
 * Progress from a spoken answer in a lesson. Saying a line seconds after
 * hearing it is easier than recalling it days later, so a match counts as a
 * step toward Familiar and never lifts a phrase past it. A miss brings the
 * phrase back first in tomorrow's review. Returns null when nothing changes.
 */
export function scheduleLessonCredit(previous: ReviewProgress | undefined, input: {
  attemptId: string; matched: boolean; now: number;
}): ReviewProgress | null {
  const { attemptId, matched, now } = input;
  // One credit per phrase per sitting, since a lesson repeats its lines.
  if (previous?.lastMode === "lesson" && now - previous.reviewedAt < 12 * HOUR_MS) return null;
  if (previous && previous.reviewedAt > now) return null;
  const recallRating = previous?.recallRating ?? null;
  if (matched) {
    if (masteryLevel(previous) >= LESSON_CREDIT_CAP) return null;
    const intervalDays = previous?.lastRating === "got-it" ? 3 : 2;
    return { attemptId, lastRating: "got-it", lastMode: "lesson", recallRating, intervalDays, reviewedAt: now, dueAt: now + intervalDays * DAY_MS };
  }
  if (previous && previous.dueAt - now <= DAY_MS && previous.lastRating !== "got-it") return null;
  return { attemptId, lastRating: "almost", lastMode: "lesson", recallRating, intervalDays: 1, reviewedAt: now, dueAt: now + DAY_MS };
}

const MAX_FAMILY_CARDS = 800;
const FAMILY_SIMILARITY = 0.6;
const FAMILY_MIN_WORDS = 4;

/**
 * Near-duplicates such as "Ich hätte gern einen Kaffee" and "… einen Tee".
 * Each stays its own card with its own strength. The map gives every card in
 * a family the id of the family's first card; a card with no variations maps
 * to itself.
 */
export function phraseFamilies(cards: readonly SkillCard[], pair: LanguagePair): Map<string, string> {
  const families = new Map(cards.map((card) => [card.id, card.id]));
  const list = cards.slice(0, MAX_FAMILY_CARDS);
  const words = list.map((card) => normalize(card.target, pair.targetLanguage).split(" ").length);
  const root = (id: string): string => {
    let current = id;
    while (families.get(current) !== current) current = families.get(current)!;
    return current;
  };
  for (let left = 0; left < list.length; left += 1) {
    if (words[left]! < FAMILY_MIN_WORDS) continue;
    for (let right = left + 1; right < list.length; right += 1) {
      if (words[right]! < FAMILY_MIN_WORDS) continue;
      const a = list[left]!, b = list[right]!;
      if (phraseSimilarity(a.target, b.target, pair.targetLanguage) < FAMILY_SIMILARITY) continue;
      const ra = root(a.id), rb = root(b.id);
      if (ra !== rb) families.set(rb, ra);
    }
  }
  for (const id of families.keys()) families.set(id, root(id));
  return families;
}

export const WEEKLY_GOAL_DAYS = 5;

/**
 * Which days of the current week (Monday first, device time) had a Skills
 * review. Only the latest review of each phrase is stored, so a day can drop
 * out only when every phrase reviewed that day was reviewed again later.
 */
export function reviewDaysThisWeek(progress: ProgressByCard, now: number): boolean[] {
  const today = new Date(now);
  const weekday = (today.getDay() + 6) % 7;
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - weekday).getTime();
  const days = Array<boolean>(7).fill(false);
  for (const review of Object.values(progress)) {
    if (review.lastMode === "lesson" || review.reviewedAt < monday || review.reviewedAt > now) continue;
    const date = new Date(review.reviewedAt);
    days[(date.getDay() + 6) % 7] = true;
  }
  return days;
}
