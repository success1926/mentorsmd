import * as SplashScreen from "expo-splash-screen";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, AppState, Easing, Pressable, StyleSheet, useColorScheme, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Defs, FeGaussianBlur, Filter, Line, Path, Text as SvgText } from "react-native-svg";
import { useAuth } from "../lib/auth";
import { rest, showPage, spots, type ViewRef } from "../lib/opening";
import { fonts, useColors } from "../lib/theme";
import { Headline, useHeadlineSize } from "./headline";
import { capColors } from "./ui";

// Opening the app: the same moment as the website's home page
// (components/FirstVisitIntro.tsx there). The cap draws itself, "Your White
// Coat Starts Here" comes into focus under it word by word, the underline
// draws, it rests a moment, then both shrink into their places on the welcome
// screen. Signed-in people have no headline to land on, so it fades into
// their Home instead. About 5.5 seconds, every time the app is opened from
// closed; a tap skips it, and "reduce motion" leaves it out.
//
// The launch screen stays up until everything is ready (_layout.tsx keeps
// it), and the clock starts only once this is on screen and the app behind it
// has settled, so a slow start can't use up the animation.
let played = false;

const LIFT = 1180, WORDS = 1400, GAP = 200, WORD = 745, LINE = 2480, LAND = 3860, LANDED = 5020, TOTAL = 5600;
const INK = 2450; // the cap's own drawing, tassel swing included
// The tassel's swing, [time, degrees], dying away.
const SWING = Array.from({ length: 22 }, (_, i) => { const w = i / 21; return [1400 + w * (INK - 1400), Math.sin(w * Math.PI * 3) * 24 * (1 - w)] as const; });
const IO = Easing.bezier(0.65, 0, 0.35, 1);
const OUT = Easing.out(Easing.cubic);
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
type Box = { x: number; y: number; w: number; h: number };
const boxOf = (v: ViewRef | null) => new Promise<Box | null>((done) => {
  if (!v) return done(null);
  setTimeout(() => done(null), 300);
  v.measureInWindow((x, y, w, h) => done(w > 0 && h > 0 ? { x, y, w, h } : null));
});

// The welcome screen's logo and headline, measured from the cover's corner.
type Spot = { logo: Box; headline: Box };
async function findSpot(cover: ViewRef | null): Promise<Spot | null> {
  const [me, logo, headline] = await Promise.all([boxOf(cover), boxOf(spots.logo), boxOf(spots.headline)]);
  if (!me || !logo || !headline) return null;
  const inside = (b: Box) => ({ ...b, x: b.x - me.x, y: b.y - me.y });
  return { logo: inside(logo), headline: inside(headline) };
}

const APath = Animated.createAnimatedComponent(Path);
const ALine = Animated.createAnimatedComponent(Line);
const ACircle = Animated.createAnimatedComponent(Circle);

