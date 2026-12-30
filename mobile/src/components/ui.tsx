import { Feather } from "@expo/vector-icons";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { createContext, useContext, useState, type ComponentProps, type ComponentRef, type ReactNode, type Ref } from "react";
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, useColorScheme, View,
  type StyleProp, type TextStyle, type ViewStyle,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Path } from "react-native-svg";
import { SITE } from "../lib/api";
import { useOverlay } from "../lib/overlay";
import { orderStatus, TONE_CHIP, type StatusAudience, type StatusOrderLike } from "../lib/statusLabels";
import { fonts, useColors, type Colors } from "../lib/theme";

export type IconName = ComponentProps<typeof Feather>["name"];
export const Icon = ({ name, size = 20, color }: { name: IconName; size?: number; color?: string }) => {
  const c = useColors();
  return <Feather name={name} size={size} color={color || c.ink} />;
};

// The graduation cap with the stethoscope tassel: the website's logo and the
// app's icon. In dark mode the cap is lighter, so it shows on the dark page.
export const capColors = (dark: boolean) => (dark ? { top: "#CFC4FF", base: "#8B74F5", hole: "#110E22" } : { top: "#2B1F6B", base: "#5536D6", hole: "#FFFFFF" });
export function Logo({ size = 40 }: { size?: number }) {
  const cap = capColors(useColorScheme() === "dark");
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      <Path d="M17 28v10c0 8 30 8 30 0V28l-15 7z" fill={cap.base} />
      <Path d="M32 7l28 14-28 14L4 21z" fill={cap.top} />
      <Circle cx={32} cy={21} r={2.6} fill="#F07FA6" />
      <Path d="M32 21l21 4.5V40" fill="none" stroke="#F07FA6" strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx={53} cy={46} r={5.5} fill="#F07FA6" />
      <Circle cx={53} cy={46} r={2.2} fill={cap.hole} />
    </Svg>
  );
}

// ---------- screens ----------
// True inside the bottom tabs (components/tabs.tsx), where the tab bar
// already covers the phone's home bar.
export const InTabs = createContext(false);
// Whether the screen has scrolled, for the painted panel at its top.
export const HeroScrolled = createContext(false);
// A screen: safe area at the top, scrolling content with 20pt sides.
// `footer` stays pinned under the content (a message box, say) and moves up with the keyboard.
// `hero` is a painted panel that starts behind the status bar, edge to edge (components/paint.tsx).
// Once it scrolls, a plain strip sits behind the clock so text never runs through it.
export function Screen({ children, footer, edges = ["top"], scroll = true, hero }: { children: ReactNode; footer?: ReactNode; edges?: ("top" | "bottom")[]; scroll?: boolean; hero?: ReactNode }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const inTabs = useContext(InTabs);
  // Room for the home bar, unless something else already leaves it.
  const homeBar = inTabs || footer || edges.includes("bottom") ? 0 : insets.bottom;
  const [scrolled, setScrolled] = useState(false);
  const onScroll = hero ? (e: { nativeEvent: { contentOffset: { y: number } } }) => setScrolled(e.nativeEvent.contentOffset.y > 12) : undefined;
  if (hero) edges = edges.filter((e) => e !== "top");
  const body = scroll ? (
    <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: hero ? 0 : 8, paddingBottom: 32 + homeBar, gap: 22, flexGrow: 1 }} keyboardShouldPersistTaps="handled"
      scrollEventThrottle={1} onScroll={onScroll} onScrollEndDrag={onScroll} onMomentumScrollEnd={onScroll}>
      {hero ? <HeroScrolled.Provider value={scrolled}><View style={{ marginHorizontal: -20 }}>{hero}</View></HeroScrolled.Provider> : null}
      {children}
    </ScrollView>
  ) : (
    <View style={{ flex: 1 }}>{children}</View>
  );
  return (
    <SafeAreaView edges={footer ? [...edges, "bottom"] : edges} style={{ flex: 1, backgroundColor: c.bg }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        {body}
        {footer ? <View style={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 8, gap: 8, borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.rule, backgroundColor: c.bg }}>{footer}</View> : null}
      </KeyboardAvoidingView>
      {hero && scrolled ? <View style={{ position: "absolute", top: 0, left: 0, right: 0, height: insets.top, backgroundColor: c.bg }} /> : null}
    </SafeAreaView>
  );
}

