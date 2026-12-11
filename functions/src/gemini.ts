import {
  FinishReason,
  GoogleGenAI,
  HarmBlockThreshold,
  HarmCategory,
  type GenerateContentConfig,
  type GenerateContentResponse,
} from "@google/genai";
import {
  ConversationSkillSchema,
  CurriculumReviewSchema,
  CurriculumListeningSchema,
  GeneratedLessonSchema,
  LessonVocabularyEntrySchema,
  incompleteReviewAnswer,
  reviewAnswersByMeaning,
  reviewModelLines,
  singleVocabularyWord,
  vocabularyWordInLine,
  vocabularyCategoryLabels,
  speechSpans,
  dialogueText,
  languageById,
  markupIssues,
  normalizeSpeakerNames,
  offScriptLines,
  offTopicLines,
  teachingLanguageRule,
  wrongLanguageLines,
  droppableLine,
  repairMarkup,
  grammarTopicById,
  curriculumListening,
  isEnglish,
  visibleLessonText,
  selectGrammarTopic,
  shapeGrammarLesson,
  shapePhraseLesson,
  shapePimsleurLesson,
  withoutOffScriptLines,
  type CefrLevel,
  type CurriculumGoal,
  type CurriculumFocus,
  type GeneratedLesson,
  type LanguageId,
  type LearnerContext,
  type LessonPlan,
  type LessonType,
  type PimsleurPhrase,
} from "@resolingo/shared";
import { logger } from "firebase-functions";
import { checkPieceMeanings } from "./piece-meanings.js";
import { DEFAULT_GEMINI_LESSON_MODEL, DEFAULT_GEMINI_LOCATION, GEMINI_LESSON_MODEL, GEMINI_LOCATION } from "./config.js";
import { lessonPrompt } from "./prompts.js";

/** Shared by every lesson type: teaching lines never bring in target words the lesson does not teach. */
const ON_SCRIPT = "Stay on this lesson's script. A note, gloss, cue, tip, or chunk only quotes target-language words that appear in this lesson's own lines, and a chunk is cut word for word from its line. Never add an extra example, word, or phrase from another topic. This is an audio-only lesson heard with the screen off, so no line mentions a video, clip, picture, screen, page, subtitles, clicking, or writing things down, unless the lesson's own situation is about that thing. Every sentence serves this lesson's situation and helps the learner understand or say its lines.";

/**
 * A chunk's translation is what those target words mean on their own. Word order differs between
 * languages, so the end of a sentence's translation is usually not the meaning of the end of the sentence.
 */
export const PIECE_MEANING = "A chunk's translation is what those exact target words mean on their own, as the learner would understand them. Never copy the end of the full sentence's translation: word order differs between languages, so the last words of a sentence rarely match the last words of its translation. For German Wie viel kostet das Buch? (How much is the book?), the chunk kostet das Buch means the book costs, not is the book. Every content word in the chunk, especially its verb, appears in its translation, and the translation adds no word the chunk does not contain.";

const REVIEW_VOCABULARY = `Also return vocabulary for later flashcards: up to 12 individual words already spoken in the new material. Each text is exactly one target-language word, copied in the form spoken. For nouns give just the noun, without a separate article. Leave out phrases, sentences, excerpted syllables, names, and filler. Translation gives the meaning of this word alone in context. For example Kaffee means coffee, even when the line was Einen Kaffee, bitte. Never give the full line's translation for a word extracted from it. Each entry includes category, one of these IDs: ${Object.entries(vocabularyCategoryLabels).map(([id, label]) => `${id} (${label})`).join(", ")}. Group the word by its meaning, independently of the lesson topic. Use other only if none fits, and leave the list short if there are few useful words.`;

