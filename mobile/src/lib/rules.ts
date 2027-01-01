// "Keep Everything on MentorsMD": the app's copy of the website's rules
// (lib/onsiteRules.ts there). Change both together; the website's
// tests/onsiteRules.test.ts fails when they differ.
export const ONSITE_RULES_KIND = "ONSITE_RULES";
export const ONSITE_RULES_LABEL = "Keep Everything on MentorsMD";
export const ONSITE_RULES_VERSION = 1;

export type RulesRole = "BUYER" | "SELLER";

// Part of the one agreement tick when someone makes an account.
export const RULES_AGREE: Record<RulesRole, string> = {
  BUYER: "This includes keeping all calls, messages, writing, planning and payments on MentorsMD. If I go outside, I won’t get a refund or any credit.",
  SELLER: "This includes keeping all calls, messages, writing, planning and payments on MentorsMD. If I go outside, I forfeit my payment for that student’s package. If it happens more than once, I’m removed from MentorsMD.",
};
