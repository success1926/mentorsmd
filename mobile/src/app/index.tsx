import { Image } from "expo-image";
import { Redirect, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Easing, Pressable, ScrollView, Text, useWindowDimensions, View, type ScrollViewInstance } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Headline, useHeadlineSize } from "../components/headline";
import { Painted, useReducedMotion, usePaint, type PaintKind } from "../components/paint";
import { Btn, Btns2, Half, H, Icon, Link, Loading, Logo, Note, Screen, SchoolLogo, SS, TT } from "../components/ui";
import { areaFor, useAuth } from "../lib/auth";
import { searchLive, type Mentor, useLoad } from "../lib/live";
import { landed, rest, spots } from "../lib/opening";
import { fonts, useColors } from "../lib/theme";

// The first screen before signing in: what MentorsMD is, real mentors, and
// the ways in. Signed-in people go straight to their own area.
export default function Welcome() {
  const { user, ready } = useAuth();
  if (!ready) return <Screen><Loading /></Screen>;
  const area = user ? areaFor(user.role) : null;
  if (user && area) return <Redirect href={area} />;
  return <WelcomeBody />;
}

// Where students were accepted: the owner's list and order (Dec 2026).
const SCHOOLS: [string, number][] = [
  ["Harvard University", require("../../assets/schools/harvard.png")],
  ["Stanford University", require("../../assets/schools/stanford.png")],
  ["Johns Hopkins University", require("../../assets/schools/hopkins.png")],
  ["University of Pennsylvania (Perelman)", require("../../assets/schools/penn.png")],
  ["Columbia University", require("../../assets/schools/columbia.png")],
  ["Yale University", require("../../assets/schools/yale.png")],
  ["Duke University", require("../../assets/schools/duke.png")],
  ["UC San Francisco", require("../../assets/schools/ucsf.png")],
  ["New York University", require("../../assets/schools/nyu.png")],
  ["Washington University in St. Louis", require("../../assets/schools/wustl.png")],
  ["Cornell University", require("../../assets/schools/cornell.png")],
  ["Northwestern University", require("../../assets/schools/northwestern.png")],
];

const PATHS: { kind: PaintKind; title: string; body: string; img: number }[] = [
  { kind: "plum", title: "Plan Your Path to Medicine", body: "School lists, MCAT strategy, gap years and reapplying, from people who made the same calls.", img: require("../../assets/home/plan.jpg") },
  { kind: "rose", title: "Write a Standout Application", body: "Personal statement, activities and secondaries, shaped by someone who just wrote theirs.", img: require("../../assets/home/write.jpg") },
  { kind: "blue", title: "Prepare for MMI and Traditional Interviews", body: "Mock interviews with written feedback after every session.", img: require("../../assets/home/interview.jpg") },
];

const SAFETY = ["Secure payments through MentorsMD", "48 hours to approve, revise or dispute", "Private video calls", "Parental consent under 18"];

