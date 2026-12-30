import { useRouter } from "expo-router";
import { AttnList, type Attn, Hero, MentorTile, NextCall, Nums, PACK_W, PackTile, SecTop, Swipe, TILE_W, useTick } from "../../../components/paint";
import { ParentCard } from "../../../components/rules";
import { CallCard, MoveSheet, useCallbackAll, useRefresh, type CalCall } from "../../../components/shared";
import { Av, Btn, Btns2, EmptyState, Half, Link, LoadError, Loading, Note, Screen, Sec, SS, StatusBadge } from "../../../components/ui";
import { dollars, useApi } from "../../../lib/api";
import { useAuth } from "../../../lib/auth";
import { useOverlay } from "../../../lib/overlay";
import { searchLive, useLoad } from "../../../lib/live";
import { callMinutes, finishPhase, hoursSummary, hoursToRespond, isActive, joinState, JOIN_OPENS_MINUTES_BEFORE, LOW_HOURS_MINUTES, pkgTitle, shortHours, respondIn, type Pkg } from "../../../lib/orders";
import { dayWord, firstName, fmtTime, initialsOf } from "../../../lib/format";

const greeting = () => { const h = new Date().getHours(); return h < 12 ? "Good Morning" : h < 18 ? "Good Afternoon" : "Good Evening"; };

type Nav = { unread: number; student: { name: string; photoUrl: string | null; activePackages: number; waiting: number; upcomingCalls: number; creditCents: number; profileFilled: boolean } | null };

