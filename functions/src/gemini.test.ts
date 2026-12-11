import { FinishReason, HarmBlockThreshold, HarmCategory } from "@google/genai";
import { germanCurriculum } from "@resolingo/shared";
import { describe, expect, it, vi } from "vitest";
import { generateLessonContent, lessonGenerationConfig, type LessonModelClient } from "./gemini.js";
import { PIECE_CHECK_INSTRUCTION } from "./piece-meanings.js";

function lesson(topic: string) {
  return {
    title: "Coffee shop greetings",
    topic,
    summary: "Practice a short cafe greeting and order.",
    segments: Array.from({ length: 8 }, (_, index) => ({
      id: `s${index + 1}`,
      kind: index === 7 ? "recap" : "dialogue",
      speaker: index % 2 === 0 ? "speakerA" : "speakerB",
      language: index % 2 === 0 ? "de-DE" : "en-US",
      text: `Line ${index + 1} of the cafe lesson.`,
      translation: `Meaning ${index + 1}.`,
    })),
  };
}

function client(responses: Array<{ text?: string; blocked?: boolean }>): LessonModelClient & { contents: string[] } {
  const contents: string[] = [];
  return {
    contents,
    generateContent: vi.fn(async (request) => {
      // The piece meaning check is its own small call; these tests only follow lesson attempts.
      if (request.config.systemInstruction === PIECE_CHECK_INSTRUCTION) return { text: "{\"items\": []}", candidates: [{ finishReason: FinishReason.STOP }] };
      contents.push(typeof request.contents === "string" ? request.contents : JSON.stringify(request.contents));
      const next = responses[contents.length - 1] ?? { text: "" };
      if (next.blocked) {
        return { text: undefined, candidates: [{ finishReason: FinishReason.SAFETY }] };
      }
      return { text: next.text ?? "", candidates: [{ finishReason: FinishReason.STOP }] };
    }),
  };
}

const input = {
  type: "conversation" as const,
  nativeLanguage: "en-US" as const,
  targetLanguage: "de-DE" as const,
  level: "A1" as const,
  recentTopics: ["Ordering coffee"],
};

