import { useCallback, useLayoutEffect, useMemo, useState, type ComponentProps } from "react";
import { StyleSheet, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  cancelAnimation, Easing, LinearTransition, ReduceMotion, runOnJS, runOnUI,
  useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue,
} from "react-native-reanimated";
import { PressableScale } from "@/components/PressableScale";
import { useTheme } from "@/theme/tokens";
import { TodayHero, TodayHeroPlaceholder, type PlayableSection } from "./TodayHero";
import { withTodayCardBackgrounds, type StyledTodayCard } from "./today-card-background";
import { deckSwipeDirection, type TodayCard } from "./today-hero";

type HeroProps = Omit<ComponentProps<typeof TodayHero>, "hero" | "background" | "hintIndex" | "playableAlignment">;
type PlayableMeasurements = Partial<Record<PlayableSection, number>>;

function measuredPlayableHeight(measurements: PlayableMeasurements | undefined): number | undefined {
  if (measurements?.header == null || measurements.title == null) return undefined;
  return measurements.header + measurements.title;
}

const settle = { damping: 22, stiffness: 260, mass: 0.8, reduceMotion: ReduceMotion.System };
const snap = { duration: 220, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System };
const resize = LinearTransition.duration(200).reduceMotion(ReduceMotion.System);

export function TodayDeck({ cards, selectedId, onSelect, ...heroProps }: HeroProps & {
  cards: TodayCard[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const styledCards = useMemo(() => withTodayCardBackgrounds(cards), [cards]);
  const index = Math.max(0, styledCards.findIndex((card) => card.id === selectedId));
  if (!styledCards.length) return null;
  return (
    <Animated.View layout={resize} style={styles.fill}>
      <DeckPage cards={styledCards} index={index} onSelect={onSelect} heroProps={heroProps} />
    </Animated.View>
  );
}

function DeckPage({ cards, index, onSelect, heroProps }: {
  cards: StyledTodayCard[];
  index: number;
  onSelect: (id: string) => void;
  heroProps: HeroProps;
}) {
  const position = useSharedValue(index);
  const settledIndex = useSharedValue(index);
  const slot = useSharedValue(0);
  const moving = useSharedValue(false);
  const dragging = useSharedValue(false);
  const dragStart = useSharedValue(index);
  const order = JSON.stringify(cards.map((card) => card.id));
  const cardIds: string[] = useMemo(() => JSON.parse(order), [order]);
  const syncedOrder = useSharedValue(order);
  const [playableMeasurements, setPlayableMeasurements] = useState<Record<string, PlayableMeasurements>>({});
  const measurePlayable = useCallback((id: string, section: PlayableSection, height: number) => {
    setPlayableMeasurements((current) => {
      if (current[id]?.[section] === height) return current;
      return { ...current, [id]: { ...current[id], [section]: height } };
    });
  }, []);
  const tallestPlayable = cards.reduce((tallest, { id, hero }) => (
    hero.kind === "ready" || hero.kind === "done"
      ? Math.max(tallest, measuredPlayableHeight(playableMeasurements[id]) ?? 0)
      : tallest
  ), 0);
  const count = cardIds.length;

  // Commit a snap on the UI thread, then acknowledge it in React. A live deck update can also set a new selection.
  useLayoutEffect(() => {
    runOnUI((selected: number, currentOrder: string) => {
      "worklet";
      if (syncedOrder.get() !== currentOrder || settledIndex.get() !== selected) {
        cancelAnimation(position);
        position.set(selected);
        settledIndex.set(selected);
        dragging.set(false);
        syncedOrder.set(currentOrder);
      }
      moving.set(false);
    })(index, order);
  }, [dragging, index, moving, order, position, settledIndex, syncedOrder]);

  const gesture = useMemo(() => {
    const advance = (direction: -1 | 1) => {
      "worklet";
      if (moving.get() || count < 2) return;
      const destination = settledIndex.get() + direction;
      const target = (destination + count) % count;
      moving.set(true);
      position.set(withTiming(destination, snap, (completed) => {
        if (!completed) return;
        // The circular position is unchanged visually when its index wraps.
        position.set(target);
        settledIndex.set(target);
        runOnJS(onSelect)(cardIds[target]!);
      }));
    };
    const pan = Gesture.Pan()
      .enabled(count > 1)
      .activeOffsetX([-12, 12])
      .failOffsetY([-14, 14])
      .onStart(() => {
        if (moving.get() || slot.get() <= 0) return;
        cancelAnimation(position);
        dragStart.set(position.get());
        dragging.set(true);
      })
      .onUpdate(({ translationX }) => {
        if (!dragging.get()) return;
        const center = settledIndex.get();
        const value = dragStart.get() - translationX / slot.get();
        position.set(Math.max(center - 1, Math.min(center + 1, value)));
      })
      .onEnd(({ velocityX }) => {
        if (!dragging.get()) return;
        const distance = (settledIndex.get() - position.get()) * slot.get();
        const direction = deckSwipeDirection(distance, velocityX, slot.get());
        if (direction) advance(direction);
      })
      .onFinalize(() => {
        if (!dragging.get()) return;
        dragging.set(false);
        if (!moving.get()) position.set(withSpring(settledIndex.get(), settle));
      });
    const select = (target: number) => {
      "worklet";
      if (moving.get() || dragging.get() || target === settledIndex.get()) return;
      const current = settledIndex.get();
      if (target === (current + 1) % count) advance(1);
      else if (target === (current - 1 + count) % count) advance(-1);
      else {
        moving.set(true);
        position.set(target);
        settledIndex.set(target);
        runOnJS(onSelect)(cardIds[target]!);
      }
    };
    return { pan, select };
  }, [cardIds, count, dragging, dragStart, moving, onSelect, position, settledIndex, slot]);

  return (
    <View style={styles.fill}>
      <GestureDetector gesture={gesture.pan}>
        <Animated.View style={styles.viewport}
          onLayout={(event) => slot.set(Math.max(1, event.nativeEvent.layout.width))}>
          {cards.map((card, cardIndex) => {
            const height = measuredPlayableHeight(playableMeasurements[card.id]);
            const extraSpace = height == null ? 0 : Math.max(0, tallestPlayable - height);
            return <DeckCard key={card.id} card={card} active={cardIndex === index} count={count}
              position={position} slot={slot} cardIndex={cardIndex} heroProps={heroProps}
              playableAlignment={{ extraSpace, measure: (section, value) => measurePlayable(card.id, section, value) }} />;
          })}
        </Animated.View>
      </GestureDetector>
      {count > 1 ? (
        <DeckPagination cards={cards} index={index} onSelect={(target) => runOnUI(gesture.select)(target)} />
      ) : null}

    </View>
  );
}

function DeckCard({ card, active, count, position, slot, cardIndex, heroProps, playableAlignment }: {
  card: StyledTodayCard;
  active: boolean;
  count: number;
  position: SharedValue<number>;
  slot: SharedValue<number>;
  cardIndex: number;
  heroProps: HeroProps;
  playableAlignment: ComponentProps<typeof TodayHero>["playableAlignment"];
}) {
  const motion = useAnimatedStyle(() => {
    const width = slot.get();
    // Wrap an offscreen card to the other side. Even in a two-card deck the wrap occurs outside the viewport.
    const delta = cardIndex - position.get();
    const distance = count > 1 ? delta - Math.round(delta / count) * count : 0;
    return {
      opacity: width > 0 || distance === 0 ? 1 : 0,
      transform: [{ translateX: distance * width }],
    };
  });
  return (
    <Animated.View
      pointerEvents={active ? "auto" : "none"}
      accessibilityElementsHidden={!active}
      importantForAccessibility={active ? "auto" : "no-hide-descendants"}
      style={[styles.deckCard, cardIndex > 0 && styles.overlap, motion]}
    >
      {card.hero.kind === "loading" ? <TodayHeroPlaceholder background={card.background} /> : (
        <TodayHero hero={card.hero} background={card.background} hintIndex={cardIndex} playableAlignment={playableAlignment} {...heroProps} />
      )}
    </Animated.View>
  );
}

function DeckPagination({ cards, index, onSelect }: {
  cards: StyledTodayCard[];
  index: number;
  onSelect: (index: number) => void;
}) {
  const count = cards.length;
  const start = Math.max(0, Math.min(index - 2, count - 5));
  const indices = count <= 7 ? cards.map((_, i) => i) : Array.from({ length: 5 }, (_, i) => start + i);
  return (
    <View accessibilityLabel="Today’s lesson carousel" style={styles.indicators}>
      {indices.map((i) => {
        const card = cards[i]!;
        const label = card.hero.kind === "next" ? `Create a ${card.hero.type} lesson`
          : card.hero.kind === "review" ? "Review in Skills"
          : "lesson" in card.hero ? card.hero.lesson.title
          : card.hero.kind === "pick" ? card.hero.pick.title : "Today’s lesson";
        return <DeckIndicator key={card.id} selected={i === index} label={`${label}, ${i + 1} of ${count}`} onPress={() => onSelect(i)} />;
      })}
    </View>
  );
}

function DeckIndicator({ selected, label, onPress }: { selected: boolean; label: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected }}
      onPress={onPress} style={styles.indicatorButton}>
      <View style={[styles.indicator, {
        borderColor: selected ? theme.primary : theme.border,
        backgroundColor: selected ? theme.primary : theme.surfaceMuted,
      }]} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  fill: { flexGrow: 1 },
  viewport: { flexGrow: 1, flexDirection: "row", alignItems: "stretch", minHeight: 340, overflow: "hidden", marginHorizontal: -20 },
  deckCard: { width: "100%", flexShrink: 0 },
  overlap: { marginStart: "-100%" },
  indicators: { flexDirection: "row", alignItems: "center", justifyContent: "center", flexWrap: "wrap" },
  indicatorButton: { width: 40, minHeight: 44, alignItems: "center", justifyContent: "center" },
  indicator: { width: 29, height: 5, borderRadius: 3, borderWidth: 1 },
});