export function Opening() {
  const { ready } = useAuth();
  const { width: W, height: H } = useWindowDimensions();
  const [on, setOn] = useState(!played);
  const [clock] = useState(() => new Animated.Value(0)); // moves things (runs on the phone's side, always smooth)
  const [ink] = useState(() => new Animated.Value(0)); // draws the cap
  const [out] = useState(() => new Animated.Value(1));
  const [land, setLand] = useState<Spot | null>(null);
  const [lines, setLines] = useState<{ w: number; h: number }[]>([]);
  const root = useRef<ViewRef>(null);
  const started = useRef(false);
  const inset = useRef(0); // the status bar's room, once known
  inset.current = useSafeAreaInsets().top;
  const ended = useRef(false);
  const c = useColors();
  const dark = useColorScheme() === "dark";
  const cap = capColors(dark);
  const size = useHeadlineSize();

  // If the sign-in check never answers, it starts anyway.
  const [late, setLate] = useState(false);
  useEffect(() => { const t = setTimeout(() => { if (!started.current) setLate(true); }, 2000); return () => clearTimeout(t); }, []);

  const go = ready || late;
  useEffect(() => {
    if (!on || !go || started.current) return;
    started.current = true;
    played = true;
    const end = () => { if (ended.current) return; ended.current = true; showPage(); setTimeout(() => setOn(false), 60); };
    (async () => {
      const still = await AccessibilityInfo.isReduceMotionEnabled().catch(() => false);
      if (still) {
        end();
        await wait(80);
        await SplashScreen.hideAsync().catch(() => {});
        return;
      }
      // The first screen draws behind the cover before anything moves.
      await wait(250);
      // Where to land. The page can still move down once the phone reports
      // the room its status bar needs, so wait until two looks agree.
      let spot = await findSpot(root.current);
      for (let i = 0; i < 6; i++) {
        await wait(80);
        const again = await findSpot(root.current);
        const same = JSON.stringify(again) === JSON.stringify(spot);
        spot = again;
        if (same && (!spot || spot.logo.y >= inset.current)) break;
      }
      if (spot) setLand(spot);
      else showPage();
      await frame();
      await SplashScreen.hideAsync().catch(() => {});
      for (let i = 0; i < 100 && AppState.currentState !== "active"; i++) await wait(100);
      await frame();
      if (ended.current) return;
      if (spot) Animated.timing(rest, { toValue: 1, duration: 500, delay: LAND + 1200, easing: OUT, useNativeDriver: true }).start();
      Animated.timing(ink, { toValue: INK, duration: INK, easing: Easing.linear, useNativeDriver: false }).start();
      Animated.timing(clock, { toValue: TOTAL, duration: TOTAL, easing: Easing.linear, useNativeDriver: true }).start(end);
      // One more look while the headline rests, in case the page moved since.
      if (spot) {
        await wait(LAND - 600);
        const last = await findSpot(root.current);
        if (last && !ended.current && JSON.stringify(last) !== JSON.stringify(spot)) setLand(last);
      }
    })();
  }, [on, go, clock, ink]);

  if (!on) return null;

  const skip = () => {
    if (ended.current) return;
    ended.current = true;
    showPage();
    Animated.timing(out, { toValue: 0, duration: 220, useNativeDriver: true }).start(() => setOn(false));
  };
  const runOn = (v: Animated.Value) => (from: number, to: number, a: number, b: number, easing: (t: number) => number = OUT) =>
    v.interpolate({ inputRange: [from, to], outputRange: [a, b], easing, extrapolate: "clamp" });
  const at = runOn(clock);
  const pen = runOn(ink);

  // The tassel swings from the cap's corner: a point `d` down the cord.
  const hang = (d: number, axis: "x" | "y") => ink.interpolate({
    inputRange: SWING.map(([ms]) => ms),
    outputRange: SWING.map(([, deg]) => (axis === "x" ? 53 - d * Math.sin((deg * Math.PI) / 180) : 25.5 + d * Math.cos((deg * Math.PI) / 180))),
    extrapolate: "clamp",
  });

  // The middle of the screen: cap over headline, centered together.
  const z = Math.min(200, W * 0.44, H * 0.34);
  const wide = lines[0]?.w || 1;
  const tall = (lines[0]?.h || 0) + (lines[1]?.h || 0) + size * 0.16;
  const k = Math.min(1.35, (W - 32) / wide);
  const top = Math.max(20, (H - (z * 0.72 + 28 + tall * k)) * 0.46);
  const capY = top - z * 0.1; // the drawing fills the middle of its square
  const titleY = top + z * 0.72 + 28;
  const titleX = (W - wide * k) / 2;
  const x0 = (W - z) / 2;
  const y0 = (H - z) / 2;
  const t = land?.headline;
  const g = land?.logo;
  // Nowhere to land (already signed in): everything fades where it is.
  const fade = land ? 1 : at(LAND, LAND + 700, 1, 0);

  return (
    <Animated.View ref={root} collapsable={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, { zIndex: 100, elevation: 100, opacity: out }]}>
      {/* The same plain color as the launch screen. */}
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: dark ? "#110E22" : "#FFFFFF", opacity: at(LAND, LAND + 930, 1, 0, Easing.inOut(Easing.ease)) }]} />
      <Animated.View style={{
        position: "absolute", left: 0, top: 0, opacity: lines.length < 2 ? 0 : fade, transformOrigin: "0% 0%",
        transform: [{ translateX: at(LAND, LANDED, titleX, t ? t.x : titleX, IO) }, { translateY: at(LAND, LANDED, titleY, t ? t.y : titleY, IO) }, { scale: at(LAND, LANDED, k, t ? 1 : k, IO) }],
      }}>
        <Headline size={size} underline={at(LINE, LINE + 650, 0, 1, IO)}
          onLine={(i, e) => { const { width: w, height: h } = e.nativeEvent.layout; setLines((p) => (p[i]?.w === w ? p : Object.assign([...p], { [i]: { w, h } }))); }}
          line={(i) => { const d = (wide - (lines[i]?.w || wide)) / 2; return { transform: [{ translateX: at(LAND, LANDED, d, t ? 0 : d, IO) }] }; }}
          word={(i) => ({ opacity: at(WORDS + i * GAP + 200, WORDS + i * GAP + WORD, 0, 1), transform: [{ translateY: at(WORDS + i * GAP, WORDS + i * GAP + WORD, 12, 0) }] })}
          under={(i, w) => (
            // An out-of-focus copy that gives way to the sharp word.
            <Animated.View style={{ position: "absolute", left: -24, top: -24, right: -24, bottom: -24, opacity: clock.interpolate({ inputRange: [WORDS + i * GAP, WORDS + i * GAP + 260, WORDS + i * GAP + WORD], outputRange: [0, 0.85, 0], extrapolate: "clamp" }), transform: [{ translateY: at(WORDS + i * GAP, WORDS + i * GAP + WORD, 12, 0) }] }}>
              <Svg width="100%" height="100%">
                <Defs><Filter id={`soft${i}`} x="-20%" y="-20%" width="140%" height="140%"><FeGaussianBlur stdDeviation={6} /></Filter></Defs>
                <SvgText x={24} y={24 + size * 0.8} fontFamily={fonts.displaySemi} fontSize={size} letterSpacing={size * -0.035} fill={c.ink} filter={`url(#soft${i})`}>{w}</SvgText>
              </Svg>
            </Animated.View>
          )} />
      </Animated.View>
      <Animated.View style={{
        position: "absolute", left: x0, top: y0, width: z, height: z, opacity: fade,
        transform: [
          { translateX: at(LAND, LANDED, 0, g ? g.x + g.w / 2 - W / 2 : 0, IO) },
          { translateY: Animated.add(at(LIFT, LIFT + 840, 0, capY - y0, IO), at(LAND, LANDED, 0, g ? g.y + g.h / 2 - z / 2 - capY : 0, IO)) },
          { scale: at(LAND, LANDED, 1, g ? g.w / z : 1, IO) },
        ],
      }}>
        <Svg width={z} height={z} viewBox="0 0 64 64" fill="none" strokeLinejoin="round" strokeLinecap="round">
          <APath d="M17 28v10c0 8 30 8 30 0V28l-15 7z" fill={cap.base} opacity={pen(900, 1330, 0, 1)} />
          <APath d="M32 7l28 14-28 14L4 21z" fill={cap.top} opacity={pen(740, 1180, 0, 1)} />
          <APath d="M17 28v10c0 8 30 8 30 0V28" stroke={cap.base} strokeWidth={1.1} strokeDasharray={[56, 120]} strokeDashoffset={pen(340, 990, 56, 0, IO)} opacity={ink.interpolate({ inputRange: [340, 360, 1400, 1630], outputRange: [0, 1, 1, 0], extrapolate: "clamp" })} />
          <APath d="M4 21L32 7l28 14-28 14z" stroke={cap.top} strokeWidth={1.1} strokeDasharray={[126, 260]} strokeDashoffset={pen(0, 800, 126, 0, IO)} opacity={ink.interpolate({ inputRange: [0, 30, 1400, 1630], outputRange: [0, 1, 1, 0], extrapolate: "clamp" })} />
          <ACircle cx={32} cy={21} r={2.6} fill="#F07FA6" opacity={pen(950, 1000, 0, 1)} />
          <APath d="M32 21l21 4.5" stroke="#F07FA6" strokeWidth={2.8} strokeDasharray={[21.6, 60]} strokeDashoffset={pen(990, 1220, 21.6, 0)} opacity={pen(985, 995, 0, 1)} />
          <ALine x1={53} y1={25.5} x2={hang(14.5, "x")} y2={Animated.subtract(hang(14.5, "y"), pen(1200, 1430, 14.5, 0))} stroke="#F07FA6" strokeWidth={2.8} opacity={pen(1195, 1205, 0, 1)} />
          <ACircle cx={hang(20.5, "x")} cy={hang(20.5, "y")} r={pen(1400, 1680, 0, 5.5, Easing.out(Easing.back(2)))} fill="#F07FA6" />
          <ACircle cx={hang(20.5, "x")} cy={hang(20.5, "y")} r={pen(1400, 1680, 0, 2.2, Easing.out(Easing.back(2)))} fill={cap.hole} />
        </Svg>
      </Animated.View>
      <Pressable style={StyleSheet.absoluteFill} onPress={skip} />
    </Animated.View>
  );
}