describe("Gemini lesson generation", () => {
  it("reviews the learner’s role, checks listening, and keeps independent assessments out of the lesson", async () => {
    const goal = germanCurriculum.A1.find(({ id }) => id === "de-a1-price")!;
    const body = {
      title: "Buying bread",
      summary: "Ask for the price of a loaf.",
      conversationSkill: "everyday",
      listenCheck: { line: "Drei Euro.", cue: "How much was the loaf?", meaning: "Three euros." },
      lines: [
        { speaker: "speakerA", text: "Guten Morgen!", translation: "Good morning!" },
        { speaker: "speakerB", text: "Was möchten Sie?", translation: "What would you like?" },
        { speaker: "speakerA", text: goal.model.text, translation: "A loaf of bread, please." },
        { speaker: "speakerB", text: "Drei Euro.", translation: "Three euros." },
        { speaker: "speakerA", text: "Danke!", translation: "Thanks!" },
      ],
    };
    const model = client([
      { text: JSON.stringify(lesson("A topic outside the curriculum")) },
      { text: JSON.stringify(body) },
    ]);
    const result = await generateLessonContent({
      ...input, curriculum: goal, curriculumFocus: { mode: "reinforce", variant: 1 },
    }, model);
    expect(model.contents[1]).toContain(goal.model.text);
    expect(result.conversationSkill).toBe("shop-and-pay");
    expect(model.contents[1]).toContain("Consolidation");
    expect(result.curriculumReview).toMatchObject({ prompt: goal.transfer.prompt, translation: goal.transfer.english });
    expect(result.curriculumReview?.listening).toHaveLength(2);
    expect(result.segments).toContainEqual(expect.objectContaining({ phase: "listen-check", text: "How much was the loaf?" }));
    for (const task of result.curriculumReview?.listening ?? []) {
      expect(result.segments.some((part) => part.text === task.text)).toBe(false);
    }
    expect(result.segments).toContainEqual(expect.objectContaining({ kind: "drill", text: goal.model.text, translation: goal.model.english }));
    expect(result.segments.some((part) => part.kind === "drill" && part.speaker === "speakerB")).toBe(false);
  });

  it("lets the builder invent a new situation after the first lesson, sized to the learner's strength", async () => {
    const goal = germanCurriculum.A1.find(({ id }) => id === "de-a1-price")!;
    const line = "Wie viel kosten die Äpfel?";
    const situation = "A market stall, asking the vendor what apples cost.";
    const body = {
      title: "Am Markt",
      summary: "Ask what apples cost at a market stall.",
      situation,
      conversationSkill: "everyday",
      listenCheck: { line: "Zwei Euro das Kilo.", cue: "How much is a kilo?", meaning: "Two euros." },
      lines: [
        { speaker: "speakerA", text: "Guten Tag!", translation: "Hello!" },
        { speaker: "speakerB", text: "Was darf es sein?", translation: "What can I get you?" },
        { speaker: "speakerA", text: line, translation: "How much are the apples?" },
        { speaker: "speakerB", text: "Zwei Euro das Kilo.", translation: "Two euros a kilo." },
        { speaker: "speakerA", text: "Danke!", translation: "Thanks!" },
      ],
    };
    const earlier = "A kiosk at the station, asking about a newspaper.";
    const model = client([{ text: JSON.stringify(body) }]);
    const result = await generateLessonContent({
      ...input, curriculum: goal, curriculumFocus: { mode: "apply", stretch: "far", earlier: [earlier] },
    }, model);
    expect(model.contents).toHaveLength(1);
    expect(model.contents[0]).toContain("Invent the situation yourself");
    expect(model.contents[0]).toContain("less expected place");
    expect(model.contents[0]).toContain(`Earlier lessons on this objective were set in: ${goal.scene}; ${earlier}`);
    expect(model.contents[0]).toContain("Do not copy it");
    expect(model.contents[0]).not.toContain("must appear verbatim");
    expect(result.situation).toBe(situation);
    expect(result.segments).toContainEqual(expect.objectContaining({ kind: "drill", text: line }));
    expect(result.segments.some((part) => part.text === goal.model.text)).toBe(false);
  });

  it("keeps a struggling learner near familiar ground", async () => {
    const goal = germanCurriculum.A1.find(({ id }) => id === "de-a1-price")!;
    const model = client([{ text: "{}" }, { text: "{}" }]);
    await expect(generateLessonContent({
      ...input, curriculum: goal, curriculumFocus: { mode: "reinforce", stretch: "near" },
    }, model)).rejects.toThrow();
    expect(model.contents[0]).toContain("change only the objects, the people, and the numbers");
  });

  it("uses the curriculum grammar point and validates a localized transfer prompt", async () => {
    const goal = germanCurriculum.A1.find(({ id }) => id === "de-a1-price")!;
    const curriculumReview = { prompt: "Au marché, demande le prix du fromage.", translation: "Combien coûte le fromage ?" };
    const body = {
      title: "Demander un prix",
      hook: { text: goal.model.text, translation: "Combien coûte le pain ?" },
      examples: [{ text: "Wie viel kostet der Tee?", translation: "Combien coûte le thé ?" }],
      goal: "Aujourd’hui, on apprend à demander un prix.",
      notice: "Écoute comment la question commence.",
      rule: "Les mots interrogatifs ouvrent la question. Le verbe vient ensuite.",
      closing: "Essaie au marché.",
    };
    const model = client([{ text: JSON.stringify(body) }, { text: JSON.stringify({ ...body, curriculumReview }) }]);
    const result = await generateLessonContent({ ...input, type: "grammar", nativeLanguage: "fr-FR", curriculum: goal }, model);
    expect(result.ruleId).toBe("de-w-questions");
    expect(result.curriculumReview).toEqual(curriculumReview);
    expect(result.segments.some((part) => part.phase === "hook" && part.text === goal.model.text)).toBe(true);
  });

  it("asks Vertex for JSON mode with medium safety filters and no response schema", () => {
    const config = lessonGenerationConfig();
    expect(config.responseMimeType).toBe("application/json");
    expect(config.systemInstruction).toContain("speak has 4 to 6 conversational recall cues");
    for (const type of ["conversation", "grammar", "phrase"] as const) {
      expect(lessonGenerationConfig(type).systemInstruction).toContain("Stay on this lesson's script.");
      expect(lessonGenerationConfig(type).systemInstruction).toContain("audio-only lesson");
    }
    expect(config.systemInstruction).toContain("four or five turns");
    expect(config.systemInstruction).toContain("Never refer to earlier lessons inside the dialogue");
    expect(config.systemInstruction).toContain("Practise all lines unless a learner role is assigned");
    expect(config.systemInstruction).toContain("Pimsleur method");
    expect(config.systemInstruction).toContain("[[lang:BCP-47]]");
    expect(config.systemInstruction).toContain("speakerNames");
    expect(config.responseJsonSchema).toBeUndefined();
    expect(config.responseSchema).toBeUndefined();
    expect(config.thinkingConfig).toBeUndefined();
    expect(config.safetySettings).toEqual([
      HarmCategory.HARM_CATEGORY_HARASSMENT,
      HarmCategory.HARM_CATEGORY_HATE_SPEECH,
      HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
      HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
    ].map((category) => ({ category, threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE })));
  });

  it("unwraps a JSON string and fills a missing topic and summary from the title", async () => {
    const body = lesson("Market morning");
    delete (body as { topic?: string }).topic;
    delete (body as { summary?: string }).summary;
    body.title = "Market morning";
    const model = client([{ text: JSON.stringify(JSON.stringify(body)) }]);
    const result = await generateLessonContent(input, model);
    expect(result.title).toBe("Market morning");
    expect(result.topic).toBe("Market morning");
    expect(result.summary).toBe("Market morning");
  });

  it("returns the first schema-valid lesson and does not send the user id", async () => {
    const model = client([{ text: JSON.stringify(lesson("Buying a train ticket")) }]);
    const result = await generateLessonContent(input, model);
    expect(result.topic).toBe("Buying a train ticket");
    expect(result.speakerNames).toEqual({ teacher: "Mira", speakerA: "Lukas", speakerB: "Anna" });
    expect(model.contents).toHaveLength(1);
    expect(model.contents[0]).toContain("teaching=en-US, target=de-DE");
    expect(model.contents[0]).toContain("learner of German");
    expect(model.contents[0]).not.toMatch(/users\/|firebase uid/i);
    expect(model.generateContent).toHaveBeenCalledWith(expect.objectContaining({
      model: "gemini-3.5-flash-lite",
      config: expect.objectContaining({ responseMimeType: "application/json" }),
    }));
  });

  it("stores only spoken single words with their own gloss and category", async () => {
    const model = client([{ text: JSON.stringify({
      title: "Coffee at the station",
      topic: "Ordering a drink at the station",
      summary: "Order a drink to go.",
      lines: [
        { speaker: "speakerA", text: "Guten Morgen!", translation: "Good morning!" },
        { speaker: "speakerB", text: "Was möchten Sie?", translation: "What would you like?" },
        { speaker: "speakerA", text: "Einen Kaffee, bitte.", translation: "A coffee, please." },
        { speaker: "speakerB", text: "Gern.", translation: "Of course." },
      ],
      vocabulary: [
        { text: "Einen Kaffee", translation: "A coffee", category: "food" },
        { text: "Kaffee", translation: "A coffee, please.", category: "food" },
        { text: "Kaffee", translation: "Coffee", category: "food" },
        { text: "Kuchen", translation: "Cake", category: "food" },
      ],
    }) }]);
    const result = await generateLessonContent(input, model);
    expect(result.vocabulary).toEqual([{ text: "Kaffee", translation: "Coffee", category: "food", verifiedWord: true }]);
  });

  describe("audio-only lessons", () => {
    const station = (lines: Array<{ speaker: string; text: string; translation: string }>, cues: Record<string, string> = {}) => JSON.stringify({
      title: "Coffee at the station",
      topic: "Ordering a drink at the station",
      summary: "Order a drink to go.",
      lines,
      cues,
    });
    const lines = [
      { speaker: "speakerA", text: "Guten Morgen!", translation: "Good morning!" },
      { speaker: "speakerB", text: "Was möchten Sie?", translation: "What would you like?" },
      { speaker: "speakerA", text: "Einen Kaffee, bitte.", translation: "A coffee, please." },
      { speaker: "speakerB", text: "Gern.", translation: "Of course." },
    ];

    it("drops a teacher line about a video without another model call", async () => {
      const model = client([{ text: station(lines, { welcome: "Listen to what Anna offers in the video." }) }]);
      const result = await generateLessonContent(input, model);
      expect(model.contents).toHaveLength(1);
      expect(result.segments.map((segment) => segment.text).join("\n")).not.toMatch(/video/i);
    });

    it("regenerates when a dialogue line itself talks about a video", async () => {
      const model = client([
        { text: station(lines.map((line, index) => index === 3 ? { ...line, text: "Gern, wie im Video.", translation: "Of course, like in the video." } : line)) },
        { text: station(lines) },
      ]);
      const result = await generateLessonContent(input, model);
      expect(model.contents).toHaveLength(2);
      expect(model.contents[1]).toContain("things an audio lesson does not have");
      expect(result.segments.map((segment) => `${segment.text} ${segment.translation ?? ""}`).join("\n")).not.toMatch(/video/i);
    });
  });

  describe("a Hindi learner's lesson", () => {
    const hindi = { ...input, nativeLanguage: "hi-IN" as const, recentTopics: [] };
    const hindiLines = [
      { speaker: "speakerA", text: "Guten Morgen!", translation: "सुप्रभात!" },
      { speaker: "speakerB", text: "Was möchten Sie?", translation: "आप क्या लेंगे?" },
      { speaker: "speakerA", text: "Einen Kaffee, bitte.", translation: "एक कॉफ़ी, कृपया।" },
      { speaker: "speakerB", text: "Gern.", translation: "ज़रूर।" },
    ];
    const cafe = (lines: Array<{ speaker: string; text: string; translation: string }>, extra: Record<string, unknown> = {}) => JSON.stringify({
      title: "स्टेशन पर कॉफ़ी",
      topic: "स्टेशन पर कॉफ़ी मँगाना",
      summary: "स्टेशन पर एक कॉफ़ी मँगाइए।",
      lines,
      cues: { welcome: "आज आप स्टेशन पर कॉफ़ी मँगाएँगे।", closing: "आज के लिए बस इतना।" },
      ...extra,
    });

    it("asks for every teaching line in Hindi and keeps a clean lesson in one call", async () => {
      const model = client([{ text: cafe(hindiLines) }]);
      const result = await generateLessonContent(hindi, model);
      expect(model.contents).toHaveLength(1);
      expect(model.contents[0]).toContain("Language rule");
      expect(model.contents[0]).toContain("Devanagari");
      expect(result.title).toBe("स्टेशन पर कॉफ़ी");
    });

    it("drops an English teacher note without another model call", async () => {
      const model = client([{ text: cafe(hindiLines, { usageTip: "This is the polite way to order in a German café." }) }]);
      const result = await generateLessonContent(hindi, model);
      expect(model.contents).toHaveLength(1);
      expect(result.segments.map((segment) => segment.text).join("\n")).not.toMatch(/polite way/);
    });

    it("regenerates once when a translation or the title is in English", async () => {
      const model = client([
        { text: cafe(hindiLines.map((line, index) => index === 2 ? { ...line, translation: "A coffee, please." } : line), { title: "Coffee at the station" }) },
        { text: cafe(hindiLines) },
      ]);
      const result = await generateLessonContent(hindi, model);
      expect(model.contents).toHaveLength(2);
      expect(model.contents[1]).toContain("write all of them in Hindi only");
      expect(result.title).toBe("स्टेशन पर कॉफ़ी");
      expect(result.segments.map((segment) => `${segment.translation ?? ""}`).join("\n")).not.toMatch(/coffee/i);
    });

    it("keeps the lesson rather than failing when the second try still has an English line", async () => {
      const english = hindiLines.map((line, index) => index === 2 ? { ...line, translation: "A coffee, please." } : line);
      const model = client([{ text: cafe(english) }, { text: cafe(english) }]);
      const result = await generateLessonContent(hindi, model);
      expect(model.contents).toHaveLength(2);
      expect(result.segments.length).toBeGreaterThan(0);
    });
  });

  it("repairs one malformed response, then accepts the next lesson", async () => {
    const model = client([
      { text: "not json" },
      { text: JSON.stringify(lesson("Asking for directions")) },
    ]);
    const result = await generateLessonContent(input, model);
    expect(result.topic).toBe("Asking for directions");
    expect(model.contents[1]).toContain("REPAIR");
  });

  it("regenerates a conversation when an A1 turn exceeds the level budget", async () => {
    const model = client([
      { text: JSON.stringify({
        title: "Asking the way",
        lines: [
          { speaker: "speakerA", text: "Könnten Sie mir bitte erklären, wie ich am schnellsten zu Fuß zum Hauptbahnhof komme?", translation: "Could you explain the fastest way to walk to the station?" },
          { speaker: "speakerB", text: "Immer geradeaus.", translation: "Straight ahead." },
        ],
      }) },
      { text: JSON.stringify(lesson("Asking for directions")) },
    ]);
    await expect(generateLessonContent(input, model)).resolves.toMatchObject({ topic: "Asking for directions" });
    expect(model.contents[0]).toContain("at most 10 words per turn");
    expect(model.contents[0]).toContain("phrases has one entry for every line");
    expect(model.contents[1]).toContain("REPAIR");
  });

  it("rejects a repeated topic and keeps the repaired lesson", async () => {
    const model = client([
      { text: JSON.stringify(lesson("ordering coffee")) },
      { text: JSON.stringify(lesson("Lost luggage")) },
    ]);
    await expect(generateLessonContent(input, model)).resolves.toMatchObject({ topic: "Lost luggage" });
  });

  it("retries once after a safety block", async () => {
    const model = client([
      { blocked: true },
      { text: JSON.stringify(lesson("Weekend market")) },
    ]);
    await expect(generateLessonContent(input, model)).resolves.toMatchObject({ topic: "Weekend market" });
  });

  it("retries when a raw conversation has no dialogue the shaper can teach", async () => {
    const raw = lesson("Unshaped lesson");
    raw.segments = raw.segments.map((segment) => ({ ...segment, speaker: "teacher" }));
    const model = client([
      { text: JSON.stringify(raw) },
      { text: JSON.stringify(lesson("Weekend market")) },
    ]);
    await expect(generateLessonContent(input, model)).resolves.toMatchObject({ topic: "Weekend market" });
    expect(model.contents).toHaveLength(2);
  });

  it("repairs an unclosed language tag and an unknown kind instead of discarding the lesson", async () => {
    const broken = lesson("Broken markup");
    broken.segments[2]!.text = "Speaker A says [[lang:de-DE]]Guten Tag";
    (broken.segments[2] as { kind: string }).kind = "welcome";
    (broken as { speakerNames?: unknown }).speakerNames = { teacher: "Mira", speakerA: "Lukas", speakerB: "Lukas" };
    const model = client([{ text: JSON.stringify(broken) }]);
    const result = await generateLessonContent(input, model);
    expect(result.topic).toBe("Broken markup");
    // The repaired tag wraps the line's own language, so it is dropped rather than left dangling.
    expect(result.segments.some((segment) => segment.text === "Lukas says Guten Tag")).toBe(true);
    expect(result.segments.some((segment) => segment.text.includes("[[lang:") && !segment.text.includes("[[/lang]]"))).toBe(false);
    expect(result.segments.some((segment) => (segment.pauseAfterMs ?? 0) > 6_000)).toBe(true);
    expect(result.speakerNames).toEqual({ teacher: "Mira", speakerA: "Lukas", speakerB: "Anna" });
    expect(model.contents).toHaveLength(1);
  });

  it("shapes a grammar lesson as one teacher, names the next unused point, and warms up with a due phrase", async () => {
    const model = client([{ text: JSON.stringify({
      title: "Sein in the present",
      summary: "Say who someone is with the present tense of sein.",
      hook: { text: "Ich bin müde.", translation: "I am tired." },
      examples: [
        { text: "Du bist müde.", translation: "You are tired." },
        { text: "Wir sind müde.", translation: "We are tired." },
      ],
      notice: "The form changes with the person.",
      rule: "Sein matches the person, and the verb stays the second idea.",
      mnemonic: "bin, bist, ist, sind.",
      drills: [
        { kind: "word", cue: "How would you say I am?", answer: "Ich bin", translation: "I am." },
        { kind: "word", cue: "How would you say you are?", answer: "Du bist", translation: "you are." },
        { kind: "phrase", cue: "How would you say I am tired?", answer: "Ich bin müde.", translation: "I am tired." },
        { kind: "sentence", cue: "How would you say We are ready?", answer: "Wir sind bereit.", translation: "We are ready." },
      ],
      checks: [{ cue: "Where does the verb go?", answer: "In second position." }],
      recombinations: [{ cue: "How would you say I am ready?", answer: "Ich bin bereit.", translation: "I am ready." }],
    }) }]);
    const result = await generateLessonContent({
      ...input,
      type: "grammar",
      recentTopics: ["Present tense of sein"],
      priorReviews: [{ speaker: "speakerA", text: "Danke.", translation: "Thanks.", language: "de-DE" }],
    }, model);
    expect(result.topic).toBe("Present tense of haben");
    expect(result.ruleId).toBe("de-haben");
    expect(result.segments.every((segment) => segment.speaker === "teacher")).toBe(true);
    expect(result.segments.filter((segment) => segment.phase === "warmup" && segment.language === "de-DE").map((segment) => segment.text))
      .toEqual(["Danke."]);
    expect(model.contents[0]).toContain("Present tense of haben");
    expect(model.contents[0]).toContain("no second speaker");
    expect(lessonGenerationConfig("grammar").systemInstruction).not.toContain("lines is an array of 4 to 6");
  });

  it("teaches the grammar point a lesson of the day planned, even if it was studied recently", async () => {
    const model = client([{ text: JSON.stringify({
      title: "Sein in the present",
      summary: "Say who someone is with the present tense of sein.",
      hook: { text: "Ich bin müde.", translation: "I am tired." },
      examples: [
        { text: "Du bist müde.", translation: "You are tired." },
        { text: "Wir sind müde.", translation: "We are tired." },
      ],
      notice: "The form changes with the person.",
      rule: "Sein matches the person, and the verb stays the second idea.",
      mnemonic: "bin, bist, ist, sind.",
      drills: [
        { kind: "word", cue: "How would you say I am?", answer: "Ich bin", translation: "I am." },
        { kind: "word", cue: "How would you say you are?", answer: "Du bist", translation: "you are." },
        { kind: "phrase", cue: "How would you say I am tired?", answer: "Ich bin müde.", translation: "I am tired." },
        { kind: "sentence", cue: "How would you say We are ready?", answer: "Wir sind bereit.", translation: "We are ready." },
      ],
      checks: [{ cue: "Where does the verb go?", answer: "In second position." }],
      recombinations: [{ cue: "How would you say I am ready?", answer: "Ich bin bereit.", translation: "I am ready." }],
    }) }]);
    const result = await generateLessonContent({
      ...input,
      type: "grammar",
      recentTopics: ["Present tense of sein"],
      plan: { kind: "daily", date: "2026-11-24", ruleId: "de-sein" },
    }, model);
    expect(result.ruleId).toBe("de-sein");
    expect(model.contents[0]).toContain("Teach exactly this point: Present tense of sein");
  });

  it("builds a teacher-only phrase lesson around the saved sentence", async () => {
    const model = client([{ text: JSON.stringify({
      title: "Buying a pair of shoes",
      topic: "I need to buy a pair of shoes",
      summary: "Practice asking for a pair of shoes and a few variations.",
      chunks: [
        { text: "Schuhe", translation: "shoes" },
        { text: "ein Paar Schuhe", translation: "a pair of shoes" },
      ],
      pattern: "After muss or möchte, the other verb goes to the end.",
      swaps: [
        { from: "shoes", to: "a jacket", focus: "eine Jacke", focusTranslation: "a jacket", answer: "Ich muss eine Jacke kaufen.", translation: "I need to buy a jacket" },
        { from: "shoes", to: "tickets", focus: "Tickets", focusTranslation: "tickets", answer: "Ich muss Tickets kaufen.", translation: "I need to buy tickets" },
      ],
      situations: [
        { setup: "You're in a shoe shop. The clerk asks what you're looking for.", focus: "möchte", focusTranslation: "would like", usage: "Möchte is the polite would like.", answer: "Ich möchte ein Paar Schuhe kaufen.", translation: "I would like to buy a pair of shoes" },
        { setup: "A friend asks why you're going into town.", focus: "noch", focusTranslation: "still", answer: "Ich muss noch Schuhe kaufen.", translation: "I still need to buy shoes" },
        { setup: "You're ordering online and you have to name what you need.", focus: "Ich brauche", focusTranslation: "I need", words: [{ text: "neue", translation: "new" }], answer: "Ich brauche neue Schuhe.", translation: "I need new shoes" },
      ],
      roleplay: { setup: "You're at the counter.", answer: "Ich möchte ein Paar Schuhe kaufen.", translation: "I would like to buy a pair of shoes" },
    }) }]);
    const result = await generateLessonContent({
      ...input,
      type: "phrase",
      level: "A2",
      priorReviews: [{ speaker: "speakerA", text: "Danke.", translation: "Thanks.", language: "de-DE" }],
      phrase: {
        phraseId: "phrase_ab12cd34",
        nativeText: "I need to buy a pair of shoes",
        translation: "Ich muss ein Paar Schuhe kaufen.",
        inputLanguage: "native",
      },
    }, model);
    expect(result.ruleId).toBe("phrase_ab12cd34");
    expect(result.segments.every((segment) => segment.speaker === "teacher")).toBe(true);
    expect(result.segments.some((segment) => segment.text.includes("Danke") || segment.phase === "warmup")).toBe(false);
    expect(result.segments.some((segment) => segment.text.includes("Ich muss eine Jacke kaufen."))).toBe(true);
    expect(model.contents[0]).toContain("Ich muss ein Paar Schuhe kaufen.");
    expect(lessonGenerationConfig("phrase").responseSchema).toBeUndefined();
    expect(lessonGenerationConfig("phrase").systemInstruction).toContain("Do not write a dialogue");
  });

  it("does not parse a raw segment lesson when the phrase shaper rejects it", async () => {
    const shoes = {
      title: "Buying a pair of shoes",
      topic: "I need to buy a pair of shoes",
      summary: "Practice asking for a pair of shoes and a few variations.",
      chunks: [
        { text: "Schuhe", translation: "shoes" },
        { text: "ein Paar Schuhe", translation: "a pair of shoes" },
      ],
      pattern: "After muss or möchte, the other verb goes to the end.",
      swaps: [
        { from: "shoes", to: "a jacket", focus: "eine Jacke", focusTranslation: "a jacket", answer: "Ich muss eine Jacke kaufen.", translation: "I need to buy a jacket" },
        { from: "shoes", to: "tickets", focus: "Tickets", focusTranslation: "tickets", answer: "Ich muss Tickets kaufen.", translation: "I need to buy tickets" },
      ],
      situations: [
        { setup: "You're in a shoe shop. The clerk asks what you're looking for.", focus: "möchte", focusTranslation: "would like", usage: "Möchte is the polite would like.", answer: "Ich möchte ein Paar Schuhe kaufen.", translation: "I would like to buy a pair of shoes" },
        { setup: "A friend asks why you're going into town.", focus: "noch", focusTranslation: "still", answer: "Ich muss noch Schuhe kaufen.", translation: "I still need to buy shoes" },
        { setup: "You're ordering online and you have to name what you need.", focus: "Ich brauche", focusTranslation: "I need", words: [{ text: "neue", translation: "new" }], answer: "Ich brauche neue Schuhe.", translation: "I need new shoes" },
      ],
      roleplay: { setup: "You're at the counter.", answer: "Ich möchte ein Paar Schuhe kaufen.", translation: "I would like to buy a pair of shoes" },
    };
    const phrase = {
      ...input,
      type: "phrase" as const,
      level: "A2" as const,
      phrase: {
        phraseId: "phrase_ab12cd34",
        nativeText: "I need to buy a pair of shoes",
        translation: "Ich muss ein Paar Schuhe kaufen.",
        inputLanguage: "native" as const,
      },
    };
    const recovered = client([{ text: JSON.stringify(lesson("Should not be used")) }, { text: JSON.stringify(shoes) }]);
    const result = await generateLessonContent(phrase, recovered);
    expect(result.ruleId).toBe("phrase_ab12cd34");
    expect(result.segments.some((segment) => segment.text.includes("Line 1"))).toBe(false);
    expect(recovered.contents).toHaveLength(2);
    expect(recovered.contents[1]).toContain("swaps_short");
    const rejected = client([{ text: JSON.stringify(lesson("Still raw")) }, { text: JSON.stringify(lesson("Still raw")) }]);
    await expect(generateLessonContent(phrase, rejected)).rejects.toThrow("MODEL_OUTPUT_INVALID");
    expect(rejected.contents).toHaveLength(2);
  });

  it("fails closed when both attempts are blocked or invalid", async () => {
    await expect(generateLessonContent(input, client([{ blocked: true }, { blocked: true }]))).rejects.toThrow("MODEL_OUTPUT_BLOCKED");
    await expect(generateLessonContent(input, client([{ text: "{}" }, { text: "nope" }]))).rejects.toThrow("MODEL_OUTPUT_INVALID");
  });
});