export function Hdr({ title, sub }: { title: string; sub?: string }) {
  const c = useColors();
  const router = useRouter();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
        style={{ width: 44, height: 44, borderRadius: 9, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, alignItems: "center", justifyContent: "center" }}>
        <Icon name="chevron-left" size={22} />
      </Pressable>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontFamily: fonts.bodySemi, fontSize: 17, color: c.ink }} numberOfLines={1}>{title}</Text>
        {sub ? <Text style={{ fontFamily: fonts.body, fontSize: 13, color: c.muted }} numberOfLines={1}>{sub}</Text> : null}
      </View>
    </View>
  );
}

export function Loading({ label }: { label?: string }) {
  const c = useColors();
  return (
    <View style={{ padding: 32, alignItems: "center", gap: 10 }}>
      <ActivityIndicator color={c.primary} />
      {label ? <Small>{label}</Small> : null}
    </View>
  );
}

// A list with nothing in it yet: a title, what will show here, and an
// optional next step. The one empty-state look for the app.
export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: { label: string; onPress: () => void } }) {
  return (
    <Card>
      <TT>{title}</TT>
      {children ? <Note>{children}</Note> : null}
      {action ? <Btn kind="line" sm label={action.label} onPress={action.onPress} /> : null}
    </Card>
  );
}

// "Couldn't load this" with Try again: the one error card for the app.
export function LoadError({ error, onRetry, title = "Couldn’t Load This" }: { error: string; onRetry?: () => void; title?: string }) {
  return (
    <Card tone="warn">
      <TT>{title}</TT>
      <Note>{error}</Note>
      {onRetry ? <Btn kind="line" sm label="Try Again" onPress={onRetry} /> : null}
    </Card>
  );
}

// ---------- text ----------
type TP = { children: ReactNode; style?: StyleProp<TextStyle>; numberOfLines?: number };
export function T({ children, style }: TP) {
  const c = useColors();
  return <Text style={[{ fontFamily: fonts.display, fontSize: 44, lineHeight: 46, letterSpacing: -1.2, color: c.ink }, style]}>{children}</Text>;
}
export function H({ children, style }: TP) {
  const c = useColors();
  return <Text style={[{ fontFamily: fonts.display, fontSize: 27, lineHeight: 31, letterSpacing: -0.4, color: c.ink }, style]}>{children}</Text>;
}
export function Eyebrow({ children, style }: TP) {
  const c = useColors();
  return <Text style={[{ fontFamily: fonts.bodyMedium, fontSize: 15, lineHeight: 20, color: c.muted }, style]}>{children}</Text>;
}
export function Note({ children, style, ink }: TP & { ink?: boolean }) {
  const c = useColors();
  return <Text style={[{ fontFamily: fonts.body, fontSize: 15, lineHeight: 21, color: ink ? c.ink : c.muted }, style]}>{children}</Text>;
}
export function Small({ children, style }: TP) {
  const c = useColors();
  return <Text style={[{ fontFamily: fonts.body, fontSize: 13.5, lineHeight: 18, color: c.muted }, style]}>{children}</Text>;
}
export function TT({ children, style, numberOfLines }: TP) {
  const c = useColors();
  return <Text numberOfLines={numberOfLines} style={[{ fontFamily: fonts.bodySemi, fontSize: 16, lineHeight: 21, color: c.ink }, style]}>{children}</Text>;
}
export function SS({ children, style, numberOfLines }: TP) {
  const c = useColors();
  return <Text numberOfLines={numberOfLines} style={[{ fontFamily: fonts.body, fontSize: 14, lineHeight: 19, color: c.muted }, style]}>{children}</Text>;
}
export function Price({ children, style }: TP) {
  const c = useColors();
  return <Text style={[{ fontFamily: fonts.bodyBold, fontSize: 15, color: c.ink, fontVariant: ["tabular-nums"] }, style]}>{children}</Text>;
}
export function Stars({ children }: { children: ReactNode }) {
  const c = useColors();
  return <Text style={{ fontFamily: fonts.bodyBold, fontSize: 13, color: c.primary }}>{children}</Text>;
}