function WelcomeBody() {
  const c = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const headline = useHeadlineSize();
  const schoolsY = useRef(0);
  const [seen, setSeen] = useState(false);
  const [photosSeen, setPhotosSeen] = useState(true);
  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1 }} scrollEventThrottle={64} onScroll={(e) => { setPhotosSeen(e.nativeEvent.contentOffset.y < height * 0.8); if (!seen && e.nativeEvent.contentOffset.y + height > schoolsY.current + 120) setSeen(true); }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingTop: 8, paddingBottom: 14 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }} accessible accessibilityLabel="MentorsMD">
            <Animated.View ref={(v) => { spots.logo = v; }} collapsable={false} style={{ opacity: landed }}><Logo size={32} /></Animated.View>
            <Animated.Text style={{ fontFamily: fonts.bodyBold, fontSize: 19, letterSpacing: -0.3, color: c.ink, opacity: rest }}>Mentors<Text style={{ color: c.primary }}>MD</Text></Animated.Text>
          </View>
          <Link label="Log In" onPress={() => router.push("/sign-in")} style={{ paddingVertical: 8 }} />
        </View>

        <View style={{ paddingHorizontal: 20, paddingTop: 14, gap: 16 }}>
          {/* The opening animation lands on the logo and this headline (components/opening.tsx). */}
          <Animated.View ref={(v) => { spots.headline = v; }} collapsable={false} accessible accessibilityRole="header" accessibilityLabel="Your White Coat Starts Here" style={{ opacity: landed, alignSelf: "flex-start" }}><Headline size={headline} /></Animated.View>
          <Animated.View style={{ gap: 16, opacity: rest }}>
            <Note ink style={{ fontSize: 17, lineHeight: 25 }}>One-on-one help from med students, residents, gap-year students and more, every one vetted by our senior team.</Note>
            <Btns2>
              <Half><Btn kind="dark" label="Get Started" onPress={() => router.push("/sign-up")} /></Half>
              <Half><Btn kind="line" label="Browse Mentors" onPress={() => router.push("/browse")} /></Half>
            </Btns2>
            <WelcomePhotos seen={photosSeen} />
          </Animated.View>
        </View>

        <View onLayout={(e) => {
          schoolsY.current = e.nativeEvent.layout.y;
          // Already on screen (a tall phone or tablet): no scrolling needed.
          if (schoolsY.current + 120 < height) setSeen(true);
        }}>
        <Block title="Where Our Students Have Been Accepted">
          <FadeIn show={seen}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 18 }}>
              {SCHOOLS.map(([name, logo]) => (
                <View key={name} style={{ width: "50%", flexDirection: "row", alignItems: "center", gap: 10, paddingRight: 8 }}>
                  <View style={{ width: 34, height: 34, borderRadius: 6, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" }}>
                    <Image source={logo} contentFit="contain" style={{ width: 30, height: 30 }} />
                  </View>
                  <Text style={{ flex: 1, fontFamily: fonts.displayRegular, fontSize: 15, lineHeight: 18, color: c.ink }}>{name}</Text>
                </View>
              ))}
            </View>
          </FadeIn>
        </Block>
        </View>

        <Block title="Getting Into Medical School Is Hard. You Don’t Have to Do It Alone" text="MentorsMD pairs you with people who were admitted recently and know what works now.">
          {PATHS.map((p) => <Path key={p.title} {...p} />)}
        </Block>

        <MentorShow />

        <View style={{ backgroundColor: c.night, marginTop: 54, paddingHorizontal: 20, paddingTop: 44, paddingBottom: 40 + insets.bottom, flexGrow: 1 }}>
          <H style={{ color: "#FFFFFF", fontSize: 36, lineHeight: 39, marginBottom: 20 }}>Your Payment and Safety, Protected</H>
          {SAFETY.map((s) => (
            <View key={s} style={{ flexDirection: "row", gap: 14, borderTopWidth: 1, borderColor: c.nightLine, paddingVertical: 17 }}>
              <Text style={{ fontFamily: fonts.bodySemi, fontSize: 17, color: c.tint3 }}>✓</Text>
              <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 17, lineHeight: 23, color: "#FFFFFF" }}>{s}</Text>
            </View>
          ))}
          <H style={{ color: "#FFFFFF", fontSize: 36, lineHeight: 39, marginTop: 40, marginBottom: 20 }}>Ready When You Are</H>
          <View style={{ gap: 10 }}>
            <DarkBtn label="Create a Free Account" fill onPress={() => router.push("/sign-up")} />
            <DarkBtn label="Log In" onPress={() => router.push("/sign-in")} />
          </View>
          <Text style={{ fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: c.tint3, textAlign: "center", marginTop: 20 }}>Mentors apply on mentorsmd.com, then sign in here.</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

