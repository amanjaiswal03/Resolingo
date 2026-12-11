import { describe, expect, it } from "vitest";
import {
  disambiguateTranslation,
  grammarPacing,
  grammarPromptsAreClear,
  grammarTopics,
  selectGrammarTopic,
  shapeGrammarLesson,
} from "./grammar.js";
import { lessonDisplayText, speechSpans } from "./markup.js";
import { GeneratedLessonSchema, type LessonSegment } from "./schemas.js";
import { firstTriesFollowModels } from "./lesson-order.js";
import { recallAnswersFollowPrompts } from "./pimsleur.js";
import { phrasesToRemember } from "./review.js";
import { DEFAULT_SPEAKER_NAMES } from "./speakers.js";

const thin = {
  title: "Sein in the present",
  topic: "The Perfekt with haben",
  summary: "Say who someone is with the present tense of sein.",
  speakerNames: { teacher: "Mira" },
  hook: { text: "Ich bin müde.", translation: "I am tired." },
  examples: [
    { text: "Du bist müde.", translation: "You are tired." },
    { text: "Sie ist müde.", translation: "She is tired." },
    { text: "Wir sind müde.", translation: "We are tired." },
  ],
  notice: "The ending changes with the person, and the verb stays the second idea.",
  rule: "Sein matches the person: ich bin, du bist, er ist, wir sind. The verb is the second idea in the sentence.",
  mnemonic: "bin, bist, ist, sind — the person picks the form.",
  exception: "There is no exception worth stopping for yet.",
  drills: [
    { kind: "word", cue: "Say it out loud.", answer: "Ich bin", translation: "I am." },
    { kind: "word", cue: "How would you say you are?", answer: "Du bist", translation: "you are." },
    { kind: "phrase", cue: "Try saying I am tired.", answer: "Ich bin müde.", translation: "I am tired." },
    { kind: "sentence", cue: "How would you say We are ready?", answer: "Wir sind bereit.", translation: "We are ready." },
  ],
  checks: [
    { cue: "What form goes with ich?", answer: "bin." },
    { cue: "Where does the verb go?", answer: "In second position." },
  ],
  recombinations: [
    { cue: "How would you say I am ready?", answer: "Ich bin bereit.", translation: "I am ready." },
  ],
};

function lessonFor(id: string) {
  const topic = grammarTopics("de-DE", "A1").find((item) => item.id === id);
  if (!topic) throw new Error(id);
  const lesson = shapeGrammarLesson(thin, {
    nativeLanguage: "en-US",
    targetLanguage: "de-DE",
    level: "A1",
    topic,
    priorReviews: [{ text: "Danke.", translation: "Thanks." }],
  });
  if (!lesson) throw new Error(`no lesson for ${id}`);
  return GeneratedLessonSchema.parse(lesson);
}

function scriptOf(segments: LessonSegment[]): string {
  return segments.map((segment) => lessonDisplayText(segment.text)).join("\n");
}

/**
 * Rough listening time. The target language is spoken more slowly, every clip
 * has a short gap after it, and each time the learner speaks the app adds a
 * spoken verdict. Lessons this counted at nine to ten minutes were nine to ten
 * minutes in the app.
 */
function durationMs(segments: LessonSegment[], target = "de-DE"): number {
  return segments.reduce((total, segment) => {
    const words = lessonDisplayText(segment.text).trim().split(/\s+/u).filter(Boolean).length;
    const rate = segment.language === target ? 1.9 : 2.5;
    const spoken = (segment.pauseAfterMs ?? 0) >= 3_500 && segment.phase !== "notice" && segment.phase !== "check";
    return total + Math.max(700, Math.round((words / rate) * 1_000)) + (segment.pauseAfterMs ?? 0) + 450 + (spoken ? 1_500 : 0);
  }, 0);
}

function cues(segments: LessonSegment[]): string[] {
  return segments.filter((segment) => segment.pauseAfterMs).map((segment) => segment.text);
}

