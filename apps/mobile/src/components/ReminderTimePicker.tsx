import { useRef, useState } from "react";
import { Keyboard, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button } from "@/components/Button";
import { SettingsRow } from "@/components/SettingsList";
import { Body, Heading } from "@/components/Typography";
import { useTheme } from "@/theme/tokens";

const rowHeight = 48;
const usesTwelveHourTime = new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions().hour12 === true;
const timeFormat = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
  hourCycle: usesTwelveHourTime ? "h12" : "h23",
  timeZone: "UTC",
});
const twoDigits = new Intl.NumberFormat(undefined, { minimumIntegerDigits: 2 });
const oneDigit = new Intl.NumberFormat();
const hours = Array.from({ length: usesTwelveHourTime ? 12 : 24 }, (_, index) =>
  usesTwelveHourTime ? oneDigit.format(index + 1) : twoDigits.format(index)
);
const minutes = Array.from({ length: 60 }, (_, minute) => twoDigits.format(minute));

export function ReminderTimePicker({ value, disabled, onChange }: {
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const [visible, setVisible] = useState(false);
  const hour = Number(value.slice(0, 2));
  const minute = Number(value.slice(3));
  const close = () => setVisible(false);
  const open = () => {
    Keyboard.dismiss();
    setVisible(true);
  };

  return (
    <>
      <SettingsRow
        label="Reminder time"
        value={timeFormat.format(new Date(Date.UTC(2000, 0, 1, hour, minute)))}
        {...(disabled ? {} : { onPress: open })}
      />
      <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
        <TimeSheet initialHour={hour} initialMinute={minute} onCancel={close} onSet={(time) => {
          onChange(time);
          close();
        }} />
      </Modal>
    </>
  );
}

function TimeSheet({ initialHour, initialMinute, onCancel, onSet }: {
  initialHour: number;
  initialMinute: number;
  onCancel: () => void;
  onSet: (value: string) => void;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [hour, setHour] = useState(initialHour);
  const [minute, setMinute] = useState(initialMinute);
  const period = Math.floor(hour / 12);
  const hourIndex = usesTwelveHourTime ? (hour + 11) % 12 : hour;
  const chooseHour = (index: number) => {
    setHour((current) => usesTwelveHourTime ? Math.floor(current / 12) * 12 + (index + 1) % 12 : index);
  };
  const confirm = () => onSet(`${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`);

  return (
    <View style={styles.overlay}>
      <Pressable accessible={false} importantForAccessibility="no" onPress={onCancel} style={styles.backdrop} />
      <View accessibilityViewIsModal onAccessibilityEscape={onCancel} style={[styles.sheet, { backgroundColor: theme.surface }]}>
        <ScrollView bounces={false} style={styles.sheetScroll} contentContainerStyle={[styles.content, { paddingBottom: 16 + insets.bottom }]}>
          <View style={styles.header}>
            <Heading accessibilityRole="header" style={styles.title}>Reminder time</Heading>
            <Pressable accessibilityRole="button" onPress={onCancel} style={styles.cancel}>
              <Body style={[styles.cancelLabel, { color: theme.primary }]}>Cancel</Body>
            </Pressable>
          </View>
          <View style={styles.wheels}>
            <TimeWheel label="Hour" options={hours} index={hourIndex} onChange={chooseHour} />
            <TimeWheel label="Minute" options={minutes} index={minute} onChange={setMinute} />
          </View>
          {usesTwelveHourTime ? (
            <View accessibilityRole="radiogroup" style={[styles.period, { backgroundColor: theme.surfaceMuted }]}>
              {["AM", "PM"].map((label, index) => {
                const selected = index === period;
                return (
                  <Pressable key={label} accessibilityRole="radio" accessibilityState={{ selected }}
                    onPress={() => setHour((current) => current % 12 + index * 12)}
                    style={[styles.periodOption, selected && { backgroundColor: theme.primaryTint }]}>
                    <Body style={[styles.periodLabel, { color: selected ? theme.primary : theme.textMuted }]}>{label}</Body>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          <Button label="Set time" onPress={confirm} />
        </ScrollView>
      </View>
    </View>
  );
}

function TimeWheel({ label, options, index, onChange }: {
  label: string;
  options: string[];
  index: number;
  onChange: (index: number) => void;
}) {
  const theme = useTheme();
  const scroll = useRef<ScrollView>(null);
  const [initialOffset] = useState(() => ({ x: 0, y: index * rowHeight }));
  const lastIndex = useRef(index);
  const clamp = (position: number) => Math.min(options.length - 1, Math.max(0, position));
  const updateIndex = (next: number) => {
    if (next === lastIndex.current) return;
    lastIndex.current = next;
    onChange(next);
  };
  const select = (position: number) => {
    const next = clamp(position);
    updateIndex(next);
    scroll.current?.scrollTo({ y: next * rowHeight, animated: false });
  };

  return (
    <View accessible accessibilityRole="adjustable" accessibilityLabel={label}
      accessibilityValue={{ text: options[index] }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={({ nativeEvent }) => select(lastIndex.current + (nativeEvent.actionName === "increment" ? 1 : -1))}
      style={styles.wheel}>
      <Body muted style={styles.wheelLabel}>{label}</Body>
      <View style={styles.wheelTrack}>
        <View pointerEvents="none" style={[styles.selection, { backgroundColor: theme.primaryTint }]} />
        <ScrollView
          ref={scroll}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          contentOffset={initialOffset}
          contentContainerStyle={styles.wheelOptions}
          contentInsetAdjustmentBehavior="never"
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
          bounces={false}
          decelerationRate="fast"
          snapToInterval={rowHeight}
          scrollEventThrottle={16}
          onScroll={({ nativeEvent }) => updateIndex(clamp(Math.round(nativeEvent.contentOffset.y / rowHeight)))}>
          {options.map((option, position) => (
            <Pressable key={option} onPress={() => select(position)} style={styles.wheelOption}>
              <Body style={[
                styles.number,
                { color: position === index ? theme.primary : theme.textMuted, fontWeight: position === index ? "800" : "500" },
              ]}>{option}</Body>
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end" },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(8,21,47,0.44)" },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: "hidden", maxHeight: "90%" },
  sheetScroll: { flexGrow: 0 },
  content: { gap: 16, paddingHorizontal: 20, paddingTop: 16 },
  header: { flexDirection: "row", alignItems: "center", gap: 12 },
  title: { flex: 1 },
  cancel: { minHeight: 44, minWidth: 44, justifyContent: "center" },
  cancelLabel: { fontWeight: "700" },
  wheels: { flexDirection: "row", gap: 12 },
  wheel: { flex: 1, alignItems: "stretch", gap: 4 },
  wheelLabel: { textAlign: "center", fontSize: 14, fontWeight: "600" },
  wheelTrack: { height: rowHeight * 3 },
  selection: { position: "absolute", top: rowHeight, height: rowHeight, left: 0, right: 0, borderRadius: 14 },
  wheelOptions: { paddingVertical: rowHeight },
  wheelOption: { height: rowHeight, justifyContent: "center", alignItems: "center" },
  number: { fontSize: 24, lineHeight: 28, fontVariant: ["tabular-nums"] },
  period: { flexDirection: "row", alignSelf: "center", gap: 4, padding: 4, borderRadius: 14 },
  periodOption: { minWidth: 68, minHeight: 44, paddingHorizontal: 10, borderRadius: 10, justifyContent: "center", alignItems: "center" },
  periodLabel: { fontSize: 14, fontWeight: "700" },
});
