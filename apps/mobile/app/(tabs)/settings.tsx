import { useState } from "react";
import { Alert, Linking, Pressable, StyleSheet, View } from "react-native";
import Constants from "expo-constants";
import { ErrorState } from "@/components/ErrorState";
import { LearningPreferencesForm, learningPreferences } from "@/components/LearningPreferencesForm";
import { LoadingScreen } from "@/components/LoadingScreen";
import { Screen } from "@/components/Screen";
import { SettingsGroup, SettingsRow } from "@/components/SettingsList";
import { Body, Title } from "@/components/Typography";
import { api } from "@/services/api";
import { logOut } from "@/services/auth";
import { track } from "@/services/telemetry";
import { useSession } from "@/session/SessionProvider";
import { useTheme } from "@/theme/tokens";

export default function SettingsScreen() {
  const { user, profile, error, retry } = useSession();
  const theme = useTheme();
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  if (!user) return null;
  if (!profile && error) return <Screen><ErrorState onRetry={retry} /></Screen>;
  if (!profile) return <LoadingScreen />;

  const confirmSignOut = () => Alert.alert("Sign out?", "Your lessons stay saved to your account.", [
    { text: "Cancel", style: "cancel" },
    { text: "Sign out", onPress: () => void logOut().catch(() => Alert.alert("Couldn’t sign out", "Please try again.")) },
  ]);
  const confirmDelete = () => Alert.alert("Delete your account?", "This permanently removes your profile, lessons, audio, and reminder tokens.", [
    { text: "Cancel", style: "cancel" },
    { text: "Delete permanently", style: "destructive", onPress: () => void (async () => {
      try {
        void track("account_deletion").catch(() => undefined);
        await api.deleteAccount();
        await logOut();
      } catch (error) {
        Alert.alert("Couldn’t delete account", error instanceof Error ? error.message : "Please try again.");
      }
    })() },
  ]);
  const version = Constants.expoConfig?.version;

  return (
    <Screen style={styles.content}>
      <Title accessibilityRole="header">Settings</Title>

      <SettingsGroup>
        <SettingsRow icon="🎧" label="Learning preferences" detail="Languages, level, reminders, and privacy"
          onPress={() => setPreferencesOpen(true)} />
      </SettingsGroup>

      <SettingsGroup title="App and support">
        <SettingsRow icon="💬" iconTint={theme.primaryTint} label="Contact support"
          onPress={() => void Linking.openURL("mailto:support@resolingo.app")} />
        <SettingsRow icon="🔒" iconTint={theme.primaryTint} label="Privacy policy"
          onPress={() => void Linking.openURL("https://resolingo.app/privacy")} />
        {version ? <SettingsRow icon="ℹ️" iconTint={theme.surfaceMuted} label="App version" value={version} /> : null}
      </SettingsGroup>

      <SettingsGroup title="Account">
        {user.email ? <SettingsRow icon="👤" label="Signed in as" detail={user.email} /> : null}
        <View style={styles.accountActions}>
          <AccountAction label="Sign out" onPress={confirmSignOut} />
          <AccountAction label="Delete account" onPress={confirmDelete} />
        </View>
      </SettingsGroup>

      <LearningPreferencesForm key={user.uid} preferences={learningPreferences(profile)}
        sheet={{ visible: preferencesOpen, onClose: () => setPreferencesOpen(false) }} />
    </Screen>
  );
}

function AccountAction({ label, onPress }: { label: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => [styles.accountAction, pressed && { backgroundColor: theme.surfaceMuted }]}>
      <Body muted style={styles.accountActionLabel}>{label}</Body>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { gap: 20 },
  accountActions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4, paddingHorizontal: 6, paddingVertical: 4 },
  accountAction: { minHeight: 44, paddingHorizontal: 8, justifyContent: "center", borderRadius: 10 },
  accountActionLabel: { fontSize: 14, lineHeight: 20 },
});