// ---------- show / hide ----------
// The one look for anything that opens and closes (like the website's
// Collapsible): the same chevron that turns, the same padding and type, and
// an optional count pill. `defaultOpen` for sections that start open.
export function CountPill({ n }: { n: number }) {
  const c = useColors();
  return (
    <View style={{ minWidth: 22, height: 20, borderRadius: 6, paddingHorizontal: 7, backgroundColor: c.tint, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ fontFamily: fonts.bodySemi, fontSize: 12, color: c.deep, fontVariant: ["tabular-nums"] }}>{n}</Text>
    </View>
  );
}
function Chevron({ open, color }: { open: boolean; color?: string }) {
  const c = useColors();
  return <View style={{ transform: [{ rotate: open ? "180deg" : "0deg" }] }}><Feather name="chevron-down" size={18} color={color || c.muted} /></View>;
}
export function Collapsible({ title, count, defaultOpen = false, children }: { title: string; count?: number; defaultOpen?: boolean; children: ReactNode }) {
  const c = useColors();
  const [open, setOpen] = useState(defaultOpen);
  return (
    <View style={{ gap: 10 }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={count != null ? `${title}, ${count}` : title} onPress={() => setOpen((o) => !o)} hitSlop={8}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4, opacity: pressed ? 0.6 : 1 })}>
        <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 17, color: c.ink }}>{title}</Text>
        {count != null ? <CountPill n={count} /> : null}
        <View style={{ flex: 1 }} />
        <Chevron open={open} />
      </Pressable>
      {open ? children : null}
    </View>
  );
}
// Long text cut to a few lines, with "Read more" / "Show less" and the same chevron.
export function ReadMore({ text, lines = 6, over = 420, ink }: { text: string; lines?: number; over?: number; ink?: boolean }) {
  const c = useColors();
  const [open, setOpen] = useState(false);
  const long = text.length > over;
  return (
    <View style={{ gap: 6 }}>
      <Text numberOfLines={open || !long ? undefined : lines} style={{ fontFamily: fonts.body, fontSize: 15, lineHeight: 21, color: ink ? c.ink : c.muted }}>{text}</Text>
      {long ? (
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((o) => !o)} hitSlop={13} style={{ flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start" }}>
          <Text style={{ fontFamily: fonts.bodySemi, fontSize: 14, color: c.link }}>{open ? "Show Less" : "Read More"}</Text>
          <Chevron open={open} color={c.link} />
        </Pressable>
      ) : null}
    </View>
  );
}

// ---------- layout ----------
export const Sec = ({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) => <View style={[{ gap: 10 }, style]}>{children}</View>;
export const SecH = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>{children}</View>;
export const RowV = ({ children, gap = 10, style }: { children: ReactNode; gap?: number; style?: StyleProp<ViewStyle> }) => <View style={[{ flexDirection: "row", alignItems: "center", gap }, style]}>{children}</View>;
export const Grow = ({ children, gap = 2 }: { children: ReactNode; gap?: number }) => <View style={{ flex: 1, minWidth: 0, gap }}>{children}</View>;

type Tone = "plain" | "tint" | "warn" | "danger";
function toneStyle(c: Colors, tone: Tone): ViewStyle {
  // Thin line on top instead of a box; only warnings keep a filled box.
  if (tone === "warn") return { backgroundColor: c.warnBg, borderRadius: 10, padding: 16 };
  if (tone === "danger") return { backgroundColor: c.dangerBg, borderRadius: 10, padding: 16 };
  return { borderTopWidth: 1, borderColor: c.rule, paddingVertical: 16 };
}
export function Card({ children, tone = "plain", onPress, row, style }: { children: ReactNode; tone?: Tone; onPress?: () => void; row?: boolean; style?: StyleProp<ViewStyle> }) {
  const c = useColors();
  const base: ViewStyle = { gap: 10, ...toneStyle(c, tone), ...(row ? { flexDirection: "row", alignItems: "center", gap: 12 } : null) };
  if (!onPress) return <View style={[base, style]}>{children}</View>;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [base, pressed && { opacity: 0.75 }, style]}>
      {children}
    </Pressable>
  );
}

export function Row({ tt, ss, rr, onPress, left, chevron = true, last }: { tt: ReactNode; ss?: ReactNode; rr?: ReactNode; onPress?: () => void; left?: ReactNode; chevron?: boolean; last?: boolean }) {
  const c = useColors();
  const inner = (
    <>
      {left}
      <Grow>
        {typeof tt === "string" ? <TT>{tt}</TT> : tt}
        {ss ? typeof ss === "string" ? <SS>{ss}</SS> : ss : null}
      </Grow>
      {rr ? typeof rr === "string" ? <SS style={{ textAlign: "right", flexShrink: 1, maxWidth: "62%" }}>{rr}</SS> : rr : null}
      {onPress && chevron ? <Icon name="chevron-right" size={18} color={c.faint} /> : null}
    </>
  );
  const style: ViewStyle = { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 15, borderBottomWidth: last ? 0 : 1, borderColor: c.rule };
  if (!onPress) return <View style={style}>{inner}</View>;
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [style, pressed && { opacity: 0.6 }]}>{inner}</Pressable>;
}

