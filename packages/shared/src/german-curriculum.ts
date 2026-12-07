import type { ConversationSkill } from "./conversation-skills.js";
import type { CefrLevel } from "./schemas.js";

type ModelLine = { text: string; english: string };
export type CurriculumGoal = {
  id: string;
  level: CefrLevel;
  title: string;
  skill: ConversationSkill;
  scene: string;
  ruleId: string;
  model: ModelLine;
  transfer: ModelLine & { prompt: string };
  source: string;
};

export const curriculumLevels = ["A1", "A2", "B1", "B2", "C1"] as const satisfies readonly CefrLevel[];

const bamf = "https://www.bamf.de/SharedDocs/Anlagen/DE/Integration/Integrationskurse/Kurstraeger/KonzepteLeitfaeden/rahmencurriculum-integrationskurs.pdf?__blob=publicationFile";
const b2 = "https://bfu.goethe.de/b2_mod_2MX6/sprechen.php";
const c1 = "https://www.goethe.de/pro/relaunch/prf/et/Handbuch_Pruefungsziele_Testbeschreibung_C1.pdf#page=42";

// Original Resolingo model lines and transfer tasks. The references calibrate the
// communicative outcome; they are not the source of the dialogue or the exercise.
export const germanCurriculum: Record<CefrLevel, readonly CurriculumGoal[]> = {
  A1: [
    {
      id: "de-a1-introduce", level: "A1", title: "Say where you’re from", skill: "meet-people",
      scene: "Meet a classmate before your first German class and exchange where you come from.",
      ruleId: "de-origin", source: bamf + "#page=54",
      model: { text: "Ich komme aus Spanien.", english: "I’m from Spain." },
      transfer: { prompt: "Introduce yourself to a new neighbor. Say you’re from Portugal.", text: "Ich komme aus Portugal.", english: "I’m from Portugal." },
    },
    {
      id: "de-a1-price", level: "A1", title: "Ask what something costs", skill: "shop-and-pay",
      scene: "At a bakery, ask what a loaf of bread costs and understand the price.",
      ruleId: "de-w-questions", source: bamf + "#page=125",
      model: { text: "Wie viel kostet das Brot?", english: "How much is the bread?" },
      transfer: { prompt: "You’re at a market. Ask how much the cheese costs.", text: "Wie viel kostet der Käse?", english: "How much is the cheese?" },
    },
    {
      id: "de-a1-order", level: "A1", title: "Order a drink", skill: "order-food",
      scene: "At a café counter, order one drink politely and acknowledge the reply.",
      ruleId: "de-accusative", source: "https://static.dw.com/downloads/59908342/nicos-weg-a1-b1-arbeitsbuch.pdf#page=4",
      model: { text: "Ich möchte einen Tee, bitte.", english: "I’d like a tea, please." },
      transfer: { prompt: "At a kiosk, ask for a coffee politely.", text: "Ich möchte einen Kaffee, bitte.", english: "I’d like a coffee, please." },
    },
    {
      id: "de-a1-travel", level: "A1", title: "Ask about a departure", skill: "get-around",
      scene: "At a station, ask what time your train leaves and listen for the time.",
      ruleId: "de-separable-a1", source: bamf + "#page=142",
      model: { text: "Wann fährt der Zug ab?", english: "When does the train leave?" },
      transfer: { prompt: "At a bus stop, ask when the bus leaves.", text: "Wann fährt der Bus ab?", english: "When does the bus leave?" },
    },
    {
      id: "de-a1-recent", level: "A1", title: "Say one thing you did yesterday", skill: "meet-people",
      scene: "A friend asks about yesterday. Say one thing you did using a familiar activity.",
      ruleId: "de-perfekt-a1", source: "https://static.dw.com/downloads/59835913/grammatikuebersicht-nicos-weg-a1.pdf#page=6",
      model: { text: "Ich habe gestern gearbeitet.", english: "I worked yesterday." },
      transfer: { prompt: "A classmate asks about yesterday. Say you studied.", text: "Ich habe gestern gelernt.", english: "I studied yesterday." },
    },
    {
      id: "de-a1-directions", level: "A1", title: "Ask where a place is", skill: "get-around",
      scene: "Ask a passerby where the station is and follow one simple direction.",
      ruleId: "de-where", source: bamf + "#page=143",
      model: { text: "Wo ist der Bahnhof?", english: "Where is the station?" },
      transfer: { prompt: "Ask a passerby where the pharmacy is.", text: "Wo ist die Apotheke?", english: "Where is the pharmacy?" },
    },
    {
      id: "de-a1-routine", level: "A1", title: "Describe a simple routine", skill: "everyday",
      scene: "Tell a classmate one thing you do in the morning and ask about their routine.",
      ruleId: "de-v2", source: "https://static.dw.com/downloads/59908342/nicos-weg-a1-b1-arbeitsbuch.pdf#page=4",
      model: { text: "Morgens trinke ich Tee.", english: "I drink tea in the morning." },
      transfer: { prompt: "Tell a classmate you read in the evening.", text: "Abends lese ich.", english: "I read in the evening." },
    },
    {
      id: "de-a1-clarify", level: "A1", title: "Ask someone to repeat something", skill: "ask-for-help",
      scene: "You missed a detail. Politely ask the other person to repeat it, then acknowledge the reply.",
      ruleId: "de-polite-modal", source: "https://www.goethe.de/pro/relaunch/prf/de/Pruefungsziele_Testbeschreibung_A1_SD1.pdf#page=70",
      model: { text: "Können Sie das bitte wiederholen?", english: "Could you repeat that, please?" },
      transfer: { prompt: "At a busy counter you missed the reply. Ask the person to speak more slowly.", text: "Können Sie bitte langsamer sprechen?", english: "Could you speak more slowly, please?" },
    },
    {
      id: "de-a1-personal", level: "A1", title: "Say who you are in a new situation", skill: "meet-people",
      scene: "Introduce yourself at a new course and say it is your first time there.",
      ruleId: "de-introduce-sein", source: bamf + "#page=54",
      model: { text: "Ich bin zum ersten Mal hier.", english: "It’s my first time here." },
      transfer: { prompt: "At a welcome event, say you are new here.", text: "Ich bin neu hier.", english: "I’m new here." },
    },
    {
      id: "de-a1-family", level: "A1", title: "Tell someone about your family", skill: "meet-people",
      scene: "Talk to a neighbor about your family. Give one simple detail and respond to theirs.",
      ruleId: "de-haben-family", source: "https://static.dw.com/downloads/59908342/nicos-weg-a1-b1-arbeitsbuch.pdf#page=4",
      model: { text: "Ich habe zwei Schwestern.", english: "I have two sisters." },
      transfer: { prompt: "Tell your neighbor you have two brothers.", text: "Ich habe zwei Brüder.", english: "I have two brothers." },
    },
    {
      id: "de-a1-missing", level: "A1", title: "Say what you don’t have", skill: "ask-for-help",
      scene: "In a classroom, explain that you don’t have something you need and respond when someone offers help.",
      ruleId: "de-negation", source: "https://www.goethe.de/pro/relaunch/prf/de/Pruefungsziele_Testbeschreibung_A1_SD1.pdf#page=105",
      model: { text: "Ich habe keinen Stift.", english: "I don’t have a pen." },
      transfer: { prompt: "Tell your classmate you don’t have any paper.", text: "Ich habe kein Papier.", english: "I don’t have any paper." },
    },
  ],
  A2: [
    {
      id: "de-a2-stock", level: "A2", title: "Ask if something is in stock", skill: "shop-and-pay",
      scene: "Call a clothing shop to check availability. Ask about one size and confirm the reply.",
      ruleId: "de-ob", source: bamf + "#page=125",
      model: { text: "Können Sie mir sagen, ob die Jacke noch da ist?", english: "Can you tell me if the jacket is still in stock?" },
      transfer: { prompt: "Call a bookshop and ask if the book is still in stock.", text: "Können Sie mir sagen, ob das Buch noch da ist?", english: "Can you tell me if the book is still in stock?" },
    },
    {
      id: "de-a2-reschedule", level: "A2", title: "Move an appointment", skill: "handle-appointments",
      scene: "Call a practice to change an appointment. Give a brief reason and accept one alternative time.",
      ruleId: "de-weil-a2", source: bamf + "#page=130",
      model: { text: "Ich kann am Montag nicht kommen, weil ich arbeiten muss.", english: "I can’t come on Monday because I have to work." },
      transfer: { prompt: "Call the hairdresser. Say you can’t come Tuesday because you have to work.", text: "Ich kann am Dienstag nicht kommen, weil ich arbeiten muss.", english: "I can’t come Tuesday because I have to work." },
    },
    {
      id: "de-a2-directions", level: "A2", title: "Ask how to get somewhere", skill: "get-around",
      scene: "Ask how to get to the station and confirm the first step of the route.",
      ruleId: "de-modals", source: bamf + "#page=143",
      model: { text: "Wie kann ich zum Bahnhof kommen?", english: "How can I get to the station?" },
      transfer: { prompt: "Ask a passerby how you can get to the museum.", text: "Wie kann ich zum Museum kommen?", english: "How can I get to the museum?" },
    },
    {
      id: "de-a2-weekend", level: "A2", title: "Tell someone where you went", skill: "meet-people",
      scene: "Chat with a colleague about the weekend and say where you went.",
      ruleId: "de-perfekt-sein", source: "https://static.dw.com/downloads/59908342/nicos-weg-a1-b1-arbeitsbuch.pdf#page=4",
      model: { text: "Am Samstag bin ich ans Meer gefahren.", english: "On Saturday I went to the seaside." },
      transfer: { prompt: "Tell a friend you went to Berlin on Sunday.", text: "Am Sonntag bin ich nach Berlin gefahren.", english: "On Sunday I went to Berlin." },
    },
    {
      id: "de-a2-plan", level: "A2", title: "Agree on a time to meet", skill: "make-plans",
      scene: "Arrange to meet a friend. Suggest a time and respond when they offer a different one.",
      ruleId: "de-time-plans", source: "https://bfu.goethe.de/a2_mod_2MX5/sprechen.php",
      model: { text: "Können wir uns am Freitag um sechs treffen?", english: "Can we meet on Friday at six?" },
      transfer: { prompt: "Suggest meeting a friend on Saturday at two.", text: "Können wir uns am Samstag um zwei treffen?", english: "Can we meet on Saturday at two?" },
    },
  ],
  B1: [
    {
      id: "de-b1-exchange", level: "B1", title: "Explain a fault and ask for an exchange", skill: "shop-and-pay",
      scene: "Return an item that you bought yesterday. Explain the problem and ask for an exchange.",
      ruleId: "de-relative", source: bamf + "#page=127",
      model: { text: "Kann ich die Lampe umtauschen, die ich gestern gekauft habe? Sie funktioniert nicht.", english: "Can I exchange the lamp I bought yesterday? It doesn’t work." },
      transfer: { prompt: "You bought a radio yesterday and it doesn’t work. Explain and ask to exchange it.", text: "Kann ich das Radio umtauschen, das ich gestern gekauft habe? Es funktioniert nicht.", english: "Can I exchange the radio I bought yesterday? It doesn’t work." },
    },
    {
      id: "de-b1-plan", level: "B1", title: "Suggest a backup plan", skill: "make-plans",
      scene: "Plan an outing with a friend. Suggest an alternative if the weather changes.",
      ruleId: "de-wenn", source: "https://bfu.goethe.de/b1_mod/sprechen.php",
      model: { text: "Wenn es regnet, können wir ins Kino gehen.", english: "If it rains, we can go to the cinema." },
      transfer: { prompt: "You’re planning a picnic. Suggest going to a café if it rains.", text: "Wenn es regnet, können wir in ein Café gehen.", english: "If it rains, we can go to a café." },
    },
    {
      id: "de-b1-travel-problem", level: "B1", title: "Explain why you missed a connection", skill: "get-around",
      scene: "At a travel desk, explain why you missed a connection and find out what to do next.",
      ruleId: "de-weil", source: bamf + "#page=144",
      model: { text: "Ich habe den Anschluss verpasst, weil mein Zug Verspätung hatte.", english: "I missed the connection because my train was delayed." },
      transfer: { prompt: "Tell the agent you missed your train because your bus was delayed.", text: "Ich habe den Zug verpasst, weil mein Bus Verspätung hatte.", english: "I missed the train because my bus was delayed." },
    },
    {
      id: "de-b1-advice", level: "B1", title: "Give a friend practical advice", skill: "ask-for-help",
      scene: "A friend is unsure how to follow up after applying for a job. Offer one concrete suggestion.",
      ruleId: "de-wurde", source: "https://static.dw.com/downloads/59838242/grammatikuebersicht-nicos-weg-b1.pdf#page=2",
      model: { text: "An deiner Stelle würde ich morgen anrufen.", english: "If I were you, I’d call tomorrow." },
      transfer: { prompt: "A friend lost a receipt. Suggest writing to customer service.", text: "An deiner Stelle würde ich dem Kundenservice schreiben.", english: "If I were you, I’d write to customer service." },
    },
  ],
  B2: [
    {
      id: "de-b2-tradeoff", level: "B2", title: "Weigh two solutions and give a preference", skill: "shop-and-pay",
      scene: "A shop offers repair or replacement. Weigh one benefit against one drawback and state your preference.",
      ruleId: "de-zwar-aber", source: b2,
      model: { text: "Eine Reparatur dauert zwar länger, aber sie ist günstiger. Deshalb würde ich sie vorziehen.", english: "Repair takes longer, but it’s cheaper. That’s why I’d prefer it." },
      transfer: { prompt: "Choose between a fast delivery and a cheaper one. Acknowledge the wait and explain why you prefer the cheaper option.", text: "Die günstigere Lieferung dauert zwar länger, aber ich habe es nicht eilig.", english: "The cheaper delivery takes longer, but I’m not in a hurry." },
    },
    {
      id: "de-b2-negotiate", level: "B2", title: "Propose a compromise at work", skill: "make-plans",
      scene: "You and a colleague disagree about a deadline. Propose a compromise and explain the benefit.",
      ruleId: "de-konjunktiv-ii", source: b2,
      model: { text: "Wenn wir die Frist um einen Tag verlängern würden, hätten wir genug Zeit für die Prüfung.", english: "If we extended the deadline by a day, we’d have enough time to check everything." },
      transfer: { prompt: "Suggest moving a meeting to Friday so everyone can attend.", text: "Wenn wir das Treffen auf Freitag verschieben würden, könnten alle teilnehmen.", english: "If we moved the meeting to Friday, everyone could attend." },
    },
    {
      id: "de-b2-process", level: "B2", title: "Explain what needs to happen next", skill: "everyday",
      scene: "Explain one required step in a handover to a colleague and respond to a follow-up.",
      ruleId: "de-passive-modal", source: b2,
      model: { text: "Der Entwurf muss noch geprüft werden, bevor wir ihn verschicken.", english: "The draft still needs to be checked before we send it." },
      transfer: { prompt: "Tell a colleague the equipment has to be checked before it can be used.", text: "Die Geräte müssen geprüft werden, bevor sie benutzt werden dürfen.", english: "The equipment has to be checked before it can be used." },
    },
    {
      id: "de-b2-report", level: "B2", title: "Pass on what someone said", skill: "everyday",
      scene: "Relay a short update from a colleague and make clear whose claim it is.",
      ruleId: "de-reported", source: b2,
      model: { text: "Die Kollegin sagt, der Termin sei bestätigt.", english: "Our colleague says the appointment is confirmed." },
      transfer: { prompt: "Relay a colleague’s statement that the form is already filled in.", text: "Der Kollege sagt, das Formular sei schon ausgefüllt.", english: "Our colleague says the form is already filled in." },
    },
  ],
  C1: [
    {
      id: "de-c1-concede", level: "C1", title: "Acknowledge an objection and defend your position", skill: "everyday",
      scene: "Discuss repair versus replacement. Acknowledge a reasonable objection and explain when your position still holds.",
      ruleId: "de-concession", source: c1,
      model: { text: "Auch wenn die Reparatur zunächst teurer ist, kann sie sich bei hochwertigen Geräten langfristig lohnen.", english: "Even if repair costs more initially, it can pay off in the long run for high-quality appliances." },
      transfer: { prompt: "In a transport discussion, concede that a new bus route costs money and explain who would benefit.", text: "Auch wenn die neue Buslinie Geld kostet, würde sie Menschen ohne Auto den Arbeitsweg erleichtern.", english: "Even if the new bus route costs money, it would make commuting easier for people without a car." },
    },
    {
      id: "de-c1-qualify", level: "C1", title: "Separate a likely explanation from a fact", skill: "everyday",
      scene: "Discuss why a report’s figures changed. State a plausible explanation with the right degree of certainty.",
      ruleId: "de-modal-subjective", source: c1,
      model: { text: "Der Unterschied dürfte auf die neue Erhebungsmethode zurückzuführen sein.", english: "The difference is likely due to the new data collection method." },
      transfer: { prompt: "The shop hasn’t received an order. Suggest that it probably went to the wrong address.", text: "Die Bestellung dürfte an die falsche Adresse gegangen sein.", english: "The order likely went to the wrong address." },
    },
    {
      id: "de-c1-register", level: "C1", title: "Give a formal spoken update", skill: "everyday",
      scene: "Brief a group after a meeting. Give a concise formal reason for a change and invite a question.",
      ruleId: "de-nominal-style", source: c1,
      model: { text: "Aufgrund der unerwarteten Verzögerung verschieben wir den Beginn um zwei Wochen.", english: "Due to the unexpected delay, we’re moving the start back by two weeks." },
      transfer: { prompt: "At a briefing, explain formally that the workshop is moving online because a room isn’t available.", text: "Aufgrund fehlender Räume findet der Workshop online statt.", english: "Due to a lack of room availability, the workshop will take place online." },
    },
    {
      id: "de-c1-retrospect", level: "C1", title: "Explain how a past outcome could have changed", skill: "make-plans",
      scene: "Review a project setback. Explain what would have happened under a different condition and suggest one lesson for next time.",
      ruleId: "de-hypothetical", source: c1,
      model: { text: "Hätten wir früher Rückmeldung eingeholt, wäre uns das Problem vor der Veröffentlichung aufgefallen.", english: "Had we asked for feedback earlier, we would have noticed the problem before publication." },
      transfer: { prompt: "At a debrief, explain that an earlier reminder would have prevented a missed deadline.", text: "Hätten wir früher daran erinnert, hätten wir die Frist eingehalten.", english: "Had we reminded everyone earlier, we would have met the deadline." },
    },
  ],
};

export function germanGoalById(goalId: string | undefined, level: CefrLevel): CurriculumGoal | undefined {
  return germanCurriculum[level].find((goal) => goal.id === goalId);
}

/** History is newest first. Cover the level once, then revisit the least recent goal. */
export function selectGermanGoal(level: CefrLevel, history: readonly string[], relatedGoalId?: string): CurriculumGoal {
  const goals = germanCurriculum[level];
  const related = germanGoalById(relatedGoalId, level);
  const uncovered = goals.filter((goal) => !history.includes(goal.id));
  if (uncovered.length) return uncovered.find((goal) => goal.id === related?.id) ?? uncovered[0]!;
  return goals.reduce((oldest, goal) => history.indexOf(goal.id) > history.indexOf(oldest.id) ? goal : oldest);
}
