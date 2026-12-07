import { doc, runTransaction, serverTimestamp } from "@react-native-firebase/firestore";
import type { CefrLevel, LanguageId } from "@resolingo/shared";
import { firestore } from "./firebase";

type GermanPath = { uid: string; nativeLanguage: LanguageId; level: CefrLevel };
type PathProfile = { nativeLanguage?: unknown; targetLanguage?: unknown; level?: unknown; deletionRequested?: unknown } | undefined;

function matchesPath(profile: PathProfile, { nativeLanguage, level }: GermanPath): boolean {
  return profile?.targetLanguage === "de-DE" && profile.nativeLanguage === nativeLanguage &&
    profile.level === level && profile.deletionRequested !== true;
}

/** One device can show each German level invitation for an account. */
export function claimLevelInvitation(path: GermanPath): Promise<boolean> {
  const { uid, level } = path;
  const profileRef = doc(firestore, "users", uid);
  const inviteRef = doc(firestore, "users", uid, "curriculumInvites", `de-DE_${level}`);
  return runTransaction(firestore, async (transaction) => {
    const [profile, invite] = await Promise.all([transaction.get(profileRef), transaction.get(inviteRef)]);
    if (!matchesPath(profile.data(), path) || invite.exists()) return false;
    transaction.set(inviteRef, { offeredAt: serverTimestamp() });
    return true;
  });
}

/** Preserve a settings change made while the invitation was open. */
export function advanceLearningLevel(path: GermanPath, nextLevel: CefrLevel): Promise<void> {
  const reference = doc(firestore, "users", path.uid);
  return runTransaction(firestore, async (transaction) => {
    const profile = (await transaction.get(reference)).data();
    if (matchesPath(profile, { ...path, level: nextLevel })) return;
    if (!matchesPath(profile, path)) throw new Error("Your learning preferences changed.");
    transaction.update(reference, { level: nextLevel, updatedAt: serverTimestamp() });
  });
}