const SYSTEM_INSTRUCTION = [
  "You are Resolingo's expert multilingual lesson designer. You teach with the Pimsleur method: graduated recall, backward buildup of long lines, and lots of speaking. The first time the learner says a new line, the teacher or speaker says it first and the learner repeats it. Only later recalls use anticipation, where the learner answers from the meaning before hearing the model.",
  "Return only a JSON object with title, topic, summary, conversationSkill, speakerNames, learnerRole, lines, phrases, and cues. Optional fields are usageTip, grammarLink, and recombinations.",
  "Write one complete conversation of four or five turns with one practical goal. It has a clear opening, a middle where the goal is reached, and a natural close, so it never stops mid-exchange. Every turn stays within the level's word limit and uses language the learner can be expected to say at that level.",
  "Each dialogue line has speaker (speakerA or speakerB), text, translation, and a BCP-47 language code. Include one phrases entry per practised line in dialogue order, with the exact same speaker and text. Practise all lines unless a learner role is assigned.",
  "Each practised phrase has a short teaching note that adds something the translation does not, such as why this wording, a polite form, or a word worth reusing. Only the long lines the request names get chunks: one or two meaningful pieces taken from the end of the line, growing toward the whole line, each with its own translation. Other lines are repeated whole. Give a gloss only for a word the learner has not met before.",
  "Translate the exact text of every line and chunk. Keep each noun and other content word the translation promises in the model answer. A short piece carries only its own meaning, never the meaning of its full line.",
  "Keep teaching notes short and conversational. An optional usageTip is one reliable observation that helps the learner use what they just heard, such as when the same wording sounds polite. Skip trivia, stereotypes, and extra vocabulary. Notes and transitions never ask the learner to speak.",
  "The lesson plays the whole conversation once with no narrator between the lines, so welcome and afterDialogue never translate or explain single lines. Then it goes line by line: the speaker says the line, the teacher explains what it means with that line's note, the teacher asks the learner to repeat after the speaker, the speaker says it again, the learner says it, and the speaker says it once more. A note explains the line the learner has just heard.",
  "A recombination changes one small detail of a taught line, such as the object or the time, and keeps the rest.",
  "When a line repeats a phrase the learner already knows, or differs by one small word at most, set known: true on that line. Prefer new lines, and keep at least three turns new. Never refer to earlier lessons inside the dialogue.",
  "When the learner's last grammar point is given, use it naturally in at least one line, and return grammarLink with line (that exact dialogue text) and note (one or two teaching-language sentences pointing out the pattern).",
  "cues has welcome, listen, afterDialogue, buildup, again, closing, and speak. closing is one short, calm, matter-of-fact wrap-up in the teaching language. No superlatives, no stacked exclamation marks, and no praise such as amazing, fantastic, or great job.",
  "speak has 4 to 6 conversational recall cues. Each includes {translation}. Some can include {name}. Vary the situation, instruction, and question styles without giving the target-language answer.",
  "A phrase can also have a recallCue with a natural situation specific to that line and its exact teaching-language meaning. The learner hears the meaning and a clear model, and repeats the line, before any of these cues: they are for recall later in the lesson, never the first time the learner says the line.",
  "Also return speakerNames with teacher, speakerA, and speakerB. speakerA is male and speakerB is female. Each name is one Latin-script word of letters only, and the three names are different.",
  "speakerNames are only labels for the voices. The learner repeats every line out loud, so never put any person's name in a dialogue line, phrase, chunk, or recombination: no greeting or thanks by name, no self-introduction with a name, and no third person named. Do not write Speaker A or Speaker B.",
  "Every target-language word, including a gloss, a swap cue, a recap, and a closing, goes in its own [[lang:BCP-47]]...[[/lang]] span. Never leave a target word in a teaching-language span. Close every tag. Do not nest tags.",
  "Every text or answer field that the learner says is only the target-language words. Never put a gloss or translation in it, such as \"'Das Kind' means 'The child'\", \"Das Kind (the child)\", or quotation marks around the line, and never an inline marker such as [[gloss]] or an English word beside the target word. The meaning goes in translation. The only markup is [[lang:BCP-47]]...[[/lang]].",
  REVIEW_VOCABULARY,
  ON_SCRIPT,
  PIECE_MEANING,
].join(" ");

/** How far a curriculum lesson moves from situations the learner already met, from their strength on the goal. */
const STRETCH: Record<NonNullable<CurriculumFocus["stretch"]>, string> = {
  near: "The learner is still unsure of this objective. Keep the same kind of place and task as the original scene, and change only the objects, the people, and the numbers. Use familiar, high-frequency words.",
  new: "The learner is building confidence. Pick a different everyday place and a different person to talk to, where the same pattern does the same job naturally.",
  far: "The learner already uses this objective on their own. Stretch them: pick a less expected place, person, or purpose, or add one small practical twist, while the same pattern still does the job naturally at this level.",
};

const SAFETY_CATEGORIES = [
  HarmCategory.HARM_CATEGORY_HARASSMENT,
  HarmCategory.HARM_CATEGORY_HATE_SPEECH,
  HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
  HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
] as const;

const PHRASE_INSTRUCTION = [
  "You are Resolingo's phrase teacher.",
  "Return only JSON with title, topic, summary, speakerNames, pattern, chunks, swaps, situations, and roleplay.",
  "One teacher speaks the lesson. Do not write a dialogue and do not change the learner's target sentence.",
  "Teach a new word, with its article and a gloss, before the learner has to produce it. Every content word in an answer that is not in the original sentence goes in focus or in words, and is glossed on its own. A translation of the whole sentence does not teach a new word. If the word is the same in the teaching language, its translation is that same word.",
  "swaps is two items. Each changes one slot. Include from, to, focus, focusTranslation, answer, and translation. focus is the new target word with its article. The answer is a different sentence, not a copy of the original.",
  "Do not use a blunt will as a shop line. If will appears, add usage saying it is direct and fine with friends.",
  "situations is three or four, and every answer is a different sentence from the others and from the original. A shop uses the polite möchte, or that language's would like, with usage in one line. A friend can be more direct. Online uses a third wording. Register alternatives belong in situations.",
  "pattern is at most one short sentence, and only when the phrase has a notable structure.",
  "roleplay reuses a situation answer that was already taught. It is not the original sentence.",
  "Keep personal names and place names as names.",
  "Every target-language word in a teaching-language line, including a gloss, a pattern note, a swap cue, a recap, and a closing, is wrapped as [[lang:BCP-47]]...[[/lang]]. Close every tag. Do not nest tags.",
  "Do not drill a literal idiom gloss.",
  "Every text or answer field that the learner says is only the target-language words. Never put a gloss or translation in it, such as \"'Das Kind' means 'The child'\", \"Das Kind (the child)\", or quotation marks around the line, and never an inline marker such as [[gloss]] or an English word beside the target word. The meaning goes in translation. The only markup is [[lang:BCP-47]]...[[/lang]].",
  ON_SCRIPT,
  PIECE_MEANING,
].join(" ");