const T = (text: string) => `[[lang:de-DE]]${text}[[/lang]]`;
// A full-size lesson, as the model writes it: every field at its usual length.
const fullLesson = {
  title: "Modal verbs", summary: "Use können with the verb at the end.", goal: "You will say what you can do.",
  speakerNames: { teacher: "Mira" },
  hook: { text: "Ich kann heute nicht kommen.", translation: "I can't come today.", chunks: [{ text: "nicht kommen", translation: "not come" }, { text: "heute nicht kommen", translation: "not come today" }] },
  examples: [
    { text: "Du kannst gut schwimmen.", translation: "You can swim well." },
    { text: "Wir müssen jetzt gehen.", translation: "We must go now." },
    { text: "Sie will einen Kaffee trinken.", translation: "She wants to drink a coffee." },
  ],
  noticeCue: "Where does the second verb go?", notice: `The second verb, like ${T("kommen")}, goes to the very end.`,
  rule: `With ${T("können")}, ${T("müssen")} and ${T("wollen")}, the modal is second and the main verb goes to the end.`,
  breakdown: [
    { explanation: `First the modal, like ${T("kann")}.`, example: { text: "Ich kann das.", translation: "I can do that." } },
    { explanation: `Then the rest of the sentence.`, example: { text: "Ich kann morgen helfen.", translation: "I can help tomorrow." } },
    { explanation: `The main verb last.`, example: { text: "Er muss arbeiten.", translation: "He has to work." } },
  ],
  drills: [
    { kind: "sentence", cue: "How would you say I can't come today?", answer: "Ich kann heute nicht kommen.", translation: "I can't come today." },
    { kind: "sentence", cue: "How would you say you can swim well?", answer: "Du kannst gut schwimmen.", translation: "You can swim well." },
    { kind: "sentence", cue: "How would you say we must go now?", answer: "Wir müssen jetzt gehen.", translation: "We must go now." },
    { kind: "sentence", cue: "How would you say she wants to drink a coffee?", answer: "Sie will einen Kaffee trinken.", translation: "She wants to drink a coffee." },
    { kind: "sentence", cue: "Fill the gap: Ich ___ Deutsch sprechen, I can speak German.", answer: "Ich kann Deutsch sprechen.", translation: "I can speak German." },
    { kind: "sentence", cue: "How would you say we want to eat pizza?", answer: "Wir wollen Pizza essen.", translation: "We want to eat pizza." },
    { kind: "sentence", cue: "How would you say he must call his mother?", answer: "Er muss seine Mutter anrufen.", translation: "He must call his mother." },
    { kind: "sentence", cue: "How would you say can you help me?", answer: "Kannst du mir helfen?", translation: "Can you help me?" },
    { kind: "sentence", cue: "How would you say I want to sleep?", answer: "Ich will schlafen.", translation: "I want to sleep." },
    { kind: "sentence", cue: "How would you say they must wait?", answer: "Sie müssen warten.", translation: "They must wait." },
  ],
  recombinations: [
    { cue: "At the train station, how would you say I must buy a ticket?", answer: "Ich muss eine Fahrkarte kaufen.", translation: "I must buy a ticket." },
    { cue: "To a friend, how would you say can we meet tomorrow?", answer: "Können wir uns morgen treffen?", translation: "Can we meet tomorrow?" },
  ],
  checks: [{ cue: "Where does the main verb go?", answer: "At the end." }, { cue: "Which verb comes second?", answer: "The modal." }],
  closing: "Next time you make a plan, try it.", usageTip: "You hear this all the time in plans.",
  targetTerms: ["kommen", "können", "müssen", "wollen", "kann"],
};

