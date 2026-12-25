import { useRouter } from "expo-router";
import { View } from "react-native";
import { Av, Bar, Btn, Card, Eyebrow, Grow, Hdr, Icon, LoadError, Loading, Note, Row, Screen, Sec, Small, SS, TT } from "../../components/ui";
import { openSite, useReloadOnFocus } from "../../components/mentorSheets";
import { useApi } from "../../lib/api";
import { useColors } from "../../lib/theme";
import { initialsOf } from "../../lib/format";

type Section = { key: string; label: string; done: boolean; hint: string; href: string };
type Profile = {
  id: string; name: string; credential: string | null; bio: string | null; photoUrl: string | null; mentorStage: string | null; medicalSchool: string | null; undergradSchool: string | null;
  profileStatus: string; progress?: { sections: Section[]; done: number; total: number; complete: boolean };
};

const STAGE: Record<string, string> = { UNDERGRAD: "Undergrad Student", GAP_YEAR: "Gap Year", MS1: "MS1", MS2: "MS2", MS3: "MS3", MS4: "MS4", RESIDENT: "Resident" };

// The mentor's own profile: a short summary and the website's "Finish your
// profile" checklist (/api/profile). The full 10-step editor (photo, bio,
// schools, admissions experience...) is on mentorsmd.com.
export default function MyProfile() {
  const router = useRouter();
  const c = useColors();
  const q = useApi<{ profile: Profile }>("/api/profile");
  useReloadOnFocus(q.reload);
  const p = q.data?.profile;
  const prog = p?.progress;
  // Mentors from before the packages rule stay on Browse while they finish.
  const nav = useApi<{ mentor: { listed: boolean } | null }>("/api/me/nav");
  const school = p ? (["UNDERGRAD", "GAP_YEAR", "OTHER"].includes(p.mentorStage || "") ? p.undergradSchool : p.medicalSchool) || p.medicalSchool : null;
  return (
    <Screen>
      <Hdr title="My Profile" sub={prog ? (prog.complete ? "Complete" : `${prog.done} of ${prog.total} steps done`) : undefined} />
      {q.loading && !p ? <Loading /> : !p ? <LoadError error={q.error || "Couldn’t load your profile"} onRetry={q.reload} /> : (
        <>
          <Card row>
            <Av init={initialsOf(p.name)} photo={p.photoUrl} size={56} />
            <Grow>
              <TT>{p.name}</TT>
              {p.credential && p.credential !== STAGE[p.mentorStage || ""] ? <SS>{p.credential}</SS> : null}
              {[p.mentorStage ? STAGE[p.mentorStage] : null, school].filter(Boolean).length ? <SS>{[p.mentorStage ? STAGE[p.mentorStage] : null, school].filter(Boolean).join(" · ")}</SS> : null}
            </Grow>
          </Card>
          {p.bio ? <Note>{p.bio}</Note> : null}

          {prog ? (
            <Sec>
              <Eyebrow>{prog.complete ? "Your Profile Is Complete" : "Finish Your Profile"}</Eyebrow>
              <Bar pct={(prog.done / Math.max(1, prog.total)) * 100} />
              {!prog.complete && nav.data?.mentor ? <Note>{nav.data.mentor.listed && prog.sections.some((s) => !s.done && s.key !== "offers") ? "Your profile is on Browse, so students can find you now. Finish the steps below to help them choose you." : nav.data.mentor.listed ? "Every mentor now offers single hours plus at least 2 packages (an hour pack and a bigger package). You’re still on Browse while you add yours." : "Your profile is hidden from Browse until it’s complete. Students can’t find you or buy from you yet."}</Note> : null}
              <View>
                {prog.sections.map((s, i) => (
                  <Row key={s.key} left={<Icon name={s.done ? "check-circle" : "circle"} size={20} color={s.done ? c.okFg : c.faint} />} tt={s.label} ss={!s.done && s.hint ? s.hint : undefined}
                    onPress={() => (s.key === "rate" ? router.push("/mentor/rates") : openSite(s.href))} last={i === prog.sections.length - 1} />
                ))}
              </View>
            </Sec>
          ) : null}

          <Btn kind="dark" label="Edit on mentorsmd.com" onPress={() => openSite("/dashboard/profile")} />
          <Btn kind="line" label="See My Profile as Students See It" onPress={() => router.push(`/profile/${p.id}`)} />
          <Small>Changes you make on mentorsmd.com show here when you come back.</Small>
        </>
      )}
    </Screen>
  );
}