const GRAMMAR_INSTRUCTION = [
  "You are Resolingo's grammar teacher. You teach one pattern well: show it, let the learner notice it, state the rule clearly, break it down, drill it from guided to free with spaced recall, then restate the rule at the end. The rule is the point of the lesson, so every example, step, drill, and check serves it. The lesson is five to seven minutes of audio, so say each thing once and move on.",
  "Return only a JSON object for a lesson spoken by one teacher. Do not write a dialogue and do not use speakerA or speakerB as speakers.",
  "The teacher is a narrator who guides the learner through one grammar rule with examples. Each example, drill, and recombination is one sentence the learner could say on its own. Never write an exchange between people: no question followed by its answer, no reply from another person, and no back-and-forth from one example to the next.",
  "For each new sentence the teacher says it, explains what it means, breaks a long one into pieces from the end at lower levels, then asks the learner to repeat after them. When the request asks for chunks, each piece is cut word for word from the end of its own sentence and has its own translation.",
  "Teach only the narrow use named in the assigned grammar topic. Follow the learner level and the example and drill limits in the request. Keep the pattern the same in every sentence, but vary everything around it: each example and drill is a different everyday situation, with its own person, object, place, or action, invented for this lesson at the learner's level. Do not repeat the same noun, adjective, or sentence frame across sentences, apart from the forms being taught.",
  "Fields: title, topic, summary, goal, speakerNames, hook, examples, noticeCue, notice, rule, breakdown, drills, recombinations, checks, closing, and targetTerms. Optional: bridge, recap, and one usageTip or mnemonic.",
  "Use three short target-language examples with translations that show the same pattern in three different situations. Ask the learner to notice one concrete change they have heard, then explain it simply. rule is one or two short sentences the learner could repeat from memory, naming the pattern plainly. recap restates that rule as a one-sentence takeaway in different words, said just before the closing.",
  "breakdown walks through the rule in the number of short steps the request asks for. Each step has explanation, one teaching-language sentence about one form or one position that ties back to the rule, and an optional example with text and translation in a situation not used yet.",
  "Order the drills from guided to free: a fill-the-gap with ___, then a transformation of a given sentence, then full sentences from the meaning alone. Supply support for the first try, then allow the learner to recall without hearing the answer again.",
  "Give the complete sentence as the answer to a gap or transformation drill. The translation always describes the exact answer field, including every noun and other content word, rather than a longer example or its cue.",
  "recombinations apply the same rule in short real-life situations with familiar vocabulary. When the learner's last conversation is given, set them in that scene and reuse its words, and write bridge as one teaching-language sentence that quotes a line from that conversation word for word and connects it to today's rule. Never invent or alter a line from an earlier lesson.",
  "Use varied speaking cues and give the meaning or exact source sentence. Name whether the learner is speaking to a friend, a group, or formally when this changes the answer.",
  "Wrap every target-language span inside a teaching-language line as [[lang:BCP-47]]...[[/lang]], including isolated letters, stems, prefixes, endings, pronouns, and words spelled the same in both languages. Include the hyphen within an affix span. This applies to explanations, questions, answers, and drill cues. Close each tag, and never include teaching-language words inside it.",
  "targetTerms lists the exact target words and fragments used in teaching-language lines. Include stems and endings with their written hyphens.",
  "Every text or answer field that the learner says is only the target-language words. Never put a gloss or translation in it, such as \"'Das Kind' means 'The child'\", \"Das Kind (the child)\", or quotation marks around the line, and never an inline marker such as [[gloss]] or an English word beside the target word. The meaning goes in translation. The only markup is [[lang:BCP-47]]...[[/lang]].",
  REVIEW_VOCABULARY,
  ON_SCRIPT,
  PIECE_MEANING,
].join(" ");

function reviewVocabulary(value: unknown, lesson: GeneratedLesson, target: LanguageId, native: LanguageId) {
  if (!value || typeof value !== "object" || !("vocabulary" in value) || !Array.isArray(value.vocabulary)) return [];
  const lines = lesson.segments
    .filter((segment) => segment.phase !== "warmup" && segment.phase !== "buildup" && segment.phase !== "chunk")
    .flatMap((segment) => speechSpans(segment.text, segment.language))
    .filter((span) => span.language === target)
    .map((span) => span.text);
  const meanings = reviewAnswersByMeaning(reviewModelLines(lesson.segments, target), target, native);
  const seen = new Set<string>();
  return value.vocabulary.slice(0, 12).flatMap((item) => {
    const entry = LessonVocabularyEntrySchema.safeParse(item);
    if (!entry.success) return [];
    const text = singleVocabularyWord(entry.data.text, target);
    if (!text || incompleteReviewAnswer({ ...entry.data, text }, target, native, meanings)) return [];
    const key = text.toLocaleLowerCase(target);
    if (seen.has(key) || !lines.some((line) => vocabularyWordInLine(text, line, target))) return [];
    seen.add(key);
    const { translation, category } = entry.data;
    return [{ text, translation, verifiedWord: true as const, ...(category ? { category } : {}) }];
  });
}