const avRadius = (size: number) => (size < 30 ? 6 : 9);
export function Av({ init, photo, size = 44, pink, onPress, label = "Settings" }: { init: string; photo?: string | null; size?: number; pink?: boolean; onPress?: () => void; label?: string }) {
  const c = useColors();
  const body = photo ? (
    <Image source={{ uri: photo }} style={{ width: size, height: size, borderRadius: avRadius(size), backgroundColor: c.avatar }} contentFit="cover" />
  ) : (
    <View style={{ width: size, height: size, borderRadius: avRadius(size), backgroundColor: pink ? c.pinkSoft : c.avatar, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ fontFamily: fonts.displayRegular, fontSize: size * 0.38, color: pink ? c.danger : c.deep }}>{init}</Text>
    </View>
  );
  if (!onPress) return body;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}>{body}</Pressable>;
}

export type ChipTone = "plain" | "ok" | "warn" | "bad" | "gray" | "blue" | "pink";
export function Chip({ label, tone = "plain" }: { label: string; tone?: ChipTone }) {
  const c = useColors();
  const map: Record<ChipTone, [string, string]> = {
    plain: [c.tint, c.deep], ok: [c.okBg, c.okFg], warn: [c.warnBg, c.warnFg], bad: [c.dangerBg, c.danger], gray: [c.wash, c.muted], blue: [c.blue, c.blueInk], pink: [c.pinkSoft, c.pinkInk],
  };
  const [bg, fg] = map[tone];
  return (
    <View style={{ backgroundColor: bg, borderRadius: 6, paddingHorizontal: 9, paddingVertical: 4, alignSelf: "flex-start" }}>
      <Text style={{ fontFamily: fonts.bodySemi, fontSize: 12, color: fg }}>{label}</Text>
    </View>
  );
}
export const Chips = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{children}</View>;

// An order's status badge: the same words and colour as the website (lib/statusLabels.ts).
export function StatusBadge({ order, audience }: { order: StatusOrderLike; audience: StatusAudience }) {
  const s = orderStatus(order, audience);
  return <Chip label={s.label} tone={TONE_CHIP[s.tone]} />;
}

export function FChip({ label, on, onPress }: { label: string; on?: boolean; onPress?: () => void }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: !!on }} onPress={onPress}
      style={{ borderWidth: 1, borderColor: on ? c.ink : c.edge, backgroundColor: on ? c.ink : c.surface, borderRadius: 6, paddingHorizontal: 14, paddingVertical: 10, minHeight: 44, justifyContent: "center" }}>
      <Text style={{ fontFamily: fonts.bodySemi, fontSize: 13, color: on ? c.bg : c.ink }}>{label}</Text>
    </Pressable>
  );
}
// Filter chips that scroll sideways, edge to edge.
export function FChipRow({ children }: { children: ReactNode }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20, flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8, alignItems: "center" }}>
      {children}
    </ScrollView>
  );
}

type BtnKind = "plain" | "dark" | "line" | "red" | "black";
export function Btn({ label, kind = "plain", sm, onPress, disabled, icon, style }: { label: string; kind?: BtnKind; sm?: boolean; onPress?: () => void; disabled?: boolean; icon?: IconName; style?: StyleProp<ViewStyle> }) {
  const c = useColors();
  const map: Record<BtnKind, [string, string, string?]> = {
    plain: [c.primary, c.onPrimary], dark: [c.primary, c.onPrimary], line: ["transparent", c.ink, c.edge], red: [c.danger, c.bg], black: [c.ink, c.bg],
  };
  const [bg, fg, border] = map[kind];
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [{
        minHeight: sm ? 44 : 50, paddingVertical: 8, borderRadius: 9, backgroundColor: bg, borderWidth: border ? 1 : 0, borderColor: border, paddingHorizontal: sm ? 16 : 12,
        alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8, alignSelf: sm ? "flex-start" : "stretch", opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
      }, style]}>
      {icon ? <Feather name={icon} size={18} color={fg} /> : null}
      <Text style={{ fontFamily: fonts.bodySemi, fontSize: sm ? 14.5 : 16, color: fg, textAlign: "center", flexShrink: 1 }}>{label}</Text>
    </Pressable>
  );
}
export const Btns2 = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: "row", gap: 8 }}>{children}</View>;
export const Half = ({ children }: { children: ReactNode }) => <View style={{ flex: 1 }}>{children}</View>;

