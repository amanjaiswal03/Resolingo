import { NativeEventEmitter, NativeModules, Platform, TurboModuleRegistry } from "react-native";

/**
 * Stack screens report transition progress through a native-driven Animated
 * value. React Native logs "Sending `onAnimatedValueUpdate` with no listeners
 * registered" when that update arrives in the moment before JS has subscribed.
 * One listener for the life of the process closes that gap. It does not
 * change the animation.
 */
type AnimatedNativeModule = {
  addListener?: (eventType: string) => void;
  removeListeners?: (count: number) => void;
};

const nativeAnimated = (NativeModules.NativeAnimatedModule ?? TurboModuleRegistry.get("NativeAnimatedModule")) as AnimatedNativeModule | null;

if (Platform.OS === "ios" && nativeAnimated?.addListener && nativeAnimated.removeListeners) {
  new NativeEventEmitter(nativeAnimated as {
    addListener: (eventType: string) => void;
    removeListeners: (count: number) => void;
  }).addListener("onAnimatedValueUpdate", () => undefined);
}
