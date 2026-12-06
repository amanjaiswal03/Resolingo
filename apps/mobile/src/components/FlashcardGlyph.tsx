import { StyleSheet, View } from "react-native";

export function FlashcardGlyph({ color, backgroundColor }: { color: string; backgroundColor: string }) {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.glyph}>
      <View style={[styles.card, styles.back, { borderColor: color }]} />
      <View style={[styles.card, styles.front, { borderColor: color, backgroundColor }]}>
        <View style={[styles.line, { backgroundColor: color }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  glyph: { width: 16, height: 15 },
  card: { position: "absolute", width: 11, height: 9, borderRadius: 2, borderWidth: 1.25 },
  back: { top: 2, left: 3, transform: [{ rotate: "15deg" }] },
  front: { top: 5, left: 1, alignItems: "center", justifyContent: "center", transform: [{ rotate: "-12deg" }] },
  line: { width: 4, height: 1, borderRadius: 1 },
});