export function Link({ label, onPress, red, style }: { label: string; onPress?: () => void; red?: boolean; style?: StyleProp<ViewStyle> }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={13} style={[{ alignSelf: "flex-start" }, style]}>
      <Text style={{ fontFamily: fonts.bodySemi, fontSize: 14, color: red ? c.danger : c.link }}>{label}</Text>
    </Pressable>
  );
}

export function Stat({ label, value, onPress, small }: { label: string; value: string; onPress?: () => void; small?: boolean }) {
  const c = useColors();
  const body = (
    <>
      <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 14, lineHeight: 18, color: c.muted }}>{label}</Text>
      <Text adjustsFontSizeToFit numberOfLines={1} style={{ fontFamily: fonts.display, fontSize: small ? 28 : 38, lineHeight: small ? 33 : 44, letterSpacing: -0.6, color: c.ink }}>{value}</Text>
    </>
  );
  const style: ViewStyle = { flex: 1, minWidth: 0, borderTopWidth: 2, borderColor: c.ink, paddingVertical: small ? 10 : 12, gap: 2 };
  if (!onPress) return <View style={style}>{body}</View>;
  return <Pressable onPress={onPress} style={style}>{body}</Pressable>;
}
// Small stat boxes put their value first, like the website.
export function Stat3({ label, value }: { label: string; value: string }) {
  const c = useColors();
  return (
    <View style={{ flex: 1, minWidth: 0, borderTopWidth: 2, borderColor: c.ink, paddingVertical: 10, gap: 2 }}>
      <Text adjustsFontSizeToFit numberOfLines={1} style={{ fontFamily: fonts.display, fontSize: 28, lineHeight: 33, letterSpacing: -0.4, color: c.ink }}>{value}</Text>
      <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 13.5, color: c.muted }}>{label}</Text>
    </View>
  );
}
// Two stats a row.
export function Stats({ children }: { children: ReactNode[] }) {
  const rows: ReactNode[][] = [];
  children.forEach((ch, i) => (i % 2 ? rows[rows.length - 1].push(ch) : rows.push([ch])));
  return <View style={{ gap: 10 }}>{rows.map((r, i) => <View key={i} style={{ flexDirection: "row", gap: 10 }}>{r}</View>)}</View>;
}

export function Bar({ pct }: { pct: number }) {
  const c = useColors();
  return (
    <View style={{ height: 5, borderRadius: 999, backgroundColor: c.track, overflow: "hidden" }}>
      <View style={{ height: "100%", width: `${Math.max(0, Math.min(100, pct))}%`, backgroundColor: c.primary, borderRadius: 999 }} />
    </View>
  );
}

export function DateBox({ dow, day }: { dow: string; day: string }) {
  const c = useColors();
  return (
    <View style={{ width: 52, alignItems: "center", borderRadius: 9, backgroundColor: c.tint, paddingVertical: 7 }}>
      <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 12.5, color: c.deep }}>{dow}</Text>
      <Text style={{ fontFamily: fonts.display, fontSize: 25, lineHeight: 28, color: c.deep }}>{day}</Text>
    </View>
  );
}

export function Search({ value, onChange, placeholder, onSubmit }: { value: string; onChange: (v: string) => void; placeholder: string; onSubmit?: () => void }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, height: 50, borderRadius: 9, backgroundColor: c.surface, borderWidth: 1, borderColor: c.edge, paddingHorizontal: 14 }}>
      <Icon name="search" size={20} color={c.muted} />
      <TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={c.faint} accessibilityLabel={placeholder}
        returnKeyType="search" onSubmitEditing={onSubmit} autoCorrect={false}
        style={{ flex: 1, fontFamily: fonts.body, fontSize: 15, color: c.ink }} />
      {value ? <Pressable onPress={() => onChange("")} hitSlop={13} accessibilityLabel="Clear search"><Icon name="x" size={18} color={c.muted} /></Pressable> : null}
    </View>
  );
}

