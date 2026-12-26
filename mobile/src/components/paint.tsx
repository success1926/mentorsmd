import { Image } from "expo-image";
import { useFocusEffect, useNavigation, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { AccessibilityInfo, Platform, Pressable, ScrollView, StyleSheet, Text, useColorScheme, View, type StyleProp, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle } from "react-native-svg";
import { fonts, useColors } from "../lib/theme";
import { money } from "../lib/format";
import { type Mentor } from "../lib/live";
import { H, HeroScrolled, Icon, SchoolLogo, SS, TT } from "./ui";

// The painted look (Dec 2026): brush-stroke panels, the hero at the top of
// Home, swipeable cards, hour rings and the dark numbers block.
// The panels are small pictures in assets/paint, drawn once.

export type PaintKind = "lav" | "plum" | "rose" | "blue";
const SRC = {
  lav: require("../../assets/paint/pl.jpg"),
  plum: require("../../assets/paint/pp.jpg"),
  rose: require("../../assets/paint/pr.jpg"),
  blue: require("../../assets/paint/pb.jpg"),
} as const;

// Lavender is the only light panel; on a dark phone it becomes plum.
// `ink` is the text color to use on top.
export function usePaint(kind: PaintKind) {
  const dark = useColorScheme() === "dark";
  const k: PaintKind = dark && kind === "lav" ? "plum" : kind;
  return { src: SRC[k], light: k === "lav", ink: k === "lav" ? "#1B1834" : "#FFFFFF" };
}

// Fills its parent with paint; put content on top.
export function PaintFill({ kind, wash }: { kind: PaintKind; wash?: boolean }) {
  const p = usePaint(kind);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Image source={p.src} style={StyleSheet.absoluteFill} contentFit="cover" />
      {wash ? <View style={[StyleSheet.absoluteFill, { backgroundColor: p.light ? "rgba(241,237,255,0.5)" : "rgba(17,14,34,0.45)" }]} /> : null}
    </View>
  );
}

export function Painted({ kind, children, style }: { kind: PaintKind; children?: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ borderRadius: 12, overflow: "hidden" }, style]}>
      <PaintFill kind={kind} />
      {children}
    </View>
  );
}

type Nav = { getState: () => { type?: string } | undefined; getParent: () => Nav | undefined; setOptions: (o: { statusBarStyle: "light" | "auto" }) => void };
// White clock and battery while a dark panel is behind them; only for the
// screen you're looking at, and only until it scrolls. iPhones take the color
// from the stack's screen, not from StatusBar.
export function LightStatusBar({ on = true }: { on?: boolean }) {
  const navigation = useNavigation();
  const scrolled = useContext(HeroScrolled);
  const [focused, setFocused] = useState(false);
  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => setFocused(false);
  }, []));
  const light = on && focused && !scrolled;
  useEffect(() => {
    if (Platform.OS !== "ios") return;
    // A tab's color is set on the stack screen that holds the tabs.
    let nav: Nav | undefined = navigation as unknown as Nav;
    while (nav && nav.getState()?.type !== "stack") nav = nav.getParent();
    if (!nav) return;
    const screen = nav;
    screen.setOptions({ statusBarStyle: light ? "light" : "auto" });
    return () => screen.setOptions({ statusBarStyle: "auto" });
  }, [light, navigation]);
  return light ? <StatusBar style="light" /> : null;
}

// The panel at the top of Home, Log In and Sign Up. Pass to Screen's `hero`.
export function Hero({ kind, title, sub, back, corner, size = 50, children }: { kind: PaintKind; title: string; sub?: string; back?: boolean; corner?: ReactNode; size?: number; children?: ReactNode }) {
  const p = usePaint(kind);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  return (
    <View style={{ paddingTop: insets.top + (back ? 12 : 22), paddingHorizontal: 20, paddingBottom: children ? 20 : 30, borderBottomLeftRadius: 16, borderBottomRightRadius: 16, overflow: "hidden" }}>
      <PaintFill kind={kind} />
      <LightStatusBar on={!p.light} />
      {back ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
          style={{ width: 44, height: 44, borderRadius: 9, backgroundColor: p.light ? "rgba(255,255,255,0.6)" : "rgba(255,255,255,0.16)", alignItems: "center", justifyContent: "center", marginBottom: 20 }}>
          <Icon name="chevron-left" size={22} color={p.ink} />
        </Pressable>
      ) : null}
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
        <Text accessibilityRole="header" style={{ flex: 1, fontFamily: fonts.display, fontSize: size, lineHeight: size * 1.04, letterSpacing: -size * 0.03, color: p.ink }}>{title}</Text>
        {corner}
      </View>
      {sub ? <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 16, lineHeight: 23, color: p.ink, marginTop: 12, marginBottom: children ? 22 : 0 }}>{sub}</Text> : children ? <View style={{ height: 20 }} /> : null}
      {children}
    </View>
  );
}

