"use client";

import { ActionLog } from "@/components/admin/Flags";
import { PageHeader } from "@/components/ui";

export default function AdminActionLogPage() {
  return (
    <div className="page">
      <PageHeader title="Action Log" lede="Every admin decision: flags, pauses, removals, refunds, releases and invites, with who did it and when." />
      <ActionLog />
    </div>
  );
}