// What the keyboard and password manager should expect (used by Sign Up).
const FIELD_KINDS = {
  name: { autoComplete: "name", textContentType: "name", autoCapitalize: "words", keyboardType: "default" },
  newEmail: { autoComplete: "email", textContentType: "username", autoCapitalize: "none", keyboardType: "email-address" },
  otherEmail: { autoComplete: "off", textContentType: "none", autoCapitalize: "none", keyboardType: "email-address" },
  newPassword: { autoComplete: "new-password", textContentType: "newPassword", autoCapitalize: "none", keyboardType: "default" },
  birthday: { autoComplete: "off", textContentType: "none", autoCapitalize: "none", keyboardType: "number-pad" },
  otherName: { autoComplete: "off", textContentType: "none", autoCapitalize: "words", keyboardType: "default" },
  otherPhone: { autoComplete: "off", textContentType: "none", autoCapitalize: "none", keyboardType: "phone-pad" },
} as const;
// The small label above a field, or above a set of chips.
export function FieldLabel({ children }: { children: ReactNode }) {
  const c = useColors();
  return <Text style={{ fontFamily: fonts.bodySemi, fontSize: 13, color: c.ink }}>{children}</Text>;
}
// `numeric` with `big` is a one-time code, which the phone can fill in.
// `onSubmit` runs when Return is pressed; `next` labels that key Next (the
// caller moves to the next box) instead of Go.
export function Field({ label, value, onChange, multiline, placeholder, numeric, secure, big, kind, onSubmit, next, inputRef }: { onSubmit?: (text: string) => void; next?: boolean; inputRef?: Ref<ComponentRef<typeof TextInput>>; label: string; value: string; onChange: (v: string) => void; multiline?: boolean; placeholder?: string; numeric?: boolean; secure?: boolean; big?: boolean; kind?: keyof typeof FIELD_KINDS }) {
  const c = useColors();
  const isEmail = label.toLowerCase().includes("email");
  const isCode = numeric && big;
  return (
    <View style={{ gap: 6 }}>
      <FieldLabel>{label}</FieldLabel>
      <TextInput ref={inputRef} value={value} onChangeText={onChange} multiline={multiline} placeholder={placeholder} placeholderTextColor={c.faint} accessibilityLabel={label}
        {...(onSubmit ? { onSubmitEditing: (e: { nativeEvent: { text: string } }) => onSubmit(e.nativeEvent.text), returnKeyType: next ? "next" as const : "go" as const, submitBehavior: next ? "submit" as const : "blurAndSubmit" as const } : null)}
        keyboardType={numeric ? "number-pad" : isEmail ? "email-address" : "default"} secureTextEntry={secure} autoCapitalize={secure || isEmail ? "none" : "sentences"}
        autoCorrect={!(secure || isEmail || numeric)} spellCheck={!(secure || isEmail || numeric)}
        textContentType={isEmail ? "username" : secure ? "password" : isCode ? "oneTimeCode" : "none"} autoComplete={isEmail ? "email" : secure ? "current-password" : isCode ? "one-time-code" : "off"}
        {...(kind ? { ...FIELD_KINDS[kind], autoCorrect: false, spellCheck: false } : null)}
        style={{ borderWidth: 1, borderColor: c.edge, backgroundColor: c.surface, borderRadius: 9, padding: 14, fontFamily: fonts.body, fontSize: big ? 24 : 15, letterSpacing: big ? 4 : 0, textAlign: big ? "center" : "left", color: c.ink, minHeight: multiline ? 96 : undefined, textAlignVertical: multiline ? "top" : "center" }} />
    </View>
  );
}

// A dropdown: tap to pick from a sheet.
export function Select({ label, options, value, onChange }: { label: string; options: string[]; value: string; onChange: (v: string) => void }) {
  const c = useColors();
  const { openSheet, closeSheet } = useOverlay();
  const pick = () =>
    openSheet(() => (
      <>
        <H>{label}</H>
        <View>
          {options.map((o, i) => (
            <Row key={o} tt={o} last={i === options.length - 1} chevron={false} rr={o === value ? <Icon name="check" color={c.primary} /> : undefined} onPress={() => { onChange(o); closeSheet(); }} />
          ))}
        </View>
      </>
    ));
  return (
    <View style={{ gap: 6 }}>
      <FieldLabel>{label}</FieldLabel>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} onPress={pick}
        style={{ borderWidth: 1, borderColor: c.edge, backgroundColor: c.surface, borderRadius: 9, padding: 14, flexDirection: "row", alignItems: "center" }}>
        <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 15, color: c.ink }}>{value}</Text>
        <Icon name="chevron-down" size={18} color={c.muted} />
      </Pressable>
    </View>
  );
}

