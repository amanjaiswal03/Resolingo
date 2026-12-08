import { useLayoutEffect, type PropsWithChildren } from "react";
import { View } from "react-native";
import { Tabs, useIsFocused } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import { TabIcon, TabPressButton } from "@/components/TabIcon";
import { LessonCreationProvider } from "@/home/LessonCreationProvider";
import { CloseOtherLanguagePlayer } from "@/lessons/CloseOtherLanguagePlayer";
import { LessonDeleteProvider } from "@/lessons/delete-lesson";
import { tabBarBottomPadding, tabBarHeight } from "@/playback/PlaybackProvider";
import { useSession } from "@/session/SessionProvider";
import { useTheme } from "@/theme/tokens";
function TabReveal({ children }: PropsWithChildren) {
  const focused = useIsFocused();
  const reduceMotion = useReducedMotion();
  const reveal = useSharedValue(1);
  useLayoutEffect(() => {
    if (!focused || reduceMotion) {
      reveal.set(1);
      return;
    }
    reveal.set(0);
    reveal.set(withTiming(1, { duration: 200, easing: Easing.out(Easing.cubic) }));
  }, [focused, reduceMotion, reveal]);
  // Keep the content visible even if switching tabs interrupts the reveal.
  const style = useAnimatedStyle(() => ({
    opacity: 0.9 + 0.1 * reveal.get(),
    transform: [{ translateY: 5 * (1 - reveal.get()) }],
  }));
  return <Animated.View style={[{ flex: 1 }, style]}>{children}</Animated.View>;
}

export default function TabsLayout() {
  const theme = useTheme();
  const { bottom } = useSafeAreaInsets();
  const { user } = useSession();
  if (!user) return <View style={{ flex: 1, backgroundColor: theme.background }} />;
  return (
    <LessonDeleteProvider>
    <LessonCreationProvider key={user.uid}>
    <CloseOtherLanguagePlayer />
    <Tabs
      screenLayout={({ children }) => <TabReveal>{children}</TabReveal>}
      screenOptions={{
        headerShown: false,
        // No tab transition. The "shift" and "fade" transitions drive each tab's
        // opacity with a native-driver Animated value whose JS copy only catches up
        // when the animation ends. A re-render before that (data arriving, the
        // player updating) can put a tab back at opacity 0, which shows as a blank
        // page. Switching instantly can never leave a tab invisible.
        animation: "none",
        sceneStyle: { backgroundColor: theme.background },
        tabBarActiveTintColor: theme.primary,
        tabBarInactiveTintColor: theme.textMuted,
        tabBarStyle: {
          backgroundColor: theme.surface,
          borderTopColor: theme.border,
          height: tabBarHeight(bottom),
          paddingTop: 4,
          paddingBottom: tabBarBottomPadding(bottom),
        },
        tabBarLabelStyle: { fontSize: 11, fontWeight: "700", marginTop: 2 },
        tabBarButton: ({ ref: _ref, ...props }) => <TabPressButton {...props} />,
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Today", tabBarIcon: ({ focused }) => <TabIcon name="today" focused={focused} color={focused ? theme.primary : theme.textMuted} /> }} />
      <Tabs.Screen name="history" options={{ title: "Lessons", tabBarIcon: ({ focused }) => <TabIcon name="lessons" focused={focused} color={focused ? theme.primary : theme.textMuted} /> }} />
      <Tabs.Screen name="skills" options={{ title: "Skills", tabBarIcon: ({ focused }) => <TabIcon name="skills" focused={focused} color={focused ? theme.primary : theme.textMuted} /> }} />
      <Tabs.Screen name="settings" options={{ title: "Settings", tabBarIcon: ({ focused }) => <TabIcon name="settings" focused={focused} color={focused ? theme.primary : theme.textMuted} /> }} />
    </Tabs>
    </LessonCreationProvider>
    </LessonDeleteProvider>
  );
}
