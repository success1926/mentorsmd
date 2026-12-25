import { useRouter } from "expo-router";
import { useCallback } from "react";
import { AttnList, type Attn, Hero, NextCall, Nums, PACK_W, PackTile, SecTop, Swipe, useTick } from "../../../components/paint";
import { Bar, Btn, Btns2, Card, Chip, Grow, Half, Link, LoadError, Loading, Note, Screen, Sec, SecH, SS, StatusBadge, TT } from "../../../components/ui";
import { openSite, payoutDayLabel, useReloadOnFocus } from "../../../components/mentorSheets";
import { dollars, useApi } from "../../../lib/api";
import { useAuth } from "../../../lib/auth";
import { PLATFORM_FEE_PERCENT } from "../../../lib/fee";
import { dayWord, firstName, fmtTime, minutesBetween } from "../../../lib/format";
import { finishPhase, hoursSummary, isLowOnHours, joinState, shortHours } from "../../../lib/orders";

type Nav = {
  mentor: {
    id: string; name: string; activePackages: number; listed: boolean; paused: boolean; removed: boolean; safetyHold: boolean; payoutsStarted: boolean;
    progress: { done: number; total: number; complete: boolean; missing: string[] };
  } | null;
};
type Pay = { unpaidCents: number; heldCents: number; nextPayoutDay: string; payoutsConnected: boolean };
type CalCall = { id: string; startTime: string; endTime: string; orderId: string | null; title: string; withName: string; kind: string };

const DAY = 24 * 3600_000;

