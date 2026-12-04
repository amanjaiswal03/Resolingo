import { useRef, useState, type ReactNode } from "react";
import { Alert, Keyboard, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { languages, type CefrLevel, type LanguageId, type UserProfile } from "@resolingo/shared";
import { Button } from "@/components/Button";
import { LearningPreferencesSheet } from "@/components/LearningPreferencesSheet";
import { PressableScale } from "@/components/PressableScale";
import { ReminderTimePicker } from "@/components/ReminderTimePicker";
import { SelectModal } from "@/components/SelectModal";
import { SettingsGroup, SettingsSwitchRow } from "@/components/SettingsList";
import { Body } from "@/components/Typography";
import { languageFlag } from "@/languages/flags";
import { api } from "@/services/api";
import { registerForPush } from "@/services/notifications";
import { setTelemetryEnabled, track } from "@/services/telemetry";
import { useTheme } from "@/theme/tokens";

const languageOptions = languages.map((language) => ({ value: language.id, label: language.label, icon: languageFlag(language.id) }));
const reminderTimePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
const levels: { value: CefrLevel; name: string; description: string }[] = [
  { value: "A1", name: "Starting out", description: "You know a few words and simple phrases." },
  { value: "A2", name: "Elementary", description: "You can handle everyday basics like shopping and directions." },
  { value: "B1", name: "Intermediate", description: "You get by on trips and can talk about familiar topics." },
  { value: "B2", name: "Upper intermediate", description: "You follow most conversations and speak with some ease." },
  { value: "C1", name: "Advanced", description: "You speak fluently and want to polish the finer points." },
];

type Preferences = Parameters<typeof api.initializeProfile>[0];

export function learningPreferences(profile: UserProfile | null, fallbackName = ""): Preferences {
  const reminderTime = profile?.reminderTime ?? "18:00";
  return {
    nickname: profile?.nickname ?? fallbackName,
    nativeLanguage: profile?.nativeLanguage ?? "en-US",
    targetLanguage: profile?.targetLanguage ?? "de-DE",
    level: profile?.level ?? "A1",
    reminderEnabled: profile?.reminderEnabled ?? true,
    reminderTime: reminderTimePattern.test(reminderTime) ? reminderTime : "18:00",
    telemetryConsent: profile?.telemetryConsent ?? false,
    timezone: profile?.timezone ?? (Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"),
  };
}

export function LearningPreferencesForm({ preferences, firstSetup, onSetupComplete, sheet }: {
  preferences: Preferences;
  firstSetup?: boolean;
  onSetupComplete?: () => void;
  sheet?: { visible: boolean; onClose: () => void };
}) {
  const theme = useTheme();
  const [edits, setEdits] = useState<Partial<Preferences>>({});
  const [lastSaved, setLastSaved] = useState<{ source: string; value: Preferences } | null>(null);
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const source = JSON.stringify(preferences);
  // Keep the submitted values visible while the profile subscription catches up.
  const baseline = lastSaved?.source === source ? lastSaved.value : preferences;
  const draft = { ...baseline, ...edits };
  const { nickname, nativeLanguage, targetLanguage, level, reminderEnabled, reminderTime, telemetryConsent } = draft;
  const selectedLevel = levels.find((option) => option.value === level) ?? levels[0]!;
  const dirty = Object.keys(edits).some((key) => draft[key as keyof Preferences] !== baseline[key as keyof Preferences]);

  const update = <Key extends keyof Preferences,>(key: Key, value: Preferences[Key]) => {
    if (inFlight.current) return;
    setEdits((current) => ({ ...current, [key]: value }));
    if (lastSaved && lastSaved.source !== source) setLastSaved(null);
  };
  const swapLanguages = () => {
    if (inFlight.current) return;
    setEdits((current) => ({ ...current, nativeLanguage: targetLanguage, targetLanguage: nativeLanguage }));
  };
  const save = async () => {
    if (inFlight.current || (!firstSetup && !dirty)) return;
    if (!nickname.trim()) return Alert.alert("Add your name", "Tell us what we should call you.");
    if (nativeLanguage === targetLanguage) return Alert.alert("Choose two languages", "Your teaching and learning languages must be different.");
    const next = { ...draft, nickname: nickname.trim() };
    inFlight.current = true;
    setSaving(true);
    Keyboard.dismiss();
    try {
      await api.initializeProfile(next);
      setLastSaved({ source, value: next });
      setEdits({});
      if (firstSetup || baseline.telemetryConsent !== telemetryConsent) {
        await setTelemetryEnabled(telemetryConsent).catch(() => undefined);
      }
      if (reminderEnabled && (firstSetup || !baseline.reminderEnabled)) await registerForPush();
      if (firstSetup) {
        if (telemetryConsent) void track("onboarding_completed").catch(() => undefined);
        onSetupComplete?.();
      } else {
        sheet?.onClose();
      }
    } catch (error) {
      Alert.alert("Couldn’t save", error instanceof Error ? error.message : "Please try again.");
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  const closeSheet = () => {
    if (!sheet || inFlight.current) return;
    Keyboard.dismiss();
    if (!dirty) {
      sheet.onClose();
      return;
    }

    Alert.alert("Discard unsaved changes?", undefined, [
      { text: "Keep editing", style: "cancel" },
      { text: "Discard", style: "destructive", onPress: () => {
        setEdits({});
        sheet.onClose();
      } },
    ]);
  };

  const inputStyle = [styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text }];
  const fields = (
    <View style={styles.form}>
      <Section step={1} title="What should we call you?">
        <TextInput testID="nickname-input" value={nickname} onChangeText={(value) => update("nickname", value)} editable={!saving} maxLength={40} placeholder="Your name" placeholderTextColor={theme.textMuted} autoComplete="given-name" textContentType="givenName" accessibilityLabel="Your name" style={inputStyle} />
      </Section>

      <Section step={2} title="Your languages">
        <View style={styles.languages}>
          <SelectModal label="I speak" value={nativeLanguage} options={languageOptions} onChange={(value) => update("nativeLanguage", value as LanguageId)} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Swap languages"
            onPress={swapLanguages}
            hitSlop={6}
            style={[styles.swap, { backgroundColor: theme.surface, borderColor: theme.border }]}
          >
            <Text style={[styles.swapIcon, { color: theme.primary }]}>⇅</Text>
          </Pressable>
          <SelectModal label="I want to learn" value={targetLanguage} options={languageOptions} onChange={(value) => update("targetLanguage", value as LanguageId)} />
        </View>
        {nativeLanguage === targetLanguage ? <Body style={[styles.warning, { color: theme.danger }]}>Pick two different languages.</Body> : null}
      </Section>

      <Section step={3} title="Your level">
        <View accessibilityRole="radiogroup" style={styles.levels}>
          {levels.map((option) => {
            const selected = option.value === level;
            return (
              <PressableScale scaleTo={0.92}
                key={option.value}
                accessibilityRole="radio"
                accessibilityLabel={`${option.value}, ${option.name}`}
                accessibilityState={{ selected }}
                onPress={() => update("level", option.value)}
                style={[styles.level, { backgroundColor: selected ? theme.primaryFill : theme.surface, borderColor: selected ? theme.primaryFill : theme.border }]}
              >
                <Text style={[styles.levelCode, { color: selected ? theme.onPrimary : theme.text }]}>{option.value}</Text>
              </PressableScale>
            );
          })}
        </View>
        <View style={[styles.levelInfo, { backgroundColor: theme.primaryTint }]}>
          <Text style={[styles.levelName, { color: theme.text }]}>{selectedLevel.name}</Text>
          <Body muted style={styles.levelDescription}>{selectedLevel.description}</Body>
        </View>
      </Section>

      <Section step={4} title="Reminders and privacy" surface={false}>
        <SettingsGroup>
          <SettingsSwitchRow icon="⏰" iconTint={`${theme.amber}55`} label="Daily reminder" detail="Only if you haven’t learned that day." value={reminderEnabled} onValueChange={(value) => update("reminderEnabled", value)} />
          {reminderEnabled ? (
            <ReminderTimePicker value={reminderTime} disabled={saving} onChange={(value) => update("reminderTime", value)} />
          ) : null}
          <SettingsSwitchRow icon="📊" iconTint={`${theme.sky}55`} label="Help improve Resolingo" detail="Share minimal usage and crash events. Lesson text is never included." value={telemetryConsent} onValueChange={(value) => update("telemetryConsent", value)} />
        </SettingsGroup>
      </Section>
    </View>
  );

  const saveButton = <Button label={firstSetup ? "Start learning" : "Save changes"} disabled={!firstSetup && !dirty}
    loading={saving} onPress={() => void save()} />;

  if (sheet) {
    return (
      <LearningPreferencesSheet visible={sheet.visible} onClose={closeSheet} saving={saving} footer={saveButton}>
        {fields}
      </LearningPreferencesSheet>
    );
  }

  return <View style={styles.form}>{fields}{saveButton}</View>;
}

function Section({ step, title, children, surface = true }: { step: number; title: string; children: ReactNode; surface?: boolean }) {
  const theme = useTheme();
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.step, { backgroundColor: theme.primaryTint }]}>
          <Text style={[styles.stepText, { color: theme.primary }]}>{step}</Text>
        </View>
        <Text accessibilityRole="header" accessibilityLabel={`Step ${step}, ${title}`} style={[styles.sectionTitle, { color: theme.text }]}>{title}</Text>
      </View>
      {surface ? <View style={[styles.sectionBody, { backgroundColor: theme.surface, borderColor: theme.border }]}>{children}</View> : children}
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: 20 },
  section: { gap: 10 },
  sectionBody: { gap: 10, padding: 14, borderRadius: 19, borderWidth: StyleSheet.hairlineWidth },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  step: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  stepText: { fontSize: 13, fontWeight: "800" },
  sectionTitle: { flex: 1, fontSize: 18, lineHeight: 24, fontWeight: "700" },
  input: { minHeight: 54, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, fontSize: 16 },
  languages: { gap: 8 },
  swap: { alignSelf: "center", width: 44, height: 44, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center" },
  swapIcon: { fontSize: 18, lineHeight: 22, fontWeight: "800" },
  warning: { fontSize: 14, lineHeight: 20 },
  levels: { flexDirection: "row", gap: 8 },
  level: { flex: 1, minHeight: 52, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center" },
  levelCode: { fontSize: 17, fontWeight: "800" },
  levelInfo: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, gap: 2 },
  levelName: { fontSize: 15, lineHeight: 20, fontWeight: "700" },
  levelDescription: { fontSize: 14, lineHeight: 20 },
});
