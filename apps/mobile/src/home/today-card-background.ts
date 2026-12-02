import type { TodayCard } from "./today-hero";

export type TodayCardBackground = {
  colors: readonly [string, string, string];
  accent: string;
  art: "voices" | "blocks" | "ripples" | "sunrise";
};

const backgrounds = [
  { colors: ["#0A182B", "#172E50", "#28476C"], accent: "#94C6FF", art: "ripples" },
  { colors: ["#081E23", "#124036", "#18564A"], accent: "#73E3B8", art: "voices" },
  { colors: ["#24142F", "#3C1F50", "#572D6B"], accent: "#F3ABDD", art: "blocks" },
  { colors: ["#241821", "#483023", "#5E3B27"], accent: "#FFCB84", art: "sunrise" },
  { colors: ["#141838", "#282966", "#373B7A"], accent: "#C5BCFF", art: "blocks" },
  { colors: ["#091E30", "#103849", "#0E5161"], accent: "#7ADCE9", art: "sunrise" },
  { colors: ["#2F1624", "#4B2440", "#67304A"], accent: "#FFA9AE", art: "voices" },
  { colors: ["#1A2116", "#323C23", "#435230"], accent: "#D0DF87", art: "ripples" },
] as const satisfies readonly TodayCardBackground[];

export type StyledTodayCard = TodayCard & { background: TodayCardBackground };

function hashCardId(id: string): number {
  let hash = 2166136261;
  for (let index = 0; index < id.length; index += 1) {
    hash = Math.imul(hash ^ id.charCodeAt(index), 16777619);
  }
  return hash >>> 0;
}

export function withTodayCardBackgrounds(cards: readonly TodayCard[]): StyledTodayCard[] {
  const used = new Set<number>();

  // Lessons are already in creation order, with the daily pick first and the next lesson last.
  return cards.map((card) => {
    if (used.size === backgrounds.length) used.clear();
    let index = hashCardId(card.id) % backgrounds.length;
    while (used.has(index)) index = (index + 1) % backgrounds.length;
    used.add(index);
    return { ...card, background: backgrounds[index]! };
  });
}
