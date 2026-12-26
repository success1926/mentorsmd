import { prisma } from "@/lib/prisma";
import { isMentorListed } from "@/lib/mentor";
import { hoursLabel, offerMinutes, offerRate, priceFor } from "@/lib/pricing";
import { GiftForm, type GiftOffer } from "./GiftForm";
import { Alert } from "@/components/ui";
import { Steps } from "@/components/Steps";
import { firstName } from "@/lib/format";
import { GiftCard } from "./GiftCard";
import { GIFT_PRESETS_CENTS } from "@/lib/giftOptions";
import { PageTop } from "@/components/PageTop";

export const dynamic = "force-dynamic";
export const metadata = { alternates: { canonical: "/gift" },
  title: "Gift Credit",
  description: "Buy MentorsMD credit or a mentor's package for your student. No account needed.",
};

// Gift MentorsMD (lib/gifts.ts): a parent or guardian, with no account,
// buys MentorsMD credit for their student, or (?offer=<id>, from
// "Buying for your student?" on a mentor's profile) that exact package.
export default async function GiftPage(props: { searchParams: Promise<{ offer?: string; cancelled?: string }> }) {
  const searchParams = await props.searchParams;
  let offer: GiftOffer | null = null;
  let offerGone = false;
  if (searchParams.offer) {
    const gig = await prisma.gig.findUnique({
      where: { id: String(searchParams.offer).slice(0, 64) },
      include: { seller: { select: { id: true, name: true, hourlyRateCents: true, profileStatus: true, pausedUntil: true, safetyHoldAt: true, profileCompleteAt: true, role: true } } },
    });
    const rate = gig ? offerRate(gig, gig.seller.hourlyRateCents) : null;
    const minutes = gig ? offerMinutes(gig) : 0;
    if (gig && gig.active && gig.kind && ["HOURLY", "BUNDLE", "SPECIALIZED"].includes(gig.kind) && gig.seller.role === "SELLER" && isMentorListed(gig.seller) && rate && minutes) {
      offer = {
        id: gig.id,
        title: gig.kind === "HOURLY" ? `1 hour with ${firstName(gig.seller.name)}` : gig.title,
        mentorName: gig.seller.name,
        mentorId: gig.seller.id,
        hours: hoursLabel(minutes),
        priceCents: priceFor(minutes, rate),
      };
    } else {
      offerGone = true;
    }
  }

  return (
    <div>
      <div className="wrap">
        <PageTop eyebrow="Gift MentorsMD" title={offer ? "Buy This Package for Your Student" : "Give MentorsMD Credit"}>
          <p>
            {offer
              ? "Pay as a guest: no account needed. The package goes straight to your student's account, exactly as if they'd bought it."
              : "Pay as a guest: no account needed. Credit never expires, and your student can use it with any mentor, for calls or written feedback."}
          </p>
        </PageTop>
        {(searchParams.cancelled || offerGone) && (
          <div className="stack gift-notes">
            {searchParams.cancelled && <Alert>Checkout was closed, so nothing was charged. You can try again below.</Alert>}
            {offerGone && <Alert>That package isn&apos;t available any more. You can give MentorsMD credit instead.</Alert>}
          </div>
        )}
      </div>
      {/* The dark band: what the student receives and how it works on the
          left, the form on the right. Phones: one column, the form first. */}
      <section className="dark-band form-band" data-dark>
        <div className="wrap form-band-cols form-first">
          <aside>
            <h2 className="section-title">{offer ? "A Package from Someone in Your Corner" : "You've Been Given MentorsMD Credit"}</h2>
            <p className="on-dark">{offer ? "Your package is ready in your account. Book your first call or send your first draft whenever you're ready." : "Use it with any vetted mentor, for calls or written feedback. It never expires."}</p>
            <GiftCard cents={offer ? offer.priceCents : GIFT_PRESETS_CENTS[0]} />
            <h3 className="form-band-sub">How It Works</h3>
            <Steps
              variant="list"
              steps={[
                "You pay by card on Stripe. Stripe emails you a receipt, and we email you a private page to see what you bought.",
                "We email your student. If they don't have a MentorsMD account yet, the email has a link to set one up.",
                offer
                  ? "The package shows in their account; they book calls or send work with the mentor. Your page shows the hours used and calls held (never their messages)."
                  : "The credit is applied automatically when they book with any mentor.",
                "Students under 18 also need a parent or guardian's consent before they can use MentorsMD. We email that separately once they set up their account.",
              ]}
            />
          </aside>
          <GiftForm offer={offer} />
        </div>
      </section>
    </div>
  );
}
