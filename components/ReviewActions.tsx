"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useConfirm } from "@/components/ConfirmDialog";
import { ReviewReportDialog } from "@/components/Safety";
import { postJson } from "@/lib/postJson";

// Under each review on a mentor's profile: Report for students and mentors.
export function ReportReviewButton({ reviewId, author }: { reviewId: string; author: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="link-btn small" style={{ alignSelf: "flex-start" }} aria-label={`Report the review by ${author}`} onClick={() => setOpen(true)}>Report Review</button>
      <ReviewReportDialog open={open} onClose={() => setOpen(false)} reviewId={reviewId} />
    </>
  );
}

// Remove Review / Put Back, for admins who can handle flags (the profile and
// Admin -> Disputes & Flags).
export function ModerateReviewButton({ reviewId, author, removed, onDone }: { reviewId: string; author: string; removed: boolean; onDone?: () => void }) {
  const { ask, dialog } = useConfirm();
  const router = useRouter();

  async function send(body: object): Promise<string | void> {
    const { ok, data } = await postJson(`/api/admin/reviews/${reviewId}`, body, "PATCH");
    if (!ok) return data.error || "That didn't work. Please try again.";
    if (onDone) onDone();
    else router.refresh();
  }

  function press() {
    if (removed) {
      return ask({ title: "Put This Review Back?", body: "It shows on the site again and counts in the mentor's rating.", confirmLabel: "Put Back", run: () => send({ action: "RESTORE" }) });
    }
    return ask({
      title: `Remove the Review by ${author}?`,
      body: "It comes off the site and out of the mentor's rating. The student can't post another one for this package. Nobody is emailed, and you can put it back later.",
      confirmLabel: "Remove Review",
      danger: true,
      reason: { label: "Reason (Kept on Record)", required: true, maxLength: 1000 },
      run: (reason) => send({ action: "REMOVE", reason }),
    });
  }

  return (
    <>
      {dialog}
      <button type="button" className={`btn btn-sm${removed ? "" : " btn-danger"}`} style={{ alignSelf: "flex-start" }} aria-label={removed ? `Put back the review by ${author}` : `Remove the review by ${author}`} onClick={press}>
        {removed ? "Put Back" : "Remove Review"}
      </button>
    </>
  );
}
