import type { ComponentRef } from "react";
import { Animated, type View } from "react-native";

// What the opening animation (components/opening.tsx) and the welcome screen
// share. The opening's cap and headline land on the welcome screen's own, so
// those stay hidden (`landed`) until the moving ones arrive, and the rest of
// the page comes in once the headline has passed (`rest`).
export const landed = new Animated.Value(0);
export const rest = new Animated.Value(0);
export type ViewRef = ComponentRef<typeof View>;
export const spots: { logo: ViewRef | null; headline: ViewRef | null } = { logo: null, headline: null };

// Everything on the page shows, whatever happened to the opening.
export function showPage() {
  landed.setValue(1);
  rest.stopAnimation();
  rest.setValue(1);
}
