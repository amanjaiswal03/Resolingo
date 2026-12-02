import { useCallback, useEffect, useMemo, useState, type ComponentProps } from "react";
import { StyleSheet, View } from "react-native";
import * as Haptics from "expo-haptics";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  Easing, LinearTransition, ReduceMotion, runOnJS, runOnUI,
  useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue,
} from "react-native-reanimated";
import { PressableScale } from "@/components/PressableScale";
import { Body } from "@/components/Typography";
import { useTheme } from "@/theme/tokens";
import { TodayHero, TodayHeroPlaceholder, type PlayableSection } from "./TodayHero";
import { withTodayCardBackgrounds, type StyledTodayCard } from "./today-card-background";
import { deckNeighborIndex, deckSwipeDirection, type TodayCard } from "./today-hero";

type HeroProps = Omit<ComponentProps<typeof TodayHero>, "hero" | "background" | "hintIndex" | "playableAlignment">;
type PlayableMeasurements = Partial<Record<PlayableSection, number>>;

function measuredPlayableHeight(measurements: PlayableMeasurements | undefined): number | undefined {
  if (measurements?.header == null || measurements.title == null) return undefined;
  return measurements.header + measurements.title;
}

const settle = { damping: 22, stiffness: 260, mass: 0.8, reduceMotion: ReduceMotion.System };
const exit = { duration: 220, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System };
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
    <Animated.View layout={resize}>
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
  const theme = useTheme();
  const x = useSharedValue(0);
  const width = useSharedValue(1);
  const moving = useSharedValue(false);
  const swipeOrigin = useSharedValue<string | null>(null);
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
  const count = cards.length;
  const activeId = cards[index]!.id;
  const previousIndex = deckNeighborIndex(index, count, -1);
  const nextIndex = deckNeighborIndex(index, count, 1);
  const previousId = cards[previousIndex]?.id;
  const next = cards[nextIndex];
  const nextId = next?.id;

  useEffect(() => {
    x.set(0);
    moving.set(false);
  }, [activeId, moving, nextId, previousId, x]);

  const finish = useCallback((id: string) => {
    void Haptics.selectionAsync().catch(() => undefined);
    onSelect(id);
  }, [onSelect]);

  const gesture = useMemo(() => {
    const advance = (direction: -1 | 1) => {
      "worklet";
      const target = direction === 1 ? nextId : previousId;
      if (moving.get() || !target) return;
      moving.set(true);
      swipeOrigin.set(activeId);
      x.set(withTiming(-direction * (width.get() + 24), exit, (completed) => {
        if (completed) runOnJS(finish)(target);
      }));
    };
    const pan = Gesture.Pan()
      .enabled(count > 1)
      .activeOffsetX([-12, 12])
      .failOffsetY([-14, 14])
      .onStart(() => {
        if (!moving.get()) swipeOrigin.set(activeId);
      })
      .onUpdate(({ translationX }) => {
        if (moving.get()) return;
        x.set(translationX);
      })
      .onEnd(({ translationX, velocityX }) => {
        const direction = deckSwipeDirection(translationX, velocityX, width.get());
        if (direction) advance(direction);
      })
      .onFinalize(() => {
        if (!moving.get()) x.set(withSpring(0, settle));
      });
    return { pan, advance };
  }, [activeId, count, finish, moving, nextId, previousId, swipeOrigin, width, x]);

  const navigate = (direction: -1 | 1) => runOnUI(gesture.advance)(direction);

  return (
    <View>
      <View style={count > 1 ? styles.stage : undefined}>
        {count > 2 ? <View pointerEvents="none" style={[styles.back, styles.far, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]} /> : null}
        {next ? <View pointerEvents="none" style={[styles.back, styles.near, { backgroundColor: next.background.colors[1], borderColor: theme.border }]} /> : null}
        <GestureDetector gesture={gesture.pan}>
          <Animated.View style={styles.viewport} onLayout={(event) => width.set(Math.max(1, event.nativeEvent.layout.width))}>
            {/* Overlapping flex children share the tallest card's height and keep their artwork mounted. */}
            {cards.map((card, cardIndex) => {
              const height = measuredPlayableHeight(playableMeasurements[card.id]);
              const extraSpace = height == null ? 0 : Math.max(0, tallestPlayable - height);
              return <DeckCard key={card.id} card={card} activeId={activeId} overlap={cardIndex > 0}
                revealOnPrevious={cardIndex === previousIndex} revealOnNext={cardIndex === nextIndex}
                x={x} width={width} swipeOrigin={swipeOrigin} hintIndex={cardIndex} heroProps={heroProps}
                playableAlignment={{ extraSpace, measure: (section, value) => measurePlayable(card.id, section, value) }} />;
            })}
          </Animated.View>
        </GestureDetector>
      </View>
      {count > 1 ? (
        <View style={styles.controls}>
          <DeckArrow direction={-1} onPress={() => navigate(-1)} />
          <Body muted style={styles.position} accessibilityLabel={`Lesson ${index + 1} of ${count}`}>{index + 1} of {count}</Body>
          <DeckArrow direction={1} onPress={() => navigate(1)} />
        </View>
      ) : null}
    </View>
  );
}