// The same photos as the website's home page, fading from one to the next.
// Each new photo fades in on top of the last one, so nothing shows through.
const PHOTOS: { src: number; alt: string; from?: "top" }[] = [
  { src: require("../../assets/home/whitecoat.jpg"), alt: "Medical students in white coats celebrating" },
  { src: require("../../assets/home/ceremony-1.jpg"), alt: "A student smiling while being helped into a white coat on stage", from: "top" },
  { src: require("../../assets/home/ceremony-2.jpg"), alt: "Students in white coats reading an oath together in a concert hall" },
  { src: require("../../assets/home/ceremony-3.jpg"), alt: "A student being helped into a white coat in front of their class" },
  { src: require("../../assets/home/ceremony-4.jpg"), alt: "Students in white coats raising their right hands for an oath" },
];
function WelcomePhotos({ seen }: { seen: boolean }) {
  const still = useReducedMotion();
  const [at, setAt] = useState(0);
  const [last, setLast] = useState(-1);
  const [paused, setPaused] = useState(false);
  const [fades] = useState(() => PHOTOS.map((_, i) => new Animated.Value(i ? 0 : 1)));
  // Waits while paused, scrolled past, on another screen, or with "reduce motion" on.
  useFocusEffect(useCallback(() => {
    if (still || paused || !seen) return;
    const t = setTimeout(() => {
      const next = (at + 1) % PHOTOS.length;
      setLast(at);
      setAt(next);
      Animated.timing(fades[next]!, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.quad), useNativeDriver: true }).start(() => fades[at]!.setValue(0));
    }, 5000);
    return () => clearTimeout(t);
  }, [at, fades, paused, seen, still]));
  return (
    <Painted kind="lav" style={{ padding: 22, marginTop: 8 }}>
      <View accessible accessibilityRole="image" accessibilityLabel={PHOTOS[at]!.alt} style={{ width: "100%", aspectRatio: 1.5, borderRadius: 8, overflow: "hidden" }}>
        {PHOTOS.map((p, i) => (
          <Animated.View key={p.alt} style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, opacity: fades[i], zIndex: i === at ? 2 : i === last ? 1 : 0 }}>
            <Image source={p.src} contentFit="cover" contentPosition={p.from || "center"} style={{ width: "100%", height: "100%" }} />
          </Animated.View>
        ))}
      </View>
      {still ? null : (
        <Pressable accessibilityRole="button" accessibilityLabel={paused ? "Play photos" : "Pause photos"} onPress={() => setPaused(!paused)}
          style={({ pressed }) => ({ position: "absolute", right: 28, bottom: 28, width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(27,24,52,0.7)", alignItems: "center", justifyContent: "center", opacity: pressed ? 0.8 : 1 })}>
          <Icon name={paused ? "play" : "pause"} size={18} color="#FFFFFF" />
        </Pressable>
      )}
    </Painted>
  );
}

// Buttons on the dark block (the same in light and dark mode).
function DarkBtn({ label, fill, onPress }: { label: string; fill?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => ({ minHeight: 50, borderRadius: 9, alignItems: "center", justifyContent: "center", backgroundColor: fill ? "#5536D6" : "transparent", borderWidth: 1, borderColor: fill ? "#5536D6" : "#6D64A0", opacity: pressed ? 0.8 : 1 })}>
      <Text style={{ fontFamily: fonts.bodySemi, fontSize: 16, color: "#FFFFFF" }}>{label}</Text>
    </Pressable>
  );
}

