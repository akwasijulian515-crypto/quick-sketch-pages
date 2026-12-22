import { createFileRoute } from "@tanstack/react-router";

import { PlatformBillingReconciliation } from "@/components/platform-billing-reconciliation";
import { SchoolShell } from "@/components/school-shell";

export const Route = createFileRoute("/platform-billing")({
  head: () => ({
    meta: [
      { title: "Bulk billing reconciliation — Klasora" },
      {
        name: "description",
        content: "Preview and reconcile eligible legacy learner accounts across all schools.",
      },
    ],
  }),
  component: PlatformBillingPage,
});

function PlatformBillingPage() {
  return (
    <SchoolShell title="Bulk billing reconciliation" platform>
      <div className="mx-auto max-w-6xl rise">
        <div className="mb-5">
          <h1 className="font-display text-3xl font-bold">Bulk billing reconciliation</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Review legacy balances across the platform and approve eligible accounts in one audited operation.
          </p>
        </div>
        <PlatformBillingReconciliation />
      </div>
    </SchoolShell>
  );
}
