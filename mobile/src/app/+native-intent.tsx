import { handleURLCallback } from "@stripe/stripe-react-native";

// Links that open the app. Only the way back from a bank or wallet app
// during a payment (returnURL in components/shared.tsx) is handled here:
// it goes to Stripe, whose payment sheet is still open, not to a screen.
// Every other link opens its screen as before.
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  if (!/^(mentorsmd:\/\/)?\/*stripe-redirect\b/i.test(path)) return path;
  handleURLCallback(path).catch(() => {});
  return initial ? "/" : null;
}