export function Seg<V extends string | number>({ options, value, onChange }: { options: [V, string][]; value: V; onChange: (v: V) => void }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", backgroundColor: c.seg, borderRadius: 9, padding: 4, gap: 4 }}>
      {options.map(([v, l]) => {
        const on = v === value;
        return (
          <Pressable key={String(v)} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => onChange(v)}
            style={{ flex: 1, borderRadius: 7, paddingVertical: 9, minHeight: 44, justifyContent: "center", alignItems: "center", backgroundColor: on ? c.surface : "transparent", ...(on ? { shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 } : null) }}>
            <Text style={{ fontFamily: fonts.bodySemi, fontSize: 13, color: on ? c.ink : c.muted }}>{l}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Toggle({ tt, ss, value, onChange, last }: { tt: string; ss?: string; value?: boolean; onChange?: (v: boolean) => void; last?: boolean }) {
  const c = useColors();
  const [own, setOwn] = useState(value ?? true);
  const on = value ?? own;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14, borderBottomWidth: last ? 0 : 1, borderColor: c.rule }}>
      <Grow><TT>{tt}</TT>{ss ? <SS>{ss}</SS> : null}</Grow>
      <Switch accessibilityLabel={tt} value={on} onValueChange={(v) => (onChange ? onChange(v) : setOwn(v))} trackColor={{ true: c.primary, false: c.line }} thumbColor="#FFFFFF" ios_backgroundColor={c.line} />
    </View>
  );
}

export function KV({ k, v, total, vColor, kInk, line }: { k: string; v: ReactNode; total?: boolean; vColor?: string; kInk?: boolean; line?: boolean }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 10, paddingVertical: line ? 10 : 6, ...(total ? { borderTopWidth: 1, borderColor: c.line, paddingTop: 10, marginTop: 4 } : null), ...(line ? { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.line } : null) }}>
      <Text style={{ fontFamily: fonts.body, fontSize: total ? 16 : 14, color: kInk ? c.ink : c.muted, flexShrink: 1 }}>{k}</Text>
      {typeof v === "string" ? <Text style={{ fontFamily: line ? fonts.bodyMedium : fonts.bodyBold, fontSize: total ? 16 : 14, color: vColor || (line ? c.muted : c.ink), textAlign: "right", flexShrink: 1, maxWidth: "62%", fontVariant: ["tabular-nums"] }}>{v}</Text> : v}
    </View>
  );
}

export function Bubble({ who, children }: { who: "me" | "them" | "sys"; children: ReactNode }) {
  const c = useColors();
  const box: ViewStyle =
    who === "me" ? { backgroundColor: c.primary, alignSelf: "flex-end", borderBottomRightRadius: 4 }
      : who === "them" ? { backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, alignSelf: "flex-start", borderBottomLeftRadius: 4 }
        : { backgroundColor: c.tint, alignSelf: "center", borderRadius: 10, maxWidth: "92%" };
  const color = who === "me" ? c.onPrimary : who === "sys" ? c.deep : c.ink;
  return (
    <View style={[{ maxWidth: "80%", paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12 }, box]}>
      <Text style={{ fontFamily: fonts.body, fontSize: who === "sys" ? 13 : 15.5, lineHeight: who === "sys" ? 18 : 22, color, textAlign: who === "sys" ? "center" : "left" }}>{children}</Text>
    </View>
  );
}

// What's left in a message box after `sent` went out: anything typed while
// it was sending stays.
export const afterSend = (now: string, sent: string) => (now.startsWith(sent) ? now.slice(sent.length).trimStart() : now);

