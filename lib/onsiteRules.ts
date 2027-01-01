// "Keep Everything on MentorsMD" (Dec 2026). People agree to it once, in the
// normal agreement tick when they make an account. The full wording is in the
// Terms and the Mentor Agreement (lib/legalDefaults.ts). What breaking it
// costs isn't repeated anywhere else (Dec 31). Safe to import in the browser.
// The phone app has its own copy, mobile/src/lib/rules.ts;
// tests/onsiteRules.test.ts checks that the two say the same.
//
// Each acceptance is a LegalAcceptance row with this kind and version.
export const ONSITE_RULES_KIND = "ONSITE_RULES";
export const ONSITE_RULES_LABEL = "Keep Everything on MentorsMD";
export const ONSITE_RULES_VERSION = 1;

export type RulesRole = "BUYER" | "SELLER";

// Part of the one agreement tick when someone makes an account.
export const RULES_AGREE: Record<RulesRole, string> = {
  BUYER: "This includes keeping all calls, messages, writing, planning and payments on MentorsMD. If I go outside, I won’t get a refund or any credit.",
  SELLER: "This includes keeping all calls, messages, writing, planning and payments on MentorsMD. If I go outside, I forfeit my payment for that student’s package. If it happens more than once, I’m removed from MentorsMD.",
};