function DeckCard({ card, activeId, revealOnPrevious, revealOnNext, overlap, x, width, swipeOrigin, hintIndex, heroProps, playableAlignment }: {
  card: StyledTodayCard;
  activeId: string;
  revealOnPrevious: boolean;
  revealOnNext: boolean;
  overlap: boolean;
  x: SharedValue<number>;
  width: SharedValue<number>;
  swipeOrigin: SharedValue<string | null>;
  hintIndex: number;
  heroProps: HeroProps;
  playableAlignment: ComponentProps<typeof TodayHero>["playableAlignment"];
}) {
  const isActive = card.id === activeId;
  const motion = useAnimatedStyle(() => {
    if (!isActive && !revealOnPrevious && !revealOnNext) return { opacity: 0, transform: [] };
    // The completed swipe belongs to the outgoing card until the selection commits.
    const translation = swipeOrigin.get() === activeId ? x.get() : 0;
    if (isActive) {
      return {
        opacity: 1,
        transform: [{ translateX: translation }, { rotate: `${Math.max(-5, Math.min(5, translation / width.get() * 5))}deg` }],
      };
    }
    // In a two-card stack, the same card is revealed from either direction.
    const revealing = translation < 0 ? revealOnNext : revealOnPrevious;
    const progress = revealing ? Math.min(1, Math.abs(translation) / width.get()) : 0;
    return {
      opacity: Math.min(1, progress * 5),
      transform: [{ translateY: 12 * (1 - progress) }, { scale: 0.94 + 0.06 * progress }],
    };
  });
  return (
    <Animated.View
      pointerEvents={isActive ? "auto" : "none"}
      accessibilityElementsHidden={!isActive}
      importantForAccessibility={isActive ? "auto" : "no-hide-descendants"}
      style={[styles.deckCard, overlap ? styles.overlap : null, isActive ? styles.front : null, motion]}
    >
      {card.hero.kind === "loading" ? <TodayHeroPlaceholder /> : (
        <TodayHero hero={card.hero} background={card.background} hintIndex={hintIndex} playableAlignment={playableAlignment} {...heroProps} />
      )}
    </Animated.View>
  );
}

function DeckArrow({ direction, onPress }: { direction: -1 | 1; onPress: () => void }) {
  const theme = useTheme();
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={direction === 1 ? "Next lesson" : "Previous lesson"}
      haptic="none" onPress={onPress}
      style={[styles.arrow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <Body style={[styles.arrowText, { color: theme.text }]}>{direction === 1 ? "›" : "‹"}</Body>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  stage: { paddingBottom: 17 },
  back: { position: "absolute", height: 54, borderRadius: 24, borderWidth: StyleSheet.hairlineWidth },
  far: { left: 22, right: 22, bottom: 1 },
  near: { left: 12, right: 12, bottom: 8 },
  viewport: { flexDirection: "row", alignItems: "stretch", minHeight: 300, overflow: "hidden", borderRadius: 28 },
  deckCard: { width: "100%", flexShrink: 0 },
  overlap: { marginStart: "-100%" },
  front: { zIndex: 1 },
  controls: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 14, marginTop: 6 },
  position: { minWidth: 48, textAlign: "center", fontSize: 13, fontVariant: ["tabular-nums"] },
  arrow: { width: 44, height: 44, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center" },
  arrowText: { fontSize: 26, lineHeight: 28 },
});
