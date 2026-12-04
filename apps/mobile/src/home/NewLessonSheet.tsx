import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PressableScale } from "@/components/PressableScale";
import { Body, Heading } from "@/components/Typography";
import { useTheme } from "@/theme/tokens";
import type { DailyLessonType } from "./today-hero";

const choices = [
  { type: "conversation", title: "Conversation", detail: "Practice what to say in an everyday situation.", mark: "💬" },
  { type: "grammar", title: "Grammar", detail: "Hear one pattern and try it in your own sentences.", mark: "Aa" },
] as const;

export function NewLessonSheet({ visible, onClose, onStart, availability, disabled }: {
  visible: boolean;
  onClose: () => void;
  onStart: (type: DailyLessonType) => void;
  availability: string | null;
  disabled: boolean;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable accessible={false} importantForAccessibility="no" onPress={onClose} style={styles.backdrop} />
        <View accessibilityViewIsModal style={[styles.sheet, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <View style={styles.header}>
            <View style={styles.copy}>
              <Heading accessibilityRole="header">New lesson</Heading>
              <Body muted style={styles.detail}>{availability ?? "Choose what you’d like to practice."}</Body>
            </View>
            <Pressable onPress={onClose} accessibilityRole="button" style={styles.close}>
              <Body style={[styles.closeLabel, { color: theme.primary }]}>Close</Body>
            </Pressable>
          </View>
          <ScrollView bounces={false} style={styles.optionScroll}
            contentContainerStyle={[styles.options, { paddingBottom: 16 + insets.bottom }]}>
            {choices.map(({ type, title, detail, mark }) => (
              <PressableScale key={type} accessibilityRole="button" accessibilityLabel={`Create a ${type} lesson`}
                accessibilityHint={detail} accessibilityState={{ disabled }} disabled={disabled}
                onPress={() => onStart(type)}
                style={[styles.option, { backgroundColor: theme.background, borderColor: theme.border, opacity: disabled ? 0.6 : 1 }]}>
                <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
                  style={[styles.icon, { backgroundColor: type === "grammar" ? theme.mint : theme.amber }]}>
                  <Text style={[styles.mark, { color: theme.navy }]}>{mark}</Text>
                </View>
                <View style={styles.copy}>
                  <Heading style={styles.optionTitle}>{title}</Heading>
                  <Body muted style={styles.detail}>{detail}</Body>
                </View>
                <Text accessibilityElementsHidden style={[styles.chevron, { color: theme.primary }]}>›</Text>
              </PressableScale>
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end" },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(8,21,47,0.44)" },
  sheet: { borderWidth: StyleSheet.hairlineWidth, borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: "hidden", maxHeight: "85%" },
  header: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 12 },
  copy: { minWidth: 0, flex: 1, gap: 3 },
  close: { minHeight: 44, minWidth: 44, justifyContent: "center", alignItems: "flex-end" },
  closeLabel: { fontSize: 14, fontWeight: "700" },
  optionScroll: { flexGrow: 0 },
  options: { paddingHorizontal: 20, gap: 10 },
  option: { minHeight: 70, flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 16 },
  icon: { width: 40, height: 40, borderRadius: 12, justifyContent: "center", alignItems: "center" },
  mark: { fontSize: 17, fontWeight: "800" },
  detail: { fontSize: 13, lineHeight: 18 },
  optionTitle: { fontSize: 16, lineHeight: 21 },
  chevron: { fontSize: 23, lineHeight: 27 },
});