describe("grammar lessons", () => {
  it("walks a level's topics and skips ones this learner just studied", () => {
    expect(selectGrammarTopic({ language: "de-DE", level: "A1", recentTopics: [] }).title).toBe("Present tense of sein");
    expect(selectGrammarTopic({
      language: "de-DE",
      level: "A1",
      recentTopics: ["Present tense of sein"],
    }).title).toBe("Present tense of haben");
    expect(selectGrammarTopic({ language: "de-DE", level: "A1", recentTopics: [] }).title).not.toContain("Perfekt");
    expect(selectGrammarTopic({ language: "de-DE", level: "B1", recentTopics: [] }).title).toBe("Clauses with weil");
    expect(selectGrammarTopic({ language: "fr-FR", level: "A1", recentTopics: [] }).title).toBe("Present tense of être");
    expect(selectGrammarTopic({ language: "es-MX", level: "A1", recentTopics: [] }).title).toBe("Present tense of ser");
    expect(selectGrammarTopic({ language: "it-IT", level: "A1", recentTopics: [] }).title).toBe("Present tense of essere");
    // Every catalog has enough topics per level to avoid repeating within a week of daily lessons.
    for (const language of ["de-DE", "es-ES", "fr-FR", "it-IT"] as const) {
      for (const level of ["A1", "A2", "B1", "B2", "C1"] as const) {
        expect(grammarTopics(language, level).length).toBeGreaterThanOrEqual(4);
        expect(new Set(grammarTopics(language, level).map((topic) => topic.id)).size).toBe(grammarTopics(language, level).length);
      }
    }
    const german = grammarTopics("de-DE", "A1");
    const oldest = selectGrammarTopic({
      language: "de-DE",
      level: "A1",
      recentTopics: [...german].reverse().map((topic) => topic.title),
    });
    expect(oldest.title).toBe(german[0]?.title);
    expect(grammarTopics("de-DE", "A2")[2]?.prerequisites).toContain("The Perfekt with haben");
    expect(german[0]?.insight).toMatch(/bin/);
    expect(german[0]?.forms).toContain("du bist");
    const next = german.find((topic) => topic.id === "de-sein-plural");
    expect(next?.forms).toContain("ihr seid");
    expect(next?.prerequisites).toContain(german[0]!.title);
  });

  it("names which you, she, or they the form is", () => {
    expect(disambiguateTranslation("you are", "Du bist müde.", "de-DE")).toMatch(/to a friend/);
    expect(disambiguateTranslation("you are", "Ihr seid müde.", "de-DE")).toMatch(/you all/);
    expect(disambiguateTranslation("you are", "Sie sind müde.", "de-DE")).toMatch(/formally/);
    expect(disambiguateTranslation("you are", "Sie ist müde.", "de-DE")).toMatch(/\bshe\b/);
    expect(disambiguateTranslation("you are", "sie sind müde.", "de-DE")).toMatch(/\bthey\b/);
    expect(disambiguateTranslation("you are", "tu es fatigué.", "fr-FR")).toMatch(/to a friend/);
    expect(disambiguateTranslation("you are", "vous êtes fatigué.", "fr-FR")).toMatch(/formally/);
    expect(disambiguateTranslation("you are", "tú estás.", "es-ES")).toMatch(/to a friend/);
    expect(disambiguateTranslation("you are", "vosotros estáis.", "es-ES")).toMatch(/you all/);
    expect(disambiguateTranslation("you are", "usted está.", "es-MX")).toMatch(/formally/);
    expect(disambiguateTranslation("you are", "ustedes están.", "es-MX")).toMatch(/you all/);
  });

  it("teaches singular sein with a warm-up, modeled examples, a breakdown, and spaced recall", () => {
    const parsed = lessonFor("de-sein");
    const script = scriptOf(parsed.segments.filter((item) => item.phase !== "warmup"));
    expect(script).not.toMatch(/Danke|second position|wir sind|ihr seid/iu);
    // A due phrase from an earlier lesson is recalled first, before the new rule.
    const warmup = parsed.segments.filter((item) => item.phase === "warmup");
    expect(warmup.map((item) => lessonDisplayText(item.text))).toContain("Danke.");
    expect(parsed.segments.findIndex((item) => item.phase === "warmup")).toBeLessThan(parsed.segments.findIndex((item) => item.phase === "hook"));
    expect(parsed.topic).toBe("Present tense of sein");
    expect(parsed.ruleId).toBe("de-sein");
    expect(parsed.segments.every((item) => item.speaker === "teacher")).toBe(true);
    for (const form of ["ich bin", "du bist", "er ist", "sie ist", "es ist"]) expect(script.toLowerCase()).toContain(form);
    expect(script).toContain('Ich bin müde.\nThat means "I am tired".');
    const notice = parsed.segments.findIndex((item) => item.phase === "notice" && item.kind === "drill");
    const rule = parsed.segments.findIndex((item) => item.phase === "rule");
    const anchor = parsed.segments.findIndex((item) => item.phase === "answer" && item.text === "Ich bin müde.");
    const later = parsed.segments.map((item) => item.phase === "review" && item.text === "Ich bin müde.").lastIndexOf(true);
    // Each of the three examples is said, explained, then said again for the learner to repeat, all before the rule.
    expect(parsed.segments.slice(0, notice).filter((item) => item.kind === "example")).toHaveLength(6);
    // Each example is a different situation, so only the form of sein repeats.
    expect(parsed.segments.slice(0, notice).filter((item) => item.phase === "answer").map((item) => item.text))
      .toEqual(["Ich bin müde.", "Du bist hier.", "Sie ist Studentin."]);
    expect(anchor).toBeLessThan(notice);
    expect(parsed.segments.filter((item) => item.phase === "breakdown").map((item) => lessonDisplayText(item.text)).join(" ")).toMatch(/word itself changes/);
    expect(rule).toBeGreaterThan(notice);
    expect(parsed.segments.slice(anchor + 1, later).some((item) => item.phase === "answer" && item.text === "Es ist bereit.")).toBe(true);
    expect(parsed.segments.filter((item) => item.phase === "answer").length).toBeGreaterThanOrEqual(7);
    expect(parsed.segments.filter((item) => item.phase === "answer").map((item) => item.text)).toContain("Es ist bereit.");
    expect(parsed.segments.at(-1)?.phase).toBe("closing");
    expect(cues(parsed.segments).some((cue) => cue.includes("___"))).toBe(true);
    expect(grammarPromptsAreClear(parsed.segments)).toBe(true);
    expect(recallAnswersFollowPrompts(parsed.segments)).toBe(true);
    expect(firstTriesFollowModels(parsed.segments)).toBe(true);
    // Three- and four-word sentences, so this lesson sits at the short end.
    expect(durationMs(parsed.segments)).toBeGreaterThan(4.5 * 60_000);
    expect(durationMs(parsed.segments)).toBeLessThan(7 * 60_000);
    expect(phrasesToRemember(parsed.segments, DEFAULT_SPEAKER_NAMES, "de-DE").map((phrase) => phrase.text)).toContain("Ich bin müde.");
  });

  it("teaches the group and formal forms in distinct follow-up lessons", () => {
    const patterns = [
      ["de-sein", ["wir sind", "ihr seid", "sie sind"], "Sie sind zu Hause."],
      ["de-haben", ["wir haben", "ihr habt", "sie haben"], "Sie haben Zeit."],
      ["de-present", ["wir machen", "ihr macht", "sie machen"], "Sie machen das."],
    ] as const;
    for (const [id, forms, formal] of patterns) {
      const single = scriptOf(lessonFor(id).segments).toLowerCase();
      const group = lessonFor(`${id}-plural`);
      for (const form of forms) {
        expect(single).not.toContain(form);
        expect(scriptOf(group.segments).toLowerCase()).toContain(form);
      }
      expect(group.segments.find((item) => item.kind === "example" && item.text === formal)?.translation).toContain("formally");
      expect(group.segments.filter((item) => item.phase === "answer").length).toBeGreaterThanOrEqual(6);
      expect(grammarPromptsAreClear(group.segments)).toBe(true);
      expect(firstTriesFollowModels(group.segments)).toBe(true);
    }
  });

  it("says the hook, explains it, has the learner repeat after the teacher, and speaks German stems and endings in German", () => {
    const { segments } = lessonFor("de-present");
    const hook = segments.find((segment) => segment.kind === "example" && segment.phase === "hook")!;
    const heard = segments.filter((segment) => segment.kind === "example" && segment.text === hook.text);
    expect(heard.map((segment) => segment.phase)).toEqual(["hook", "hook"]);
    expect(hook.pauseAfterMs).toBeUndefined();
    expect(segments[segments.indexOf(hook) + 1]?.text).toBe('That means "I make coffee".');
    const replay = segments.indexOf(heard[1]!);
    expect(segments[replay - 1]?.text).toBe("Repeat after me.");
    expect(heard[1]?.pauseAfterMs).toBeGreaterThan(0);
    expect(segments[replay + 1]).toMatchObject({ kind: "drill", phase: "answer", text: hook.text });
    expect(firstTriesFollowModels(segments)).toBe(true);
    const stemLine = segments.find((segment) => segment.phase === "rule")!;
    const spans = speechSpans(stemLine.text, stemLine.language);
    expect(spans).toContainEqual({ language: "de-DE", text: expect.stringMatching(/^mach-/u) });
    expect(spans.filter((span) => span.language === "en-US").map((span) => span.text).join("")).not.toContain("mach-");
    const check = segments.find((segment) => segment.phase === "check" && segment.kind === "explanation")!;
    expect(speechSpans(check.text, check.language)).toEqual([{ language: "de-DE", text: "st. du machst." }]);
    // The mnemonic is the recap, so it is said once, at the end, rather than twice.
    expect(segments.some((segment) => segment.phase === "usage")).toBe(false);
    const ending = segments.find((segment) => segment.phase === "recap")!;
    expect(speechSpans(ending.text, ending.language)).toContainEqual({ language: "de-DE", text: "-e, -st, -t." });
  });

  it("repairs untagged grammar terms and affixes in a generated lesson", () => {
    const topic = grammarTopics("fr-FR", "A1").find((item) => item.id === "fr-er-verbs")!;
    const lesson = shapeGrammarLesson({
      title: "Present tense of parler",
      summary: "Use parler in the present tense.",
      hook: { text: "Je parle.", translation: "I speak." },
      examples: [
        { text: "je parle!", translation: "I speak." },
        { text: "Tu parles.", translation: "You speak." },
        { text: "Il parle.", translation: "He speaks." },
      ],
      rule: "Keep parl- and add -e. The infinitive parler uses the same stem.",
      mnemonic: "Keep parl-.",
      targetTerms: ["parler"],
      drills: [
        { answer: "Je parle.", translation: "I speak." },
        { answer: "Je parle!", translation: "I speak." },
        { answer: "Tu parles.", translation: "You speak." },
        { answer: "Il parle.", translation: "He speaks." },
        { answer: "Nous parlons.", translation: "We speak." },
      ],
    }, { topic, level: "A1", nativeLanguage: "en-US", targetLanguage: "fr-FR" });
    const segments = GeneratedLessonSchema.parse(lesson).segments;
    const models = segments.filter((segment) => segment.kind === "example" && segment.phase !== "worked");
    // Three distinct models up front. Each is said, explained, and said again for the learner to repeat.
    // The fourth drill is new, so it is taught the same way before it is ever asked from its meaning.
    expect(models.map((segment) => segment.text)).toEqual(["Je parle.", "Je parle.", "Tu parles.", "Tu parles.", "Il parle.", "Il parle."]);
    expect(segments.filter((segment) => segment.kind === "example" && segment.phase === "worked").map((segment) => segment.text))
      .toEqual(["Nous parlons.", "Nous parlons."]);
    expect(firstTriesFollowModels(segments)).toBe(true);
    // The modeled lines are not asked again right after the rule. They come back only as spaced recalls.
    expect(segments.filter((segment) => segment.phase === "answer").map((segment) => segment.text))
      .toEqual(["Je parle.", "Tu parles.", "Il parle.", "Nous parlons."]);
    const rule = segments.find((segment) => lessonDisplayText(segment.text).startsWith("Keep parl- and add"))!;
    expect(speechSpans(rule.text, rule.language).filter((span) => span.language === "fr-FR").map((span) => span.text.trim()))
      .toEqual(["parl-", "-e", "parler"]);
  });

  it("keeps a full-size lesson at five to seven minutes and ends on the rule", () => {
    const topic = grammarTopics("de-DE", "A2").find((item) => item.id === "de-modals")!;
    for (const level of ["A1", "A2", "B1"] as const) {
      const segments = shapeGrammarLesson(fullLesson, {
        topic: { ...topic, level }, level, nativeLanguage: "en-US", targetLanguage: "de-DE",
        priorReviews: [{ text: "Danke.", translation: "Thanks." }, { text: "Guten Morgen.", translation: "Good morning." }],
      })!.segments;
      expect(durationMs(segments)).toBeGreaterThan(5 * 60_000);
      expect(durationMs(segments)).toBeLessThan(7 * 60_000);
      // The modeled lines are not drilled again straight after the rule.
      const ruleAt = segments.findIndex((segment) => segment.phase === "rule");
      const asked = segments.slice(ruleAt).filter((segment) => segment.phase === "answer").map((segment) => segment.text);
      expect(asked).not.toContain(fullLesson.hook.text);
      expect(segments.at(-2)).toMatchObject({ phase: "recap", text: fullLesson.rule });
      expect(firstTriesFollowModels(segments)).toBe(true);
      expect(grammarPromptsAreClear(segments)).toBe(true);
    }
  });

  it("scales thinking time with the level and uses every drill and application the model gives", () => {
    const topic = grammarTopics("fr-FR", "A1").find((item) => item.id === "fr-er-verbs")!;
    const examples = [
      { text: "Je parle.", translation: "I speak." },
      { text: "Tu parles.", translation: "You speak." },
      { text: "Elle parle.", translation: "She speaks." },
    ];
    const source = {
      title: "Saying who is speaking",
      goal: "Say who is speaking in French.",
      hook: examples[0],
      examples: examples.slice(1),
      noticeCue: "Listen for what changes when you talk to a friend.",
      notice: "You hear the subject change.",
      rule: "Use the matching subject and verb form for each person.",
      usageTip: "With a friend, use the informal form. This extra detail goes beyond the lesson.",
      drills: [...examples, { text: "Il parle.", translation: "He speaks." }, { text: "On parle.", translation: "People speak." }],
      recombinations: [
        { text: "Je parle avec elle.", translation: "I speak with her." },
        { text: "Je parle avec lui.", translation: "I speak with him." },
      ],
    };
    const build = (level: "A1" | "C1") => shapeGrammarLesson(source, {
      topic, level, nativeLanguage: "en-US", targetLanguage: "fr-FR",
    })!.segments;
    const a1 = build("A1");
    const c1 = build("C1");
    expect(a1[0]?.text).toBe(source.goal);
    // Three examples repeated after the teacher, then the two new drills after the rule.
    expect(a1.filter((part) => part.phase === "answer")).toHaveLength(5);
    expect(c1.filter((part) => part.phase === "answer")).toHaveLength(5);
    const recall = (parts: typeof a1) => parts.find((part) => part.phase === "review" && part.pauseAfterMs)!.pauseAfterMs!;
    expect(recall(a1)).toBeGreaterThan(recall(c1));
    expect(a1.find((part) => part.phase === "notice" && part.kind === "drill")?.pauseAfterMs)
      .toBeGreaterThan(c1.find((part) => part.phase === "notice" && part.kind === "drill")!.pauseAfterMs!);
    expect(a1.filter((part) => part.phase === "usage").map((part) => part.text)).toEqual(["With a friend, use the informal form."]);
    // The application is new, so the teacher says it, explains it, and says it again for the learner to repeat.
    expect(c1.filter((part) => part.phase === "recombine" && part.language === "fr-FR" && part.kind === "drill")).toHaveLength(1);
    expect(c1.filter((part) => part.phase === "recombine" && part.kind === "example")).toHaveLength(2);
    // The lesson ends on the rule, then the goodbye.
    expect(a1.at(-2)).toMatchObject({ phase: "recap", text: source.rule });
    expect(firstTriesFollowModels(a1) && firstTriesFollowModels(c1)).toBe(true);
    expect(grammarPromptsAreClear(a1) && grammarPromptsAreClear(c1)).toBe(true);
  });
  it("never cuts \"lang\" markup into pieces and drops a piece from the middle of the sentence", () => {
    const topic = grammarTopics("de-DE", "A2").find((item) => item.id === "de-modals")!;
    const source = {
      title: "Modal verbs",
      goal: "Say what you have to do.",
      // The model wrapped the whole sentence in its own language, and gave a piece from the middle.
      hook: {
        text: "[[lang:de-DE]]Ich muss heute lange arbeiten.[[/lang]]", translation: "I have to work late today.",
        chunks: [{ text: "Ich muss", translation: "I must" }],
      },
      examples: [
        { text: "[[lang:de-DE]]Du musst morgen sehr früh aufstehen.[[/lang]]", translation: "You have to get up very early tomorrow." },
        { text: "Er kann sehr gut kochen.", translation: "He can cook very well." },
        { text: "Wir wollen ins Kino gehen.", translation: "We want to go to the cinema." },
      ],
      noticeCue: "Where does the second verb go?",
      notice: "The second verb goes to the end.",
      rule: "The modal is second and the other verb goes to the end.",
      drills: [{ answer: "Sie kann gut schwimmen.", translation: "She can swim well." }],
    };
    const a2 = shapeGrammarLesson(source, { topic, level: "A2", nativeLanguage: "en-US", targetLanguage: "de-DE" })!.segments;
    const pieces = a2.filter((segment) => segment.phase === "buildup" && segment.kind === "drill").map((segment) => segment.text);
    expect(pieces.length).toBeGreaterThan(0);
    expect(pieces.join(" ")).not.toMatch(/\blang\b|\[\[/u);
    expect(pieces).not.toContain("Ich muss");
    expect(pieces.slice(0, 2)).toEqual(["arbeiten", "heute lange arbeiten"]);
  });
  it("breaks long sentences into pieces from the end at lower levels, says and explains each piece, and skips pieces at B2", () => {
    const topic = grammarTopics("de-DE", "A2").find((item) => item.id === "de-modals")!;
    const source = {
      title: "Modal verbs",
      goal: "Say what you have to do.",
      hook: {
        text: "Ich muss heute lange arbeiten.", translation: "I have to work late today.",
        chunks: [{ text: "lange arbeiten", translation: "work late" }, { text: "heute lange arbeiten", translation: "work late today" }],
      },
      examples: [
        {
          text: "Du musst morgen früh aufstehen.", translation: "You have to get up early tomorrow.",
          // A piece that is not cut from its own sentence is never drilled.
          chunks: [{ text: "früh aufstehen", translation: "get up early" }, { text: "Kaffee trinken", translation: "drink coffee" }],
        },
        { text: "Er kann sehr gut kochen.", translation: "He can cook very well." },
        { text: "Wir wollen ins Kino gehen.", translation: "We want to go to the cinema." },
      ],
      noticeCue: "Where does the second verb go?",
      notice: "The second verb goes to the end.",
      rule: "The modal is second and the other verb goes to the end.",
      drills: [{ answer: "Sie kann gut schwimmen.", translation: "She can swim well." }],
    };
    const build = (level: "A2" | "B2") => shapeGrammarLesson(source, { topic, level, nativeLanguage: "en-US", targetLanguage: "de-DE" })!.segments;
    const a2 = build("A2");
    expect(a2.every((segment) => segment.speaker === "teacher")).toBe(true);
    // The teacher says the piece, explains it, asks the learner to repeat, says it again, then once more after the pause.
    const piece = a2.findIndex((segment) => segment.phase === "buildup" && segment.kind === "example" && segment.text === "lange arbeiten");
    expect(a2[piece]?.pauseAfterMs).toBeUndefined();
    expect(lessonDisplayText(a2[piece + 1]!.text)).toBe('lange arbeiten means "work late".');
    expect(a2[piece + 1]?.text).toContain("[[lang:de-DE]]lange arbeiten[[/lang]]");
    expect(a2[piece + 2]?.text).toBe("Repeat after me.");
    expect(a2[piece + 3]).toMatchObject({ kind: "example", text: "lange arbeiten" });
    expect(a2[piece + 3]?.pauseAfterMs).toBeGreaterThan(0);
    expect(a2[piece + 4]).toMatchObject({ kind: "drill", text: "lange arbeiten" });
    // Pieces come only after the whole sentence was said and explained, and the whole sentence is repeated last.
    const hook = a2.findIndex((segment) => segment.phase === "hook" && segment.kind === "example");
    expect(lessonDisplayText(a2[hook + 1]!.text)).toBe('That means "I have to work late today".');
    expect(hook).toBeLessThan(piece);
    const pieces = a2.filter((segment) => segment.phase === "buildup" && segment.kind === "drill").map((segment) => segment.text);
    expect(pieces).not.toContain("Kaffee trinken");
    expect(pieces.slice(0, 3)).toEqual(["lange arbeiten", "heute lange arbeiten", "früh aufstehen"]);
    // A2 breaks down at most three sentences, so the fourth example is said whole.
    expect(pieces.some((text) => text.includes("Kino"))).toBe(false);
    expect(firstTriesFollowModels(a2)).toBe(true);
    expect(grammarPromptsAreClear(a2)).toBe(true);
    // B2 says every sentence whole.
    const b2 = build("B2");
    expect(b2.some((segment) => segment.phase === "buildup")).toBe(false);
    expect(firstTriesFollowModels(b2)).toBe(true);
    expect(grammarPacing.A1.buildups).toBeGreaterThan(grammarPacing.B1.buildups);
    expect(grammarPacing.B2.buildups + grammarPacing.C1.buildups).toBe(0);
  });
});
