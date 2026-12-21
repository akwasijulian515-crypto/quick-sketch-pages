import { createFileRoute } from "@tanstack/react-router";

import { SchoolShell } from "@/components/school-shell";
import { TermBillingWorkspace } from "@/components/term-billing-workspace";

export const Route = createFileRoute("/term-billing")({
  head: () => ({
    meta: [
      { title: "Term billing — Klasora" },
      {
        name: "description",
        content: "Review preserved historical bills while Klasora transitions to live term billing.",
      },
      { property: "og:title", content: "Term billing — Klasora" },
      { property: "og:description", content: "Historical bill records and safe transition to live term billing." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: TermBillingPage,
});

function TermBillingPage() {
  return (
    <SchoolShell title="Term billing" finance>
      <div className="mx-auto max-w-6xl rise">
        <div className="mb-5">
          <h1 className="font-display text-3xl font-bold">Term billing</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Your financial history stays intact while the previous billing approach is replaced.
          </p>
        </div>
        <TermBillingWorkspace />
      </div>
    </SchoolShell>
  );
}