export function lessonGenerationConfig(type: LessonType = "conversation"): GenerateContentConfig {
  // Vertex returns a generic HTTP 400 for responseSchema and responseJsonSchema
  // on gemini-3.5-flash-lite. JSON mode plus Zod is the check that accepts a response.
  return {
    systemInstruction: type === "grammar" ? GRAMMAR_INSTRUCTION : type === "phrase" ? PHRASE_INSTRUCTION : SYSTEM_INSTRUCTION,
    responseMimeType: "application/json",
    safetySettings: SAFETY_CATEGORIES.map((category) => ({
      category,
      threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE,
    })),
  };
}

const SEGMENT_KINDS = new Set(["narration", "dialogue", "explanation", "example", "drill", "recap"]);

function asJson(text: string | undefined): unknown {
  const parsed: unknown = JSON.parse(text ?? "");
  const value: unknown = typeof parsed === "string" ? JSON.parse(parsed) : parsed;
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  if (!ConversationSkillSchema.safeParse(record.conversationSkill).success) delete record.conversationSkill;
  if (typeof record.title === "string") {
    if (typeof record.topic !== "string") record.topic = record.title;
    if (typeof record.summary !== "string") record.summary = record.title;
  }
  const names = normalizeSpeakerNames(record.speakerNames);
  record.speakerNames = names;
  if (!Array.isArray(record.segments)) return value;
  for (const segment of record.segments) {
    if (!segment || typeof segment !== "object" || Array.isArray(segment)) continue;
    const item = segment as Record<string, unknown>;
    const speaker = item.speaker === "speakerA" || item.speaker === "speakerB" ? item.speaker : "teacher";
    if (typeof item.kind !== "string" || !SEGMENT_KINDS.has(item.kind)) {
      if (typeof item.kind === "string") logger.warn("lesson_kind_coerced", { segmentId: item.id, kind: item.kind });
      item.kind = speaker === "teacher" ? "narration" : "dialogue";
    }
    if (typeof item.text === "string") {
      const named = dialogueText(item.text, names);
      const issues = markupIssues(named);
      item.text = issues.length > 0 ? repairMarkup(named) : named;
      if (issues.length > 0) logger.warn("lesson_markup_repaired", { segmentId: item.id, issues: issues.slice(0, 4) });
    }
  }
  return value;
}

export type LessonModelPart = { text: string } | { inlineData: { mimeType: string; data: string } };
export type LessonModelContents = string | { role?: "user"; parts: LessonModelPart[] };

export type LessonModelClient = {
  generateContent(request: {
    model: string;
    contents: LessonModelContents;
    config: GenerateContentConfig;
  }): Promise<Pick<GenerateContentResponse, "text" | "promptFeedback" | "candidates">>;
};

function configured(value: string, fallback: string): string {
  const trimmed = value.trim();
  return trimmed || fallback;
}

export function vertexProjectId(): string {
  return process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT || "resolingo";
}

export function geminiModel(): string {
  return configured(GEMINI_LESSON_MODEL.value(), DEFAULT_GEMINI_LESSON_MODEL);
}

export function geminiLocation(): string {
  return configured(GEMINI_LOCATION.value(), DEFAULT_GEMINI_LOCATION);
}

export function createVertexLessonClient(client?: LessonModelClient): LessonModelClient {
  if (client) return client;
  const ai = new GoogleGenAI({
    vertexai: true,
    project: vertexProjectId(),
    location: geminiLocation(),
  });
  return {
    generateContent: (request) => ai.models.generateContent(request),
  };
}

function blocked(response: Pick<GenerateContentResponse, "promptFeedback" | "candidates">): boolean {
  if (response.promptFeedback?.blockReason) return true;
  return response.candidates?.[0]?.finishReason === FinishReason.SAFETY;
}

function approvedEnglishMeaning(value: unknown, goal: CurriculumGoal, type: LessonType): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  const fixLine = (line: unknown) => {
    if (!line || typeof line !== "object" || !("text" in line) || typeof line.text !== "string" ||
        visibleLessonText(line.text).trim() !== goal.model.text) return line;
    return { ...line, translation: goal.model.english };
  };
  if (type === "grammar") return { ...record, hook: fixLine(record.hook) };
  return {
    ...record,
    lines: Array.isArray(record.lines) ? record.lines.map(fixLine) : record.lines,
    phrases: Array.isArray(record.phrases) ? record.phrases.map(fixLine) : record.phrases,
  };
}