// Mentor home, like the website's dashboard: the next call with a countdown,
// finish your profile, needs your attention, students, earnings and this
// week's calls.
export default function MentorHome() {
  const router = useRouter();
  const { user } = useAuth();
  const nav = useApi<Nav>("/api/me/nav");
  const pay = useApi<Pay>("/api/me/payouts");
  const pk = useApi<{ packages: any[] }>("/api/packages");
  const cal = useApi<{ upcoming: CalCall[] }>("/api/me/calendar");
  const convos = useApi<{ conversations: any[] }>("/api/conversations");
  const reloadAll = useCallback(() => {
    nav.reload(); pay.reload(); pk.reload(); cal.reload(); convos.reload();
  }, [nav.reload, pay.reload, pk.reload, cal.reload, convos.reload]); // eslint-disable-line react-hooks/exhaustive-deps
  useReloadOnFocus(reloadAll);

  const m = nav.data?.mentor;
  const first = firstName(m?.name || user?.name);
  const loading = (nav.loading && !nav.data) || (pk.loading && !pk.data);
  const error = (!nav.data && nav.error) || (!pk.data && pk.error) || (!cal.data && cal.error) || (!pay.data && pay.error) || null;
  // Not loaded (the card above says so): leave the numbers out, not "…" for good.
  const noPay = !!pay.error && !pay.data;

  useTick();
  const now = Date.now();
  const active = (pk.data?.packages || []).filter((p) => ["WORKING", "AWAITING_STUDENT", "DISPUTED"].includes(finishPhase(p)));
  const week = (cal.data?.upcoming || []).filter((x) => new Date(x.startTime).getTime() < now + 7 * DAY);

  // Needs your attention (same rules as the website).
  const attn: Attn[] = [];
  if (m && !m.payoutsStarted) attn.push({ key: "payouts", title: "Connect Payouts", sub: "Students can't buy from you until your bank account is connected.", go: () => router.push("/mentor/payouts") });
  for (const cv of convos.data?.conversations || []) {
    const last = cv.messages?.[0];
    if (!last || last.senderId === user?.id || !(cv.sellerUnread > 0 || now - new Date(last.createdAt).getTime() < 7 * DAY)) continue;
    const hours = Math.max(1, Math.round((now - new Date(last.createdAt).getTime()) / 3600_000));
    attn.push({ key: `m${cv.id}`, title: `Reply to ${firstName(cv.buyer?.name) || "your student"}`, sub: `Waiting ${hours < 48 ? `${hours} h` : `${Math.round(hours / 24)} days`}`, go: () => router.push(`/mentor/chat/${cv.id}`) });
  }
  for (const p of active) {
    const who = firstName(p.buyer?.name) || "Student";
    const open = () => router.push(`/mentor/package/${p.id}`);
    if (p.disputed) attn.push({ key: `pd${p.id}`, tone: "bad", title: `${who} opened a dispute`, sub: p.title, go: open });
    else if (finishPhase(p) === "WORKING" && p.lastRequestNote && (p.lastCallUsedAt || p.lastRevisionUsedAt)) attn.push({ key: `pl${p.id}`, tone: "warn", title: `${who} asked for ${p.lastCallUsedAt ? "one last call" : "one last revision"}`, sub: p.title, go: open });
    else if (isLowOnHours(p)) attn.push({ key: `pw${p.id}`, tone: "pink", title: `${who} has ${shortHours(hoursSummary(p).left)} left`, sub: `Suggest a top-up or a final call · ${p.title}`, go: open });
  }

  // The hero shows the next call of the week, if there is one.
  const call = week[0];
  const callHero = call ? (
    <NextCall name={call.withName || "Student"} start={call.startTime} when={`${call.title} · ${dayWord(call.startTime)} · ${fmtTime(call.startTime)} · ${minutesBetween(call.startTime, call.endTime)} min`}>
      <Btns2>
        {joinState(call) === "open" ? <Half><Btn kind="dark" label="Join Call" onPress={() => router.push(`/call/${call.id}`)} /></Half> : null}
        <Half><Btn kind="line" label="Calendar" onPress={() => router.push("/mentor/calendar")} /></Half>
      </Btns2>
    </NextCall>
  ) : undefined;
  return (
    <Screen hero={<Hero kind="plum" title={`Welcome Back${first ? `, ${first}` : ""}`} sub={new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}>{callHero}</Hero>}>
      {loading ? <Loading /> : error && !nav.data ? <LoadError error={error} onRetry={reloadAll} /> : (
        <>
          {error ? <LoadError error={error} onRetry={reloadAll} /> : null}
          {m?.safetyHold ? (
            <Card tone="warn"><TT>Your profile is paused while our team reviews your account</TT><Note>Contact us if you have questions.</Note></Card>
          ) : m?.removed ? (
            <Card tone="warn"><TT>Your Profile Is Removed</TT><Note>Your profile and packages are off the site. You can still finish active orders and get paid for them.</Note><Link label="Settings" onPress={() => router.push("/mentor/settings")} /></Card>
          ) : m?.paused ? (
            <Card tone="warn"><TT>Your profile is paused</TT><Note>Students won’t see you on Browse and can’t book you. Orders you already have keep going.</Note><Link label="Turn It Back On" onPress={() => router.push("/mentor/settings")} /></Card>
          ) : null}

          {m && !m.progress.complete ? (
            <Card tone="tint" onPress={() => router.push("/mentor/profile")}>
              <SecH><TT>Finish Your Profile</TT><TT>{m.progress.done} of {m.progress.total}</TT></SecH>
              <Bar pct={(m.progress.done / Math.max(1, m.progress.total)) * 100} />
              <SS>Still to do: {m.progress.missing.join(" · ")}</SS>
              <Note>{m.listed && m.progress.missing.some((s) => s !== "Hourly & Packages") ? "Your profile is on Browse, so students can find you now. Finish these steps to help them choose you." : m.listed ? "Every mentor now offers single hours plus at least 2 packages (an hour pack and a bigger package). You’re still on Browse while you add yours." : "Your profile is hidden from Browse until it’s complete. Students can’t find you or buy from you yet."}</Note>
            </Card>
          ) : null}

          <Sec>
            <SecTop title="Needs Your Attention">{attn.length ? <SS>{attn.length} {attn.length === 1 ? "thing" : "things"}</SS> : null}</SecTop>
            {attn.length ? <AttnList items={attn} /> : <Note>You’re all caught up.</Note>}
          </Sec>

          <Sec>
            <SecTop title="Your Students"><Link label={active.length ? `All ${active.length}` : "All Packages"} onPress={() => router.push("/mentor/students")} /></SecTop>
            {active.length ? (
              <Swipe width={PACK_W}>
                {active.slice(0, 6).map((p, i) => {
                  const h = hoursSummary(p);
                  return <PackTile key={p.id} i={i} title={p.buyer?.name || "Student"} sub={p.title} used={h.used + h.reserved} total={h.purchased} left={shortHours(h.left)} leftOf={`left of ${shortHours(h.purchased)}`}
                    note={p.newMessages > 0 ? `${p.newMessages} new message${p.newMessages === 1 ? "" : "s"}` : undefined}
                    badge={finishPhase(p) === "WORKING" && isLowOnHours(p) ? <Chip label="Running Low" tone="warn" /> : <StatusBadge order={p} audience="mentor" />} onPress={() => router.push(`/mentor/package/${p.id}`)} />;
                })}
              </Swipe>
            ) : <Note>No active packages right now.</Note>}
          </Sec>

          <Nums title="Your Month" rows={[
            ...(noPay ? [] : [{ label: "Earned, Not Yet Paid", value: pay.data ? dollars(pay.data.unpaidCents) : "…", onPress: () => router.push("/mentor/payouts") }]),
            ...(pay.data && pay.data.heldCents > 0 ? [{ label: "Held by a Dispute", value: dollars(pay.data.heldCents), onPress: () => router.push("/mentor/payouts") }] : []),
            ...(noPay ? [] : [{ label: "Next Payout", value: pay.data ? payoutDayLabel(pay.data.nextPayoutDay) : "…", onPress: () => router.push("/mentor/payouts") }]),
            { label: "Active Packages", value: String(active.length), onPress: () => router.push("/mentor/students") },
          ]} />

          <Sec>
            <SecTop title="This Week’s Calls"><Link label="Calendar" onPress={() => router.push("/mentor/calendar")} /></SecTop>
            {cal.loading && !cal.data ? <Loading /> : week.length ? week.map((x) => {
              const open = joinState(x) === "open";
              return (
                <Card key={x.id} row>
                  <Grow>
                    <TT>{x.withName || "Student"} · {minutesBetween(x.startTime, x.endTime)} min</TT>
                    <SS>{dayWord(x.startTime)} · {fmtTime(x.startTime)} · {x.title}</SS>
                  </Grow>
                  {open ? <Btn kind="dark" sm label="Join" onPress={() => router.push(`/call/${x.id}`)} /> : null}
                </Card>
              );
            }) : <Note>No calls in the next 7 days.</Note>}
          </Sec>

          <Card tone="tint" onPress={() => openSite("/dashboard/offer-guide")}>
            <TT>Not Sure How to Structure Your Offers?</TT>
            <Note>Open the Offer Guide on mentorsmd.com. You earn {100 - PLATFORM_FEE_PERCENT}% of each hour, paid on the 24th of each month.</Note>
          </Card>
        </>
      )}
    </Screen>
  );
}