// onSend answers whether it went through; if not, the words stay.
export function Composer({ placeholder, onSend }: { placeholder: string; onSend: (text: string) => Promise<boolean> }) {
  const c = useColors();
  const [v, setV] = useState("");
  const [busy, setBusy] = useState(false);
  const off = busy || !v.trim();
  const send = async () => {
    if (off) return;
    setBusy(true);
    try {
      if (await onSend(v.trim())) setV((now) => afterSend(now, v));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <TextInput value={v} onChangeText={setV} placeholder={placeholder} placeholderTextColor={c.faint} accessibilityLabel={placeholder} onSubmitEditing={send} returnKeyType="send"
        style={{ flex: 1, height: 44, borderRadius: 9, borderWidth: 1, borderColor: c.edge, backgroundColor: c.surface, paddingHorizontal: 16, fontFamily: fonts.body, fontSize: 15, color: c.ink }} />
      <Pressable accessibilityRole="button" accessibilityLabel="Send" accessibilityState={{ disabled: off }} disabled={off} onPress={send} style={{ width: 44, height: 44, borderRadius: 9, backgroundColor: c.primary, opacity: off ? 0.5 : 1, alignItems: "center", justifyContent: "center" }}>
        <Feather name="send" size={18} color={c.onPrimary} />
      </Pressable>
    </View>
  );
}

// A school's logo, as on the website (Nov 2026): `logo` is the address the
// website gave for it (Mentor.logos, from app/api/mentors), drawn in a small
// white rounded square. With no logo, or if it fails to load, a lettered
// crest instead.
const LOGO_COLORS = ["#BFB0FF", "#F5B9CD", "#BFE3D0", "#FFD9A8", "#B9D7FF", "#E2C7FF", "#FFC6B3", "#D7E8A8"];
const SKIP = /^(of|at|the|and|University|School|Medicine|College|Medical|Osteopathic|Starting|PLME|\d+)$/i;
export function SchoolLogo({ name, size = 22, logo }: { name: string; size?: number; logo?: string | null }) {
  const c = useColors();
  const [failed, setFailed] = useState(false);
  if (logo && !failed) {
    const uri = logo.startsWith("/") ? SITE + logo : logo;
    return (
      <Image accessibilityLabel={name} source={{ uri }} contentFit="contain" onError={() => setFailed(true)}
        style={{ width: size, height: size, borderRadius: 6, backgroundColor: "#FFFFFF", borderWidth: StyleSheet.hairlineWidth, borderColor: c.line }} />
    );
  }
  const words = name.replace(/\(.*?\)/g, "").split(/[\s,·-]+/).filter((x) => x && !SKIP.test(x));
  const letters = (words.length ? words : name.split(" ")).slice(0, 2).map((x) => x[0]).join("").toUpperCase();
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (
    <View accessibilityLabel={name} style={{ width: size, height: size, borderRadius: 6, backgroundColor: LOGO_COLORS[h % LOGO_COLORS.length], alignItems: "center", justifyContent: "center" }}>
      <Text style={{ fontFamily: fonts.bodyBold, fontSize: Math.round(size * 0.4), color: "#1B1834" }}>{letters}</Text>
    </View>
  );
}
export function SchoolList({ schools, size = 24, logos }: { schools: string[]; size?: number; logos?: Record<string, string> }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 8 }}>
      {schools.map((s) => (
        <View key={s} style={{ width: "50%", flexDirection: "row", alignItems: "center", gap: 8, paddingRight: 6 }}>
          <SchoolLogo name={s} size={size} logo={logos?.[s]} />
          <Text style={{ fontFamily: fonts.body, fontSize: 13, color: c.ink, flexShrink: 1 }}>{s}</Text>
        </View>
      ))}
    </View>
  );
}

// ---------- overlays (one copy, in the root layout) ----------
export function Overlays() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { sheet: SheetBody, closeSheet, toastMsg, cover } = useOverlay();
  const Body = SheetBody;
  return (
    <>
      <Modal visible={!!Body} transparent animationType="slide" onRequestClose={closeSheet}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
          <Pressable style={{ flex: 1, backgroundColor: c.scrim }} onPress={closeSheet} accessibilityLabel="Close" />
          <View style={{ maxHeight: "88%", backgroundColor: c.bg, borderTopLeftRadius: 14, borderTopRightRadius: 14 }}>
            <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 10, paddingBottom: 20 + insets.bottom, gap: 14 }} keyboardShouldPersistTaps="handled">
              <View style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: c.line, alignSelf: "center" }} />
              {Body ? <Body /> : null}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      {cover ? (
        <View accessibilityViewIsModal accessibilityLiveRegion="polite" style={{ position: "absolute", inset: 0, backgroundColor: c.scrim, alignItems: "center", justifyContent: "center" }}>
          <View style={{ backgroundColor: c.bg, borderRadius: 14, paddingHorizontal: 28, paddingVertical: 8 }}><Loading label={cover} /></View>
        </View>
      ) : null}
      {toastMsg ? (
        <View pointerEvents="none" style={{ position: "absolute", left: 20, right: 20, bottom: 96 + insets.bottom, backgroundColor: c.ink, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 12 }}>
          <Text style={{ fontFamily: fonts.bodySemi, fontSize: 14, color: c.bg }}>{toastMsg}</Text>
        </View>
      ) : null}
    </>
  );
}
