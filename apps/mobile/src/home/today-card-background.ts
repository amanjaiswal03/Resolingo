import type { TodayCard } from "./today-hero";

const patterns = [
  "voices", "blocks", "ripples", "sunrise", "arches", "waves", "orbits", "mosaic", "lattice", "petals",
] as const;

const gradientProfiles = [
  [0, 0.18, 0.44, 0.74, 1],
  [0, 0.12, 0.32, 0.72, 1],
  [0, 0.22, 0.54, 0.8, 1],
  [0, 0.28, 0.65, 0.85, 1],
] as const;

type BannerPalette = {
  colors: readonly [string, string, string];
  accent: string;
};

export type TodayCardBackground = BannerPalette & {
  art: (typeof patterns)[number];
  stops: (typeof gradientProfiles)[number];
};

const palettes = [
  { colors: ["#9BC7FF", "#B6AEFA", "#9CE2ED"], accent: "#598FE0" },
  { colors: ["#A2E3D5", "#9BDDAD", "#D7EDA4"], accent: "#51B593" },
  { colors: ["#E1B7F8", "#F5AECE", "#FFC8B4"], accent: "#C17BC9" },
  { colors: ["#FFE1A8", "#FFC48B", "#F7ABB0"], accent: "#DA9155" },
  { colors: ["#BFC0FF", "#B7A7FF", "#A2D1FC"], accent: "#8C83E5" },
  { colors: ["#A0DEF3", "#9BCDE9", "#A5E8CC"], accent: "#52AAC5" },
  { colors: ["#FFC6BD", "#F5AFBA", "#E0B8EC"], accent: "#DC8192" },
  { colors: ["#D8E9AC", "#E5DD99", "#A8E3B6"], accent: "#94AC54" },
  { colors: ["#A6D8FF", "#92B9FA", "#DBB9EF"], accent: "#6984D2" },
  { colors: ["#FFE1B7", "#F6B1A2", "#E4B7D6"], accent: "#C7797E" },
  { colors: ["#B9EAD3", "#87DAD0", "#AFD4FD"], accent: "#429F9B" },
  { colors: ["#F8CEE8", "#D6B2F1", "#BED3FE"], accent: "#9974CF" },
  { colors: ["#FFEAAA", "#F5D589", "#F4B6CA"], accent: "#C79357" },
  { colors: ["#B9D9F9", "#96D8DE", "#B7EBC8"], accent: "#4F9DAF" },
  { colors: ["#FFC9AE", "#F3A9CB", "#CCB1FC"], accent: "#CB7AA9" },
  { colors: ["#D3E5AB", "#A6DAB1", "#B0DAEE"], accent: "#709F77" },
] as const satisfies readonly BannerPalette[];

export type StyledTodayCard = TodayCard & { background: TodayCardBackground };

function hashCardId(id: string): number {
  let hash = 2166136261;
  for (let index = 0; index < id.length; index += 1) {
    hash = Math.imul(hash ^ id.charCodeAt(index), 16777619);
  }
  return hash >>> 0;
}

function unusedIndex(seed: number, size: number, used: Set<number>): number {
  if (used.size === size) {
    // Keep the most recent choice reserved when the carousel outgrows the palette.
    let last: number | undefined;
    for (const index of used) last = index;
    used.clear();
    if (last !== undefined) used.add(last);
  }
  let index = seed % size;
  while (used.has(index)) index = (index + 1) % size;
  used.add(index);
  return index;
}

export function withTodayCardBackgrounds(cards: readonly TodayCard[]): StyledTodayCard[] {
  const usedPalettes = new Set<number>();
  const usedPatterns = new Set<number>();
  const fixed = (card: TodayCard) => card.hero.kind === "create" || card.hero.kind === "review";
  const ordered = [...cards.filter(fixed), ...cards.filter((card) => !fixed(card)).reverse()];
  const backgrounds = new Map<string, TodayCardBackground>();

  // Give existing cards first choice of styles when a new lesson joins the front.
  for (const card of ordered) {
    const palette = palettes[unusedIndex(hashCardId(card.id), palettes.length, usedPalettes)]!;
    const art = patterns[unusedIndex(hashCardId(`pattern:${card.id}`), patterns.length, usedPatterns)]!;
    const stops = gradientProfiles[hashCardId(`gradient:${card.id}`) % gradientProfiles.length]!;
    backgrounds.set(card.id, { ...palette, art, stops });
  }
  return cards.map((card) => ({ ...card, background: backgrounds.get(card.id)! }));
}