// Days, hours and minutes until a time; ticks twice a minute.
export function Countdown({ to }: { to: string }) {
  const c = useColors();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, new Date(to).getTime() - now);
  if (!left)
    return (
      <View style={{ backgroundColor: c.tint, borderRadius: 8, paddingVertical: 14, alignItems: "center" }}>
        <TT>This Call Has Started</TT>
      </View>
    );
  const parts: [number, string][] = [[Math.floor(left / 86_400_000), "days"], [Math.floor((left % 86_400_000) / 3_600_000), "hours"], [Math.floor((left % 3_600_000) / 60_000), "min"]];
  return (
    <View accessible accessibilityLabel={`Starts in ${parts.map(([n, l]) => `${n} ${l}`).join(", ")}`} style={{ flexDirection: "row", gap: 8 }}>
      {parts.map(([n, l]) => (
        <View key={l} style={{ flex: 1, backgroundColor: c.tint, borderRadius: 8, paddingVertical: 9, alignItems: "center" }}>
          <Text style={{ fontFamily: fonts.display, fontSize: 27, lineHeight: 31, color: c.ink }}>{n}</Text>
          <Text style={{ fontFamily: fonts.body, fontSize: 13, color: c.muted }}>{l}</Text>
        </View>
      ))}
    </View>
  );
}

// The white card in the Home hero: who the next call is with, and when.
export function NextCall({ name, when, start, children }: { name: string; when: string; start: string; children?: ReactNode }) {
  const c = useColors();
  return (
    <View style={{ backgroundColor: c.surface, borderRadius: 10, padding: 16, gap: 12, shadowColor: "#140846", shadowOpacity: 0.3, shadowRadius: 18, shadowOffset: { width: 0, height: 12 }, elevation: 6 }}>
      <View style={{ gap: 3 }}>
        <SS>Next Call</SS>
        <Text style={{ fontFamily: fonts.display, fontSize: 31, lineHeight: 35, letterSpacing: -0.4, color: c.ink }}>{name}</Text>
        <SS>{when}</SS>
      </View>
      <Countdown to={start} />
      {children}
    </View>
  );
}

// A big section title with an optional link on the right.
export function SecTop({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-end", gap: 8 }}>
      <H style={{ fontSize: 31, lineHeight: 35, flexShrink: 1 }}>{title}</H>
      {children}
    </View>
  );
}

// Needs Your Attention: a dot, what it is, and where it goes.
export type Attn = { key: string; tone?: "warn" | "bad" | "pink"; title: string; sub?: string; go: () => void };
const DOT = { warn: "#E3A008", bad: "#D4352A", pink: "#F07FA6" };
export function AttnList({ items }: { items: Attn[] }) {
  const c = useColors();
  return (
    <View style={{ borderBottomWidth: 1, borderColor: c.rule }}>
      {items.map((a) => (
        <Pressable key={a.key} accessibilityRole="button" onPress={a.go}
          style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 13, borderTopWidth: 1, borderColor: c.rule, paddingVertical: 16, opacity: pressed ? 0.6 : 1 })}>
          <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: a.tone ? DOT[a.tone] : c.primary }} />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <TT>{a.title}</TT>
            {a.sub ? <SS>{a.sub}</SS> : null}
          </View>
          <Icon name="chevron-right" size={18} color={c.faint} />
        </Pressable>
      ))}
    </View>
  );
}

// Cards you swipe sideways, edge to edge.
export function Swipe({ children, width }: { children: ReactNode; width: number }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={width + 12} decelerationRate="fast"
      style={{ marginHorizontal: -20, flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}>
      {children}
    </ScrollView>
  );
}

export function HourRing({ used, total, label, sub }: { used: number; total: number; label: string; sub: string }) {
  const c = useColors();
  const r = 31;
  const round = 2 * Math.PI * r;
  const done = total ? Math.min(1, Math.max(0, used / total)) : 0;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
      <Svg width={74} height={74} viewBox="0 0 74 74">
        <Circle cx={37} cy={37} r={r} fill="none" stroke={c.track} strokeWidth={7} />
        {done ? <Circle cx={37} cy={37} r={r} fill="none" stroke={c.primary} strokeWidth={7} strokeLinecap="round" strokeDasharray={`${round}`} strokeDashoffset={round * (1 - done)} transform="rotate(-90 37 37)" /> : null}
      </Svg>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontFamily: fonts.display, fontSize: 27, lineHeight: 31, color: c.ink }}>{label}</Text>
        <SS>{sub}</SS>
      </View>
    </View>
  );
}

