import { useState, type PropsWithChildren } from "react";
import { ActivityIndicator, Modal, Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { hasCurriculum, type CefrLevel } from "@resolingo/shared";
import { Button } from "@/components/Button";
import { ErrorState } from "@/components/ErrorState";
import { Body, Heading } from "@/components/Typography";
import { useTheme } from "@/theme/tokens";
import { createSkillSession, SkillReviewContent } from "./SkillReview";
import type { LanguagePair } from "./model";
import { useSkillsLibrary } from "./use-skills-library";

type Props = { uid: string; pair: LanguagePair; level: CefrLevel; onClose: () => void };

export function TodayReview({ visible, ...props }: Props & { visible: boolean }) {
  const theme = useTheme();
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen"
      backdropColor={theme.background} onRequestClose={props.onClose}>
      <SafeAreaView edges={["top", "left", "right"]} style={[styles.screen, { backgroundColor: theme.background }]}>
        <TodayReviewContent {...props} visible={visible} />
      </SafeAreaView>
    </Modal>
  );
}

function TodayReviewContent({ uid, pair, level, onClose, visible }: Props & { visible: boolean }) {
  const theme = useTheme();
  const library = useSkillsLibrary(uid, pair, level, visible);
  const { loadingHistory, historyUnavailable, progress, error, skills, curriculum, loadingOlder, olderLessons, loadEarlier, retry } = library;
  const hasCards = skills.cards.length > 0 || Boolean(curriculum?.checks.length);
  const loadingCurriculum = visible && hasCurriculum(pair.targetLanguage) && !curriculum && !error.curriculum;

  if (loadingHistory || loadingOlder || loadingCurriculum || (hasCards && !progress && !error.reviews)) {
    return (
      <ReviewStatus onClose={onClose}>
        <View accessible accessibilityRole="progressbar" accessibilityLabel="Getting your review ready" style={styles.center}>
          <ActivityIndicator size="large" color={theme.primary} />
          <Body muted>Getting your review ready…</Body>
        </View>
      </ReviewStatus>
    );
  }
  if (!hasCards && (historyUnavailable || error.history || error.curriculum)) {
    return (
      <ReviewStatus onClose={onClose}>
        <ErrorState title="Couldn’t load your review" onRetry={retry} />
      </ReviewStatus>
    );
  }
  if (!hasCards) {
    return (
      <ReviewStatus onClose={onClose}>
        <View style={styles.center}>
          <Heading>No review cards yet</Heading>
          <Body muted style={styles.message}>Finish a lesson to add words and phrases to your review.</Body>
          {olderLessons ? <Button label="Load earlier lessons" variant="secondary" onPress={loadEarlier} /> : null}
        </View>
      </ReviewStatus>
    );
  }
  return <TodayReviewSession uid={uid} pair={library.pair} onClose={onClose} library={library} />;
}

function TodayReviewSession({ uid, pair, onClose, library }: Omit<Props, "level"> & { library: ReturnType<typeof useSkillsLibrary> }) {
  const { skills, marked, progress, curriculum, now, families, week, saved } = library;
  const [session] = useState(() => createSkillSession("Review", skills.cards, { ...progress, ...marked }, pair, now, families, curriculum?.checks));
  if (!session) return null;
  return <SkillReviewContent session={session} uid={uid} pair={pair} week={week} onClose={onClose} onSaved={saved} />;
}

function ReviewStatus({ onClose, children }: PropsWithChildren<{ onClose: () => void }>) {
  const theme = useTheme();
  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <Heading accessibilityRole="header" style={styles.title}>Review</Heading>
        <Pressable accessibilityRole="button" onPress={onClose} style={styles.close}>
          <Body style={[styles.closeLabel, { color: theme.primary }]}>Close</Body>
        </Pressable>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingTop: 8 },
  title: { flex: 1 },
  close: { minHeight: 44, minWidth: 44, justifyContent: "center", alignItems: "flex-end" },
  closeLabel: { fontWeight: "700" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, paddingHorizontal: 24 },
  message: { textAlign: "center" },
});
