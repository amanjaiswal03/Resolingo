import { StyleSheet, View } from "react-native";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { LearningPreferencesForm, learningPreferences } from "@/components/LearningPreferencesForm";
import { Screen } from "@/components/Screen";
import { Body, Title } from "@/components/Typography";
import { useSession } from "@/session/SessionProvider";

export default function OnboardingScreen() {
  const { edit } = useLocalSearchParams<{ edit?: string }>();
  const { user, profile } = useSession();
  const router = useRouter();

  if (edit && profile?.onboardingComplete) return <Redirect href="/(tabs)/settings" />;

  return (
    <Screen style={styles.content}>
      <View style={styles.header}>
        <Title accessibilityRole="header">Let’s set up your lessons</Title>
        <Body muted>Choose your languages and level so your lessons fit what you can say today.</Body>
      </View>
      <LearningPreferencesForm key={user?.uid} firstSetup
        preferences={learningPreferences(profile, user?.displayName?.split(" ")[0] ?? "")}
        onSetupComplete={() => router.replace("/(tabs)")} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { gap: 22 },
  header: { gap: 6 },
});
