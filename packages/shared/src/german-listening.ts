export type ListeningTask = { text: string; prompt: string; options: [string, string, string] };

function task(text: string, prompt: string, answer: string, other: string, distractor: string): ListeningTask {
  return { text, prompt, options: [answer, other, distractor] };
}

/** Two original situations per goal. Options are ordered by answer here and shuffled in review. */
export const germanListening: Readonly<Record<string, readonly [ListeningTask, ListeningTask]>> = {
  "de-a1-price": [
    task("Der Saft kostet vier Euro.", "How much is the juice?", "€4", "€3", "€5"),
    task("Das Brötchen kostet zwei Euro fünfzig.", "How much is the bread roll?", "€2.50", "€2.15", "€5.20"),
  ],
  "de-a1-order": [
    task("Die Suppe ist leider aus. Wir haben noch Salat.", "What can you still order?", "Salad", "Soup", "Bread"),
    task("Wir haben Tee, aber keinen Kaffee mehr.", "Which drink is available?", "Tea", "Coffee", "Juice"),
  ],
  "de-a1-travel": [
    task("Der Bus fährt um zehn Uhr fünfzehn ab.", "When does the bus leave?", "10:15", "10:50", "15:10"),
    task("Der Zug nach Köln fährt heute von Gleis drei.", "Which platform do you need?", "3", "2", "4"),
  ],
  "de-a1-directions": [
    task("Die Apotheke ist links, gleich neben der Bäckerei.", "What is next to the pharmacy?", "The bakery", "The station", "The bank"),
    task("Gehen Sie geradeaus. Die Post ist rechts.", "Which side is the post office on?", "Right", "Left", "Behind you"),
  ],
  "de-a2-stock": [
    task("Den Pullover haben wir noch in Blau. In Grün kommt er erst nächste Woche.", "Which color can you buy today?", "Blue", "Green", "Neither"),
    task("Größe vierzig ist ausverkauft. Den gleichen Schuh haben wir noch in Größe einundvierzig.", "Which size is available?", "41", "40", "42"),
  ],
  "de-a2-directions": [
    task("Nehmen Sie die Linie vier bis zum Markt. Dort steigen Sie in die Linie zwei um.", "Where do you change lines?", "At the market", "At the station", "At the museum"),
    task("Der Haupteingang ist heute zu. Den Eingang finden Sie hinter dem Gebäude.", "Where should you go to get in?", "Behind the building", "Through the main entrance", "Across the street"),
  ],
  "de-a2-reschedule": [
    task("Am Dienstag ist alles voll. Ich kann Ihnen am Donnerstag um elf einen Termin anbieten.", "When is the new appointment?", "Thursday at 11", "Tuesday at 11", "Thursday at 10"),
    task("Morgen Vormittag geht es leider nicht. Wäre morgen Nachmittag um drei möglich?", "What time is offered instead?", "Tomorrow at 3 p.m.", "Tomorrow morning", "Today at 3 p.m."),
  ],
  "de-a2-plan": [
    task("Am Freitag arbeite ich bis acht. Am Samstag kann ich schon um sechs.", "Which time works for the friend?", "Saturday at six", "Friday at six", "Saturday at eight"),
    task("Der Film fängt um sieben an. Treffen wir uns eine halbe Stunde vorher am Kino?", "When would you meet?", "6:30", "7:00", "7:30"),
  ],
  "de-b1-exchange": [
    task("Wir können das Gerät sofort austauschen. Wenn Sie lieber Ihr Geld zurückmöchten, brauchen wir den Kassenbon.", "When is the receipt needed?", "For a refund", "For an immediate exchange", "For either option"),
    task("Das passende Ersatzgerät kommt erst nächste Woche. Eine Reparatur wäre bis Freitag möglich.", "Which option is available sooner?", "A repair", "A replacement", "Both at the same time"),
  ],
  "de-b1-travel-problem": [
    task("Ihren Anschluss erreichen Sie nicht mehr. Nehmen Sie den Zug um achtzehn Uhr, Ihre Fahrkarte gilt auch dafür.", "What should you do?", "Take the 18:00 train with the same ticket", "Buy a new ticket for 18:00", "Wait for the original connection"),
    task("Der Bus fährt heute nur bis zum Rathaus. Von dort bringt Sie ein Ersatzbus zum Flughafen.", "Where should you switch buses?", "At the town hall", "At the airport", "At the station"),
  ],
  "de-b1-plan": [
    task("Wenn es am Samstag regnet, können wir das Treffen im Vereinsheim machen. Den Grill lassen wir dann zu Hause.", "What is the backup plan?", "Meet indoors at the clubhouse", "Bring the grill indoors", "Cancel the meeting"),
    task("Falls der Raum am Mittwoch nicht frei ist, verschieben wir den Kurs auf Donnerstag. Die Uhrzeit bleibt gleich.", "Which detail stays the same?", "The time", "The day", "The room"),
  ],
  "de-b2-tradeoff": [
    task("Der Austausch wäre schneller. Bei der Reparatur bleibt allerdings die Garantie erhalten, deshalb würde ich die Wartezeit in Kauf nehmen.", "Why does the speaker prefer repair?", "It preserves the warranty", "It is faster", "It comes with a replacement"),
    task("Der günstigere Tarif klingt gut, solange man selten fährt. Wer täglich pendelt, spart auf Dauer mit dem Monatsticket.", "Who benefits from the monthly ticket?", "People commuting daily", "People who rarely travel", "Only weekend travelers"),
  ],
  "de-b2-negotiate": [
    task("Ganz verschieben würde ich das Treffen ungern. Wir könnten aber den ersten Teil heute besprechen und die Entscheidung nächste Woche treffen.", "What compromise is proposed?", "Discuss part today and decide next week", "Move the entire meeting", "Make the decision today"),
    task("Eine Woche mehr haben wir nicht. Wenn ihr den Entwurf bis Montag liefert, können wir die Rückmeldung aber auf Mittwoch legen.", "What can be moved to Wednesday?", "The feedback", "The draft delivery", "The final deadline"),
  ],
  "de-b2-process": [
    task("Die Dateien dürfen erst raus, wenn die Freigabe vorliegt. Die interne Prüfung allein reicht dafür nicht.", "What must happen before the files go out?", "Formal approval has to arrive", "The files must be renamed", "An internal check is enough"),
    task("Das Formular wird automatisch weitergeleitet, sobald Sie es unterschreiben. Eine zusätzliche Nachricht ist nur bei einer Änderung nötig.", "When do you need to send a separate message?", "If something changes", "Whenever you sign", "Before filling out the form"),
  ],
  "de-b2-report": [
    task("Der Hausmeister meint, der Aufzug sei wieder in Betrieb. Eine Bestätigung von der Wartungsfirma haben wir noch nicht.", "What has been independently confirmed?", "The update is still unconfirmed", "The maintenance company confirmed it", "The elevator is definitely still broken"),
    task("Die Leitung sagt, die Sitzung werde verschoben. Einen Ersatztermin hat sie bislang nicht bekannt gegeben.", "Which detail is still missing?", "The new date", "Whether it was postponed", "Who made the announcement"),
  ],
  "de-c1-concede": [
    task("Der Einwand zu den Kosten ist berechtigt. Er greift allerdings zu kurz, wenn man die Einsparungen über die gesamte Nutzungsdauer betrachtet.", "How does the speaker respond to the objection?", "Accepts it and brings in long-term savings", "Denies there are any costs", "Agrees that long-term savings are irrelevant"),
    task("Die Einführung wäre aufwendig, das räume ich ein. Entscheidend ist für mich jedoch, wie viel Zeit das Verfahren später spart.", "What matters most to the speaker?", "The time saved later", "The initial effort alone", "Avoiding any change"),
  ],
  "de-c1-qualify": [
    task("Der Rückgang dürfte mit dem neuen Verfahren zusammenhängen. Solange die Vergleichsdaten fehlen, würde ich daraus aber keine sichere Ursache ableiten.", "How certain is the explanation?", "Plausible but unconfirmed", "Proven by comparison data", "Explicitly ruled out"),
    task("Nach allem, was wir bisher wissen, könnte die Verzögerung auf einen Lieferengpass zurückgehen. Andere Ursachen sind damit noch nicht ausgeschlossen.", "What does the speaker claim?", "A bottleneck is one possible explanation", "A bottleneck is the only possible explanation", "There was no delay"),
  ],
  "de-c1-register": [
    task("Aufgrund ausstehender Rückmeldungen sehen wir von einer endgültigen Entscheidung ab und legen heute lediglich die nächsten Prüfschritte fest.", "What will be decided today?", "Only the next review steps", "The final decision", "Which feedback can be ignored"),
    task("Die Vorverlegung des Termins dient der Abstimmung vor dem Projektstart. An den übrigen Fristen ändert sich dadurch nichts.", "Why was the date moved earlier?", "To coordinate before the project starts", "To change the other deadlines", "To delay the project start"),
  ],
  "de-c1-retrospect": [
    task("Hätten wir die Zahlen vorher abgeglichen, wäre der Fehler aufgefallen, bevor die Meldung veröffentlicht wurde.", "What actually happened?", "The error was not caught before publication", "The figures were checked in advance", "The message was never published"),
    task("Wäre der Hinweis früher eingegangen, hätten wir den Ausfall noch verhindern können. So blieb nur, die Betroffenen zu informieren.", "What was still possible?", "Informing those affected", "Preventing the outage", "Getting the notice earlier"),
  ],
};