// Home (the website's student dashboard): the next call with a countdown,
// what needs you, other calls, active packages, numbers and a few mentors.
export default function StudentHome() {
  const router = useRouter();
  const { user } = useAuth();
  const { openSheet } = useOverlay();
  useTick();
  const nav = useApi<Nav>("/api/me/nav");
  const pk = useApi<{ packages: Pkg[] }>("/api/packages");
  const cal = useApi<{ upcoming: CalCall[] }>("/api/me/calendar");
  const mentors = useLoad(() => searchLive({}), []);
  const { reload: r1 } = nav;
  const { reload: r2 } = pk;
  const { reload: r3 } = cal;
  useRefresh(useCallbackAll(r1, r2, r3));

  const me = nav.data?.student;
  const name = me?.name || user?.name || "";
  const all = pk.data?.packages || [];
  const active = all.filter(isActive);
  const calls = cal.data?.upcoming || [];
  // The hero shows the next call; the rest are listed below.
  const call = calls[0];
  const more = calls.slice(1, 3);
  const move = (x: CalCall) => openSheet(() => <MoveSheet call={x} onChanged={cal.reload} />);

  // Needs your attention, in the website's order.
  const next: Attn[] = [];
  const open = (p: Pkg) => () => router.push(`/student/package/${p.id}`);
  for (const p of active.filter((p) => finishPhase(p) === "AWAITING_STUDENT"))
    next.push({ key: "done" + p.id, tone: "warn", title: `${p.seller?.name} marked ${pkgTitle(p)} complete`, sub: `Review and approve. You have ${respondIn(hoursToRespond(p))} to respond, or it’s approved automatically.`, go: open(p) });
  for (const p of active.filter((p) => finishPhase(p) === "DISPUTED"))
    next.push({ key: "disp" + p.id, tone: "bad", title: `Your dispute on ${pkgTitle(p)} is open`, sub: "The MentorsMD team is reviewing it. You can add details on the package page.", go: open(p) });
  for (const p of active.filter((p) => (p.newMessages || 0) > 0 && !!p.conversationId))
    next.push({ key: "msg" + p.id, title: `${p.seller?.name} replied`, sub: `${p.newMessages} new message${p.newMessages === 1 ? "" : "s"} · ${pkgTitle(p)}`, go: () => router.push(`/student/chat/${p.conversationId}`) });
  for (const p of active.filter((p) => finishPhase(p) === "WORKING" && p.minutesPurchased > LOW_HOURS_MINUTES && hoursSummary(p).left <= LOW_HOURS_MINUTES))
    next.push({ key: "low" + p.id, tone: "pink", title: `${shortHours(hoursSummary(p).left)} left on ${pkgTitle(p)}`, sub: `Add hours with ${p.seller?.name} · booked calls count as used`, go: open(p) });
  if (me && !me.profileFilled)
    next.push({ key: "about", title: "Tell mentors a bit about you", sub: "When you apply, your stage and what you want help with. 1 minute, only your mentors see it.", go: () => router.push("/student/about-you") });

  const firstLoad = (nav.loading && !nav.data) || (pk.loading && !pk.data);
  const intro = call?.kind === "INTRO";
  const hero = (
    <Hero kind="lav" title={`${greeting()}${name ? `, ${firstName(name)}` : ""}`} corner={<Av init={initialsOf(name)} photo={me?.photoUrl} onPress={() => router.push("/student/settings")} />}>
      {call ? (
        <NextCall name={call.withName} start={call.startTime} when={`${intro ? "Free intro call" : call.title} · ${dayWord(call.startTime)} · ${fmtTime(call.startTime)} · ${callMinutes(call)} min`}>
          <Btns2>
            {joinState(call) === "open" ? (
              <Half><Btn kind="dark" label="Join Call" onPress={() => router.push(`/call/${call.id}`)} /></Half>
            ) : call.disputed ? null : (
              <Half><Btn kind="dark" label={intro ? "Change" : "Move"} onPress={() => move(call)} /></Half>
            )}
            <Half><Btn kind="line" label="Calendar" onPress={() => router.push("/student/calendar")} /></Half>
          </Btns2>
          {joinState(call) === "open" ? null : <SS>Join opens {JOIN_OPENS_MINUTES_BEFORE} min before</SS>}
        </NextCall>
      ) : undefined}
    </Hero>
  );
  return (
    <Screen hero={hero}>
      <ParentCard />
      {firstLoad ? <Loading /> : null}
      {nav.error && !nav.data ? <LoadError error={nav.error} onRetry={nav.reload} /> : null}
      {pk.error && !pk.data ? <LoadError error={pk.error} onRetry={pk.reload} title="Couldn’t Load Your Packages" /> : null}

      {pk.data ? (
        <Sec>
          <SecTop title="Needs Your Attention" />
          {next.length ? <AttnList items={next} /> : <Note>All caught up. Nothing is waiting for you.</Note>}
        </Sec>
      ) : null}

      {more.length || !call ? (
        <Sec>
          <SecTop title={more.length ? "Also Coming Up" : "Coming Up"}><Link label="Calendar" onPress={() => router.push("/student/calendar")} /></SecTop>
          {cal.loading && !cal.data ? <Loading /> : cal.error && !cal.data ? <LoadError error={cal.error} onRetry={cal.reload} title="Couldn’t Load Your Calls" /> : more.length ? (
            more.map((x) => <CallCard key={x.id} call={x} onMove={x.disputed ? undefined : () => move(x)} />)
          ) : (
            <Note>No calls booked. Book one from a package, or a free intro call from a mentor’s profile.</Note>
          )}
        </Sec>
      ) : null}

      {pk.data ? (
        <Sec>
          <SecTop title="Your Packages">{all.length ? <Link label="See All" onPress={() => router.push("/student/packages")} /> : null}</SecTop>
          {active.length ? (
            <Swipe width={PACK_W}>
              {active.map((p, i) => {
                const h = hoursSummary(p);
                return <PackTile key={p.id} i={i} title={pkgTitle(p)} sub={p.seller?.name || ""} used={h.purchased - h.left} total={h.purchased} left={shortHours(h.left)} leftOf={`left of ${shortHours(h.purchased)}`}
                  note={`${h.callsHeld} ${h.callsHeld === 1 ? "call" : "calls"} held${p.newMessages ? ` · ${p.newMessages} new message${p.newMessages === 1 ? "" : "s"}` : ""}`} badge={<StatusBadge order={p} audience="student" />} onPress={open(p)} />;
              })}
            </Swipe>
          ) : (
            <EmptyState title={all.length ? "No Active Packages" : "Find Your First Mentor"} action={{ label: "Find a Mentor", onPress: () => router.push("/student/find") }}>
              Message any mentor for free, or book a free 15-minute intro call.
            </EmptyState>
          )}
        </Sec>
      ) : null}

      {me ? (
        <Nums title="Every Hour Is Logged" rows={[
          { label: "Active Packages", value: String(pk.data ? active.length : me.activePackages), onPress: () => router.push("/student/packages") },
          { label: "Calls Coming Up", value: String(cal.data ? calls.length : me.upcomingCalls), onPress: () => router.push("/student/calendar") },
          { label: "MentorsMD Credit, Used First at Checkout", value: dollars(me.creditCents), onPress: () => router.push("/student/credit") },
        ]} />
      ) : null}

      {mentors.data?.mentors.length ? (
        <Sec>
          <SecTop title="Mentors for You"><Link label="Find a Mentor" onPress={() => router.push("/student/find")} /></SecTop>
          <Swipe width={TILE_W}>{mentors.data.mentors.slice(0, 6).map((m) => <MentorTile key={m.id} m={m} />)}</Swipe>
        </Sec>
      ) : null}
    </Screen>
  );
}