function Block({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return (
    <View style={{ paddingHorizontal: 20, paddingTop: 54, gap: 20 }}>
      <H style={{ fontSize: 34, lineHeight: 37, letterSpacing: -0.7 }}>{title}</H>
      {text ? <Note style={{ fontSize: 16, lineHeight: 24, marginTop: -8 }}>{text}</Note> : null}
      {children}
    </View>
  );
}

// Fades in once, when it scrolls into view, and stays.
function FadeIn({ show, children }: { show: boolean; children: ReactNode }) {
  const still = useReducedMotion();
  const [o] = useState(() => new Animated.Value(0.1));
  useEffect(() => {
    if (still) o.setValue(1);
    else if (show) Animated.timing(o, { toValue: 1, duration: 900, delay: 100, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [o, still, show]);
  return <Animated.View style={{ opacity: o }}>{children}</Animated.View>;
}

function Path({ kind, title, body, img }: (typeof PATHS)[number]) {
  const p = usePaint(kind);
  return (
    <Painted kind={kind} style={{ paddingTop: 24, paddingLeft: 22 }}>
      <H style={{ color: p.ink, fontSize: 30, lineHeight: 33, marginRight: 18, marginBottom: 10 }}>{title}</H>
      <Note style={{ color: p.ink, fontSize: 16, lineHeight: 23, marginRight: 22, marginBottom: 20 }}>{body}</Note>
      <Image source={img} contentFit="cover" style={{ width: "100%", height: 200, borderTopLeftRadius: 10 }} />
    </Painted>
  );
}

// Every listed mentor, sliding by on its own and round again (hidden if the
// list can't be loaded). Touching it stops it, so it can be swiped; with
// "reduce motion" on it never moves by itself.
const SLIDE = 284 + 12;
function MentorShow() {
  const { data } = useLoad(() => searchLive({}), []);
  const still = useReducedMotion();
  const all = (data?.mentors || []).filter((m) => m.photo || m.summary);
  const ref = useRef<ScrollViewInstance>(null);
  const x = useRef(0);
  const held = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hold = () => { clearTimeout(timer.current); held.current = true; };
  const letGo = () => { clearTimeout(timer.current); timer.current = setTimeout(() => { held.current = false; }, 2500); };
  const n = all.length;
  const loop = n > 1 && !still;
  useFocusEffect(useCallback(() => {
    if (!loop) return;
    const t = setInterval(() => {
      if (held.current) return;
      x.current += 0.9;
      if (x.current >= n * SLIDE) x.current -= n * SLIDE;
      ref.current?.scrollTo({ x: x.current, animated: false });
    }, 33);
    return () => { clearInterval(t); clearTimeout(timer.current); held.current = false; };
  }, [loop, n]));
  if (!n) return null;
  const list = loop ? [...all, ...all] : all;
  return (
    <View style={{ paddingTop: 54, gap: 20 }}>
      <H style={{ fontSize: 34, lineHeight: 37, letterSpacing: -0.7, paddingHorizontal: 20 }}>Meet a Few of Our Mentors</H>
      <ScrollView ref={ref} horizontal showsHorizontalScrollIndicator={false} scrollEventThrottle={64}
        onScroll={(e) => { if (held.current) x.current = e.nativeEvent.contentOffset.x % (n * SLIDE || 1); }}
        onTouchStart={hold} onScrollBeginDrag={hold}
        onTouchEnd={letGo} onTouchCancel={letGo} onScrollEndDrag={letGo}
        contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}>
        {list.map((m, i) => <Slide key={`${m.id}-${i}`} m={m} copy={i >= n} />)}
      </ScrollView>
    </View>
  );
}

function Slide({ m, copy }: { m: Mentor; copy: boolean }) {
  const c = useColors();
  const router = useRouter();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${m.name}${m.school ? `, ${m.school}` : ""}. View profile`} accessibilityElementsHidden={copy} importantForAccessibility={copy ? "no-hide-descendants" : "auto"}
      onPress={() => router.push(`/profile/${m.id}`)} style={({ pressed }) => ({ width: 284, backgroundColor: c.surface, borderRadius: 12, overflow: "hidden", opacity: pressed ? 0.9 : 1 })}>
      {m.photo ? (
        <Image source={{ uri: m.photo }} contentFit="cover" contentPosition="top" style={{ width: 284, height: 270, backgroundColor: c.avatar }} />
      ) : (
        <View style={{ width: 284, height: 270, backgroundColor: c.avatar, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontFamily: fonts.display, fontSize: 64, color: c.deep }}>{m.init}</Text>
        </View>
      )}
      <View style={{ padding: 18, gap: 8 }}>
        {m.summary ? <Text numberOfLines={5} style={{ fontFamily: fonts.display, fontSize: 20, lineHeight: 25, color: c.ink, marginBottom: 6 }}>{m.summary}</Text> : null}
        <TT>{m.name}</TT>
        {m.school ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 9 }}>
            <SchoolLogo name={m.school} size={28} logo={m.logos?.[m.school]} />
            <SS style={{ flex: 1 }}>{m.school}</SS>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}