// One package in the swipe row: a white card tucked into a painted corner.
export const PACK_W = 284;
const KINDS: PaintKind[] = ["lav", "rose", "blue", "plum"];
export function PackTile({ i, title, sub, used, total, left, leftOf, note, badge, onPress }: { i: number; title: string; sub: string; used: number; total: number; left: string; leftOf: string; note?: string; badge?: ReactNode; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${title}, ${sub}, ${left} ${leftOf}${note ? `, ${note}` : ""}`} onPress={onPress} style={({ pressed }) => ({ width: PACK_W, opacity: pressed ? 0.85 : 1 })}>
      <Painted kind={KINDS[i % 4]!} style={{ paddingTop: 16, paddingLeft: 16, flexGrow: 1 }}>
        <View style={{ backgroundColor: c.surface, borderTopLeftRadius: 10, padding: 16, gap: 12, flexGrow: 1 }}>
          <View style={{ gap: 2 }}>
            <TT numberOfLines={2}>{title}</TT>
            <SS numberOfLines={1}>{sub}</SS>
          </View>
          <HourRing used={used} total={total} label={left} sub={leftOf} />
          {note ? <SS>{note}</SS> : null}
          {badge}
        </View>
      </Painted>
    </Pressable>
  );
}

// The dark block of big numbers.
export function Nums({ title, rows }: { title: string; rows: { label: string; value: string; onPress?: () => void }[] }) {
  const c = useColors();
  return (
    <View style={{ backgroundColor: c.night, borderRadius: 10, paddingHorizontal: 20, paddingTop: 24, paddingBottom: 10 }}>
      <H style={{ color: "#FFFFFF", fontSize: 31, lineHeight: 35, marginBottom: 18 }}>{title}</H>
      {rows.map((r) => (
        <Pressable key={r.label} accessibilityRole={r.onPress ? "button" : undefined} disabled={!r.onPress} onPress={r.onPress}
          style={({ pressed }) => ({ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12, borderTopWidth: 1, borderColor: c.nightLine, paddingVertical: 13, opacity: pressed ? 0.7 : 1 })}>
          <Text style={{ fontFamily: fonts.body, fontSize: 15.5, lineHeight: 20, color: "#FFFFFF", flexShrink: 1 }}>{r.label}</Text>
          <Text style={{ fontFamily: fonts.display, fontSize: 38, lineHeight: 43, letterSpacing: -0.6, color: "#FFFFFF" }}>{r.value}</Text>
        </Pressable>
      ))}
    </View>
  );
}

// A mentor in a swipe row on Home.
export const TILE_W = 210;
export function MentorTile({ m }: { m: Mentor }) {
  const c = useColors();
  const router = useRouter();
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push(`/profile/${m.id}`)} style={({ pressed }) => ({ width: TILE_W, gap: 4, opacity: pressed ? 0.8 : 1 })}>
      {m.photo ? (
        <Image source={{ uri: m.photo }} contentFit="cover" contentPosition="top" style={{ width: TILE_W, height: 170, borderRadius: 10, backgroundColor: c.avatar, marginBottom: 8 }} />
      ) : (
        <View style={{ width: TILE_W, height: 170, borderRadius: 10, backgroundColor: c.avatar, alignItems: "center", justifyContent: "center", marginBottom: 8 }}>
          <Text style={{ fontFamily: fonts.display, fontSize: 54, color: c.deep }}>{m.init}</Text>
        </View>
      )}
      <TT>{m.name}</TT>
      {m.school ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <SchoolLogo name={m.school} size={24} logo={m.logos?.[m.school]} />
          <SS numberOfLines={2} style={{ flexShrink: 1 }}>{m.school}</SS>
        </View>
      ) : null}
      {m.rate ? <SS>{money(m.rate)}/hr{m.rating != null && m.reviews ? ` · ★ ${m.rating.toFixed(1)} (${m.reviews})` : ""}</SS> : null}
    </Pressable>
  );
}

// Draws the screen again every 30 seconds, so Join appears on time.
export function useTick() {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);
}

// True when the phone asks for less motion.
export function useReducedMotion() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => { if (live) setOn(v); }).catch(() => {});
    const s = AccessibilityInfo.addEventListener("reduceMotionChanged", setOn);
    return () => { live = false; s.remove(); };
  }, []);
  return on;
}
