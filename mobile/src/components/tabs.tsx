import { Feather } from "@expo/vector-icons";
import { Redirect, Stack, Tabs } from "expo-router";
import { areaFor, useAuth } from "../lib/auth";
import { fonts, useColors } from "../lib/theme";
import { InTabs, type IconName } from "./ui";

// The bottom tabs for an area (same five tabs as the clickthrough).
export function AreaTabs({ tabs }: { tabs: { name: string; title: string; icon: IconName; badge?: number }[] }) {
  const c = useColors();
  return (
    <InTabs.Provider value>
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: "#FFFFFF",
        tabBarInactiveTintColor: c.tabIdle,
        tabBarStyle: { backgroundColor: c.tabBar, borderTopColor: c.tabLine },
        tabBarLabelStyle: { fontFamily: fonts.bodySemi, fontSize: 11 },
        tabBarBadgeStyle: { backgroundColor: c.tint3, color: "#1B1834", fontFamily: fonts.bodyBold, fontSize: 11 },
        sceneStyle: { backgroundColor: c.bg },
      }}>
      {tabs.map((t) => (
        <Tabs.Screen key={t.name} name={t.name} options={{ title: t.title, tabBarBadge: t.badge || undefined, tabBarIcon: ({ color, size }) => <Feather name={t.icon} color={color as string} size={size - 2} /> }} />
      ))}
    </Tabs>
    </InTabs.Provider>
  );
}

// An area's screens. Sends you back to sign-in unless you're signed in
// with an account for this area (students: BUYER, mentors: SELLER).
export function AreaStack({ role }: { role: "student" | "mentor" }) {
  const c = useColors();
  const { user, ready } = useAuth();
  if (!ready) return null;
  if (!user || areaFor(user.role) !== `/${role}`) return <Redirect href="/" />;
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }} />;
}
