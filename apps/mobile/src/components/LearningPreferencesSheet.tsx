import type { PropsWithChildren, ReactNode } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Body, Heading } from "@/components/Typography";
import { useTheme } from "@/theme/tokens";

export function LearningPreferencesSheet({ visible, onClose, saving, footer, children }: PropsWithChildren<{
  visible: boolean;
  onClose: () => void;
  saving: boolean;
  footer: ReactNode;
}>) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        accessibilityViewIsModal
        onAccessibilityEscape={onClose}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={[styles.sheet, { backgroundColor: theme.background, paddingTop: insets.top }]}
      >
        <View style={[styles.header, { borderColor: theme.border }]}>
          <Heading accessibilityRole="header" style={styles.title}>Learning preferences</Heading>
          <Pressable accessibilityRole="button" disabled={saving} accessibilityState={{ disabled: saving }}
            onPress={onClose} style={styles.close}>
            <Body muted={saving} style={[styles.closeLabel, saving ? null : { color: theme.primary }]}>Close</Body>
          </Pressable>
        </View>
        <ScrollView
          style={styles.scroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
          contentContainerStyle={styles.fields}
        >
          {children}
        </ScrollView>
        <View style={[styles.footer, { borderColor: theme.border, paddingBottom: Math.max(12, insets.bottom) }]}>
          {footer}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8, paddingHorizontal: 20, borderBottomWidth: StyleSheet.hairlineWidth },
  title: { flex: 1 },
  close: { minHeight: 44, minWidth: 44, alignItems: "flex-end", justifyContent: "center" },
  closeLabel: { fontWeight: "700" },
  scroll: { flex: 1 },
  fields: { padding: 20 },
  footer: { paddingTop: 12, paddingHorizontal: 20, borderTopWidth: StyleSheet.hairlineWidth },
});