export async function generateLessonContent(
  input: {
    type: LessonType;
    nativeLanguage: LanguageId;
    targetLanguage: LanguageId;
    level: CefrLevel;
    recentTopics: string[];
    priorReviews?: PimsleurPhrase[];
    /** What the learner already knows and studied last, for conversation and grammar lessons. */
    learner?: LearnerContext;
    /** The lesson of the day or welcome lesson this lesson was started from. */
    plan?: LessonPlan;
    curriculum?: CurriculumGoal;
    curriculumFocus?: CurriculumFocus;
    /** The learner has a first name, so the model may write {learner} in a greeting and the closing. */
    addressLearner?: boolean;
    phrase?: {
      phraseId: string;
      nativeText: string;
      translation: string;
      transliteration?: string;
      alternatives?: { label: string; text: string; transliteration?: string }[];
      note?: string;
      inputLanguage?: "native" | "target" | "mixed" | "unknown";
    };
  },
  client?: LessonModelClient,
): Promise<GeneratedLesson> {
  const model = geminiModel();
  const generator = createVertexLessonClient(client);
  const curriculum = input.curriculum;
  const focus = input.curriculumFocus;
  const checks = curriculum && focus && input.type === "conversation" ? curriculumListening(input.targetLanguage, curriculum.id) : [];
  const ruleId = curriculum?.ruleId ?? input.plan?.ruleId;
  const planned = input.type === "grammar" && ruleId
    ? grammarTopicById(input.targetLanguage, input.level, ruleId)
    : undefined;
  const selectedTopic = input.type === "grammar"
    ? planned ?? selectGrammarTopic({ language: input.targetLanguage, level: input.level, recentTopics: input.recentTopics })
    : undefined;
  const grammarTopic = selectedTopic && curriculum ? { ...selectedTopic, prerequisites: [] } : selectedTopic;
  const welcome = input.type === "conversation" && input.plan?.kind === "welcome";
  // After the first lesson on a goal, the lesson builder invents a new situation every time,
  // as far from earlier ones as the learner's strength allows, and the reviewed model line
  // becomes an example of the pattern instead of a fixed line.
  const stretch = curriculum ? focus?.stretch : undefined;
  const earlier = stretch ? focus?.earlier ?? [] : [];
  const scene = curriculum && stretch ? undefined : curriculum?.scene;
  const conversationPlan = input.type === "conversation" && (curriculum || input.plan)
    ? {
      scenario: stretch
        ? `a new situation you invent for this objective: ${curriculum!.title}. It needs the same communicative task as this original scene: ${curriculum!.scene}`
        : scene ?? input.plan?.scenario,
      conversationSkill: curriculum?.skill ?? input.plan?.conversationSkill,
      welcome,
      ...(curriculum ? { practiceOwnRole: true } : {}),
    }
    : undefined;
  const prompt = lessonPrompt({
    type: input.type,
    nativeLanguage: languageById[input.nativeLanguage],
    targetLanguage: languageById[input.targetLanguage],
    level: input.level,
    recentTopics: input.recentTopics,
    ...(input.learner && input.type !== "phrase" ? { learner: input.learner } : {}),
    ...(grammarTopic ? { topic: grammarTopic } : {}),
    ...(conversationPlan ? { plan: conversationPlan } : {}),
    ...(input.addressLearner && input.type !== "phrase" ? { addressLearner: true } : {}),
    ...(input.phrase ? {
      phrase: {
        nativeText: input.phrase.nativeText,
        translation: input.phrase.translation,
        alternatives: input.phrase.alternatives ?? [],
        ...(input.phrase.transliteration ? { transliteration: input.phrase.transliteration } : {}),
        ...(input.phrase.note ? { note: input.phrase.note } : {}),
      },
    } : {}),
  });
  // Some grammar topics use a fixed script instead of the model's examples.
  // Show the model that script's translated lines so its vocabulary comes from the audio.
  const fixedGrammar = grammarTopic ? shapeGrammarLesson(null, {
    topic: grammarTopic,
    nativeLanguage: input.nativeLanguage,
    targetLanguage: input.targetLanguage,
    level: input.level,
  }) : null;
  const fixedLines = [...new Set(fixedGrammar?.segments.flatMap((segment) =>
    segment.language === input.targetLanguage && segment.translation
      ? [JSON.stringify({ text: segment.text, translation: segment.translation })]
      : []) ?? [])];
  const teachingLanguage = languageById[input.nativeLanguage].label;
  const targetLabel = languageById[input.targetLanguage].label;
  const keyLine = input.type === "grammar" ? "hook.text" : "one speakerA line in the dialogue";
  const curriculumPrompt = curriculum ? [
    stretch
      ? `This lesson follows a fixed ${targetLabel} curriculum objective: ${curriculum.title}. Invent the situation yourself. The original scene was: ${curriculum.scene} ${STRETCH[stretch]}`
      : `This lesson follows a fixed ${targetLabel} curriculum objective: ${curriculum.title}. Scene: ${scene}`,
    stretch
      ? `The reviewed ${targetLabel} model ${JSON.stringify(curriculum.model.text)} (${JSON.stringify(curriculum.model.english)}) shows the pattern this objective teaches, in its original scene. Do not copy it. For ${keyLine}, write a new line for your situation that uses the same pattern and does the same job, about as long and at the same level, with your situation's things and people. Keep the other examples and turns focused on this objective.`
      : `The reviewed ${targetLabel} model ${JSON.stringify(curriculum.model.text)} must appear verbatim as ${keyLine}. Its exact English meaning is ${JSON.stringify(curriculum.model.english)}. Translate that meaning faithfully into ${teachingLanguage}. Keep the other examples and turns focused on this objective.`,
    stretch
      ? `Set it somewhere ${targetLabel} is spoken, with local names, money, and places that fit. Earlier lessons on this objective were set in: ${[curriculum.scene, ...earlier].join("; ")}. Choose a situation that is not one of those, with different objects, people, names, numbers, and wording, so this lesson feels new while the pattern stays the same. Also return situation: one short English sentence naming the place, who the learner talks to, and the main things involved.`
      : "",
    "Use the learner’s earlier material only where it supports this objective. Teach just enough to complete the task. Reuse high-frequency words the learner has already encountered wherever possible.",
    ...(focus ? [
      focus.mode === "introduce"
        ? "First encounter: make the situation predictable, model the key line clearly, then use guided recall before an independent attempt."
        : focus.mode === "reinforce"
          ? "Consolidation: start with familiar vocabulary. Contrast one likely point of confusion, provide a short model, and bring it back later with one changed detail."
          : "Application: move quickly through the familiar model. Give the learner room to decide what to say in a different plausible situation and connect it to the same grammar or communicative purpose.",
      // A grammar lesson has no partner: the scene is only the setting for the teacher's examples.
      input.type === "grammar"
        ? `${stretch ? "Reuse familiar high-frequency words, and introduce only the few new words this situation needs." : "Use the ordinary version of the assigned scene."} The scene is only the setting for the teacher's examples. Do not write the other person's replies or any exchange: every example is a sentence the learner would say there.`
        : stretch
          ? "Make the partner's replies natural and brief. Reuse familiar high-frequency words, and introduce only the few new words this situation needs."
          : "Use the ordinary version of the assigned scene. Make the partner's replies natural and brief.",
      ...(input.type === "conversation" ? [
        "After the first exchange, add one low-pressure listening check before breaking down the speakerA lines. Return listenCheck with line (the exact partner line that supplies the answer), cue (one short question in the teaching language asking for a concrete detail or clear intention), and meaning (a brief answer in the teaching language). Use a detail the listener just heard and leave a moment to think.",
      ] : [
        "Teach the grammar as a tool for the assigned situation. Model the contrast audibly, have the learner notice what changes, then move from guided forms to a short new use of the same pattern.",
      ]),
    ] : []),
    ...(isEnglish(input.nativeLanguage) ? [] : [
      `Separately return curriculumReview with prompt and translation in ${teachingLanguage}. Translate this later assessment cue: ${JSON.stringify(curriculum.transfer.prompt)}. Translate this model answer's meaning: ${JSON.stringify(curriculum.transfer.english)}. Keep the assessment out of the lesson dialogue, drills, and recap.`,
      ...(checks.length ? [`Also add curriculumReview.listening as an array translating these prompts and their three options into ${teachingLanguage}, in exactly the given order. Preserve numbers and times as written and do not include these tasks in the lesson. ${JSON.stringify(checks.map(({ prompt, options }) => ({ prompt, options })))}`] : []),
    ]),
  ].join(" ") : "";
  const generationPrompt = [
    prompt,
    curriculumPrompt,
    teachingLanguageRule(input.nativeLanguage, input.targetLanguage),
    fixedLines.length ? `For the vocabulary field, use only individual words from these fixed audio lines: ${fixedLines.join(", ")}` : "",
  ].filter(Boolean).join("\n\n");
  const config = lessonGenerationConfig(input.type);
  let sawInvalid = false;
  let phraseRepair = "";
  const repair = input.type === "grammar"
    ? "Return complete grammar source for the assigned topic, with four distinct examples, a breakdown, and the full set of drills. Tag every target-language span with the requested language code."
    : input.type === "conversation"
    ? "Return a complete dialogue of four or five turns for the assigned situation, with an opening and a natural close. Check the level's word limit for every turn. Give phrases for the learner's turns, with chunks for practised turns of four or more words."
    : "The previous response was refused, malformed, or repeated a recent topic. Produce a completely valid lesson with a different topic.";

  let offScriptRepair = "";
  // The grammar topic names its forms (sein, können), and a phrase lesson is built on the learner's own sentence.
  const scriptSources = [
    ...(grammarTopic ? [grammarTopic.title, grammarTopic.focus, grammarTopic.forms ?? "", grammarTopic.insight ?? "", grammarTopic.pitfall ?? ""] : []),
    ...(input.phrase ? [input.phrase.nativeText, input.phrase.translation, ...(input.phrase.alternatives ?? []).map((item) => item.text)] : []),
  ].filter(Boolean);
  // What the lesson is meant to be about. A word from here, such as video in "a video call", is allowed in its lines.
  const topicSources = [
    ...scriptSources,
    conversationPlan?.scenario ?? "",
    ...(curriculum ? [curriculum.title, curriculum.scene] : []),
  ].filter(Boolean);
  /**
   * The last check before a lesson is saved: a teaching line that quotes
   * target words found nowhere in the lesson is made up. A note or cue like
   * that is dropped at no cost. A drill prompt cannot be dropped without its
   * answer, so that response is generated once more.
   */
  const keepOnScript = (lesson: GeneratedLesson, attempt: number): GeneratedLesson | null => {
    const quoted = offScriptLines(lesson.segments, input.targetLanguage, scriptSources);
    // Talk of a video, picture, or page has no place in an audio lesson, unless that is what the lesson is about.
    const offTopic = offTopicLines(lesson.segments, input.nativeLanguage, [...topicSources, lesson.title, lesson.topic]);
    // A teacher line, translation, or title in English when the learner's own language is Hindi, for example.
    const wrongLanguage = wrongLanguageLines(lesson, input.nativeLanguage, input.targetLanguage, scriptSources);
    const lastTry = attempt >= 1;
    if (wrongLanguage.lines.length > 0 || wrongLanguage.fields.length > 0) {
      logger.warn("lesson_wrong_language", {
        type: input.type,
        nativeLanguage: input.nativeLanguage,
        attempt,
        fields: wrongLanguage.fields,
        issues: wrongLanguage.lines.slice(0, 6).map((issue) => ({ id: issue.id, kind: issue.kind, words: issue.words.slice(0, 4) })),
      });
    }
    // A note in the wrong language is dropped for free. A prompt, line, or title earns one more try; after that the lesson is kept rather than lost.
    const languageIssues = wrongLanguage.lines.filter((issue) => !lastTry || droppableLine(issue.kind));
    const known = [...quoted, ...offTopic.filter((issue) => !quoted.some((other) => other.id === issue.id))];
    const issues = [...known, ...languageIssues.filter((issue) => !known.some((other) => other.id === issue.id))];
    const retitle = !lastTry && wrongLanguage.fields.length > 0;
    if (issues.length === 0 && !retitle) return lesson;
    logger.warn("lesson_off_script", {
      type: input.type,
      attempt,
      issues: issues.slice(0, 6).map((issue) => ({ id: issue.id, kind: issue.kind, words: issue.words.slice(0, 4) })),
    });
    const segments = withoutOffScriptLines(lesson.segments, issues);
    if (segments && !retitle) return { ...lesson, segments };
    const words = [...new Set(quoted.flatMap((issue) => issue.words))].slice(0, 8);
    const phrases = [...new Set(offTopic.flatMap((issue) => issue.words))].slice(0, 6);
    offScriptRepair = [
      words.length ? `A teaching line quoted target-language words that are not in the lesson (${words.join(", ")}). Only quote words from this lesson's own lines.` : "",
      phrases.length ? `Some lines talked about things an audio lesson does not have (${phrases.map((phrase) => JSON.stringify(phrase)).join(", ")}). Remove them, and keep every line about this lesson's situation.` : "",
      wrongLanguage.lines.length > 0 || wrongLanguage.fields.length > 0
        ? (() => {
          const label = languageById[input.nativeLanguage].label;
          const parts = [...wrongLanguage.fields, ...(wrongLanguage.lines.length ? ["some teaching lines or translations"] : [])];
          const english = [...new Set(wrongLanguage.lines.flatMap((issue) => issue.words))].slice(0, 6);
          return `The ${parts.join(", ")} had English in them${english.length ? ` (${english.join(", ")})` : ""}. The learner's language is ${label}: write all of them in ${label} only.`;
        })()
        : "",
    ].filter(Boolean).join(" ");
    return null;
  };

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const user = attempt === 0
      ? generationPrompt
      : `${generationPrompt}\n\nREPAIR: ${[phraseRepair || repair, offScriptRepair].filter(Boolean).join(" ")}`;
    const response = await generator.generateContent({ model, contents: user, config });
    if (blocked(response)) continue;
    let json: unknown;
    try {
      json = asJson(response.text);
      if (curriculum && isEnglish(input.nativeLanguage)) json = approvedEnglishMeaning(json, curriculum, input.type);
    } catch {
      sawInvalid = true;
      const text = response.text ?? "";
      logger.warn("lesson_json_rejected", {
        length: text.length,
        startsWithBrace: text.trimStart().startsWith("{"),
      });
      continue;
    }
    // Each buildup piece's meaning is checked on its own, so "kostet das Buch" never means "is the book".
    await checkPieceMeanings({
      json, generator, model, nativeLanguage: input.nativeLanguage, targetLanguage: input.targetLanguage,
      ...(input.type === "phrase" && input.phrase ? { phraseSentence: { text: input.phrase.translation, translation: input.phrase.nativeText } } : {}),
    });
    if (input.type === "phrase") {
      const phraseLesson = shapePhraseLesson(json, {
        phraseId: input.phrase?.phraseId ?? "",
        nativeLanguage: input.nativeLanguage,
        targetLanguage: input.targetLanguage,
        level: input.level,
        nativeText: input.phrase?.nativeText ?? "",
        translation: input.phrase?.translation ?? "",
        ...(input.phrase?.transliteration ? { transliteration: input.phrase.transliteration } : {}),
        ...(input.phrase?.alternatives ? { alternatives: input.phrase.alternatives } : {}),
        ...(input.phrase?.note ? { note: input.phrase.note } : {}),
        ...(input.phrase?.inputLanguage ? { inputLanguage: input.phrase.inputLanguage } : {}),
      });
      if (!phraseLesson.ok) {
        sawInvalid = true;
        phraseRepair = `The phrase lesson was rejected (${phraseLesson.reason}${phraseLesson.detail ? `: ${phraseLesson.detail}` : ""}). Return JSON the shaper can accept: enough distinct swaps and situations, a short gloss of at most three words for every new word before the learner says it, at most two new glosses before each time the learner speaks, and no segments array. A phrase of more than one sentence is taught one sentence at a time, then together. A situation may keep just one of those sentences.`;
        logger.warn("phrase_lesson_shape_rejected", {
          reason: phraseLesson.reason,
          ...(phraseLesson.detail ? { detail: phraseLesson.detail } : {}),
        });
        continue;
      }
      const parsed = GeneratedLessonSchema.safeParse(phraseLesson.lesson);
      if (!parsed.success) {
        sawInvalid = true;
        logger.warn("lesson_schema_rejected", {
          issues: parsed.error.issues.slice(0, 8).map((issue) => ({
            path: issue.path.join("."),
            code: issue.code,
          })),
        });
        continue;
      }
      const kept = keepOnScript(parsed.data, attempt);
      if (!kept) {
        sawInvalid = true;
        continue;
      }
      return kept;
    }
    const shaped = input.type === "grammar"
      ? shapeGrammarLesson(json, {
        nativeLanguage: input.nativeLanguage,
        targetLanguage: input.targetLanguage,
        level: input.level,
        topic: grammarTopic!,
        ...(input.priorReviews && input.priorReviews.length > 0
          ? { priorReviews: input.priorReviews.flatMap((item) => item.translation ? [{ text: item.text, translation: item.translation }] : []) }
          : {}),
        ...(input.learner?.lastConversation ? { sceneLines: input.learner.lastConversation.lines.map((item) => item.text) } : {}),
      })
      : shapePimsleurLesson(json, {
        nativeLanguage: input.nativeLanguage,
        targetLanguage: input.targetLanguage,
        level: input.level,
        ...(input.type === "conversation" && input.priorReviews && input.priorReviews.length > 0 ? { priorReviews: input.priorReviews } : {}),
        ...(input.learner && !curriculum && input.learner.known.length > 0 ? { known: input.learner.known } : {}),
        ...(welcome ? { welcome: true } : {}),
        ...(curriculum ? { practiceSpeaker: "speakerA" } : {}),
      });
    if (!shaped) {
      sawInvalid = true;
      logger.warn("lesson_shape_rejected", { type: input.type });
      continue;
    }
    const curriculumReview = curriculum
      ? CurriculumReviewSchema.pick({ prompt: true, translation: true }).safeParse(isEnglish(input.nativeLanguage)
        ? { prompt: curriculum.transfer.prompt, translation: curriculum.transfer.english }
        : json && typeof json === "object" && "curriculumReview" in json ? json.curriculumReview : undefined)
      : undefined;
    const rawReview = json && typeof json === "object" && "curriculumReview" in json ? json.curriculumReview : undefined;
    const rawSituation = json && typeof json === "object" && "situation" in json ? json.situation : undefined;
    const situationText = typeof rawSituation === "string" && rawSituation.trim().length >= 3
      ? rawSituation.trim().slice(0, 200) : undefined;
    const localized = rawReview && typeof rawReview === "object" && "listening" in rawReview && Array.isArray(rawReview.listening)
      ? rawReview.listening as unknown[] : [];
    const listening = checks.flatMap((task, index) => {
      if (isEnglish(input.nativeLanguage)) return [task];
      const translated = localized[index];
      if (!translated || typeof translated !== "object") return [];
      const result = CurriculumListeningSchema.safeParse({ ...translated, text: task.text });
      if (!result.success) return [];
      const { prompt, options } = result.data;
      return [{ text: task.text, prompt, options }];
    });
    if (curriculum && (!curriculumReview?.success || !shaped.segments.some((segment) =>
      segment.language === input.targetLanguage &&
      (stretch !== undefined || visibleLessonText(segment.text).trim() === curriculum.model.text) &&
      (input.type === "grammar" ? segment.phase === "hook" : segment.speaker === "speakerA" && segment.kind === "drill"))
      || listening.length !== checks.length)) {
      sawInvalid = true;
      logger.warn("curriculum_content_rejected", { goalId: curriculum.id, type: input.type });
      offScriptRepair = stretch
        ? `Include the learner's key line for this situation in active practice for the learner’s role, and return the requested assessment translation.`
        : `Keep the assigned ${targetLabel} model word for word, include it in active practice for the learner’s role, and return the requested assessment translation.`;
      continue;
    }
    const parsed = GeneratedLessonSchema.safeParse({
      ...shaped,
      ...(curriculum && input.type === "conversation" ? { conversationSkill: curriculum.skill } : {}),
      // Without the builder's own summary, the lesson topic still tells later lessons what was used.
      ...(stretch ? { situation: situationText ?? shaped.topic.slice(0, 200) } : {}),
      ...(curriculumReview?.success ? {
        curriculumReview: {
          prompt: curriculumReview.data.prompt, translation: curriculumReview.data.translation,
          ...(listening.length ? { listening } : {}),
        },
      } : {}),
    });
    if (!parsed.success) {
      sawInvalid = true;
      logger.warn("lesson_schema_rejected", {
        valueType: Array.isArray(json) ? "array" : typeof json,
        keys: json && typeof json === "object" && !Array.isArray(json) ? Object.keys(json).slice(0, 8) : [],
        issues: parsed.error.issues.slice(0, 8).map((issue) => ({
          path: issue.path.join("."),
          code: issue.code,
        })),
      });
      continue;
    }
    const topic = parsed.data.topic.trim().toLocaleLowerCase();
    const repeated = input.recentTopics.some((recent) => recent.trim().toLocaleLowerCase() === topic);
    if (input.type === "conversation" && repeated && !conversationPlan?.scenario) {
      sawInvalid = true;
      continue;
    }
    const kept = keepOnScript(parsed.data, attempt);
    if (!kept) {
      sawInvalid = true;
      continue;
    }
    const vocabulary = reviewVocabulary(json, kept, input.targetLanguage, input.nativeLanguage);
    return vocabulary.length ? { ...kept, vocabulary } : kept;
  }
  throw new Error(sawInvalid ? "MODEL_OUTPUT_INVALID" : "MODEL_OUTPUT_BLOCKED");
}
