// Admin permissions: one tick box per admin area (Admin -> Team -> Roles).
//
//  - Owners and Admins always have every permission ("*"). Nothing about
//    them changes when custom roles exist.
//  - A team member with a custom role (User.adminRoleId) only gets the
//    areas ticked on that role. The server checks this on every admin page
//    and API (currentAdmin(key) in lib/adminTeam.ts); hiding sidebar items
//    is only a convenience.
//
// Safe to import in the browser (no database).

export const ADMIN_PERMISSIONS = [
  { key: "overview", label: "Overview (Counts That Need Attention)", group: "General" },
  { key: "mentors", label: "Mentor Invites", group: "Marketplace" },
  { key: "applications", label: "Mentor Applications", group: "Marketplace" },
  { key: "people", label: "People (Mentors and Students)", group: "Marketplace" },
  { key: "orders", label: "Orders, Payouts and Money (Earnings, Refunds, Releases)", group: "Marketplace" },
  { key: "services", label: "Custom Services", group: "Marketplace" },
  { key: "leads", label: "Leads", group: "Marketplace" },
  { key: "writing", label: "Student Notebooks (Read-Only)", group: "Marketplace" },
  { key: "disputes", label: "Disputes", group: "Safety" },
  { key: "flags", label: "Flags Queue", group: "Safety" },
  { key: "calls", label: "Calls and Recordings", group: "Safety" },
  { key: "minors", label: "Students Under 18", group: "Safety" },
  { key: "website", label: "Website Editor", group: "Content & legal" },
  { key: "emails", label: "Emails and Email Log", group: "Content & legal" },
  { key: "legal", label: "Legal Documents", group: "Content & legal" },
  { key: "insights", label: "Insights", group: "Settings" },
  { key: "analytics", label: "Analytics (Website Visitors, from PostHog)", group: "Settings" },
  { key: "actionlog", label: "Action Log", group: "Settings" },
  { key: "team", label: "Team (View; Only Owners Can Change It)", group: "Settings" },
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number]["key"];
export const ADMIN_PERMISSION_KEYS = ADMIN_PERMISSIONS.map((p) => p.key) as AdminPermission[];
export const ADMIN_PERMISSION_GROUPS = Array.from(new Set(ADMIN_PERMISSIONS.map((p) => p.group)));

// Full access, stored for Owners and Admins.
export const ALL_PERMISSIONS = "*";

// One key, or a list meaning "any of these".
export type PermissionCheck = AdminPermission | readonly AdminPermission[];

// Anyone who can open an order from Admin (disputes, calls, people's
// recent orders, flags about an order) can view it.
export const ORDER_VIEW_PERMISSIONS: readonly AdminPermission[] = ["orders", "disputes", "flags", "calls", "people"];

export function can(user: { perms: readonly string[] } | null | undefined, check: PermissionCheck): boolean {
  if (!user) return false;
  if (user.perms.includes(ALL_PERMISSIONS)) return true;
  const keys: readonly string[] = typeof check === "string" ? [check] : check;
  return keys.some((k) => user.perms.includes(k));
}

// Keeps only real permission keys (for saving a role).
export function cleanPermissions(input: unknown): AdminPermission[] {
  if (!Array.isArray(input)) return [];
  return ADMIN_PERMISSION_KEYS.filter((k) => input.includes(k));
}
