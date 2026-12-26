import type { ReactNode } from "react";
import { Animated, Text, useWindowDimensions, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from "react-native";
import Svg, { Path } from "react-native-svg";
import { fonts, useColors } from "../lib/theme";

// "Your White Coat Starts Here", on two lines with the website's underline.
// Used by the welcome screen and the opening animation, which lands on it, so
// both are always exactly the same shape. The size fits the first line to the
// screen, so it doesn't also grow with the phone's text size.
export const HEADLINE = [["Your", "White", "Coat"], ["Starts", "Here"]];

export function useHeadlineSize() {
  const { width } = useWindowDimensions();
  return Math.min(52, (width - 44) / 7.1);
}

type Style = StyleProp<ViewStyle> | Animated.WithAnimatedValue<StyleProp<ViewStyle>>;
export function Headline({ size, line, word, under, underline, onLine }: {
  size: number;
  line?: (i: number) => Style; // the opening's movement; nothing on the page itself
  word?: (i: number) => Style;
  under?: (i: number, text: string) => ReactNode;
  underline?: Animated.AnimatedInterpolation<number>;
  onLine?: (i: number, e: LayoutChangeEvent) => void;
}) {
  const c = useColors();
  let n = -1;
  return (
    <View style={{ alignItems: "flex-start", paddingBottom: size * 0.16 }}>
      {HEADLINE.map((words, l) => (
        <Animated.View key={l} onLayout={onLine ? (e) => onLine(l, e) : undefined} style={[{ flexDirection: "row", gap: size * 0.2 }, line?.(l) as object]}>
          {words.map((w) => {
            const i = ++n;
            return (
              <View key={w}>
                {under?.(i, w)}
                <Animated.View style={word?.(i) as object}>
                  <Text allowFontScaling={false} numberOfLines={1} style={{ fontFamily: fonts.displaySemi, fontSize: size, lineHeight: size * 1.04, letterSpacing: size * -0.035, color: c.ink }}>{w}</Text>
                </Animated.View>
              </View>
            );
          })}
          {l === HEADLINE.length - 1 ? <Underline size={size} color={c.primary} show={underline} /> : null}
        </Animated.View>
      ))}
    </View>
  );
}

// The hand-drawn line. `show` (0 to 1) uncovers it from the left.
function Underline({ size, color, show }: { size: number; color: string; show?: Animated.AnimatedInterpolation<number> }) {
  const { width } = useWindowDimensions();
  const line = (
    <Svg width="100%" height="100%" viewBox="0 0 300 22" preserveAspectRatio="none">
      <Path d="M4 14C70 6 160 18 296 8" stroke={color} strokeWidth={4.5} strokeLinecap="round" fill="none" vectorEffect="non-scaling-stroke" />
    </Svg>
  );
  const box = { position: "absolute", left: 0, right: 0, bottom: size * -0.16, height: size * 0.24 } as const;
  if (!show) return <View style={box}>{line}</View>;
  // A window slides right while the line inside it stays put.
  const far = width;
  return (
    <View style={[box, { overflow: "hidden" }]}>
      <Animated.View style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, overflow: "hidden", transform: [{ translateX: show.interpolate({ inputRange: [0, 1], outputRange: [-far, 0] }) }] }}>
        <Animated.View style={{ flex: 1, transform: [{ translateX: show.interpolate({ inputRange: [0, 1], outputRange: [far, 0] }) }] }}>{line}</Animated.View>
      </Animated.View>
    </View>
  );
}
