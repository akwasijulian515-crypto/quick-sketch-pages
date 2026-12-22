import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, CheckCircle2, RefreshCw, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { usePlatformSession } from "@/hooks/use-platform-session";
import { platformApiFetch } from "@/lib/platform-api";

type BillingAccount = {
  school_id: string;
  school_name: string;
  subdomain: string;
  student_id: string;
  student_name: string;
  admission_number: string | null;
  legacy_balance: string;
  verified_paid: string;
  opening_adjustment: string;
  unresolved: number;
  pending: number;
  currencies: number;
  fingerprint: string;
  blockers: string[];
};

type SchoolPreview = {
  id: string;
  name: string;
  subdomain: string;
  accounts: number;
  eligible: number;
  blocked: number;
};

type Preview = {
  accounts: BillingAccount[];
  fingerprint: string;
  schools: SchoolPreview[];
  can_execute: boolean;
};

function amount(value: string) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed.toFixed(2) : value;
}

export function PlatformBillingReconciliation() {
  const session = usePlatformSession();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [reason, setReason] = useState("");
  const [approveAll, setApproveAll] = useState(false);

  const loadPreview = useCallback(async () => {
    setLoading(true);
    setError("");
    setApproveAll(false);
    try {
      const response = await platformApiFetch("/api/platform/billing-reconciliation");
      const payload = (await response.json().catch(() => null)) as
        | (Preview & { error?: string })
        | null;
      if (!response.ok || !payload)
        throw new Error(payload?.error ?? "Could not load the all-school preview");
      setPreview(payload);
    } catch (loadError) {
      setPreview(null);
      setError(loadError instanceof Error ? loadError.message : "Could not load the all-school preview");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (session.authenticated) void loadPreview();
  }, [session.authenticated, loadPreview]);

  const eligibleCount = preview?.accounts.filter((account) => account.blockers.length === 0).length ?? 0;
  const blockedCount = (preview?.accounts.length ?? 0) - eligibleCount;
  const adjustmentCount =
    preview?.accounts.filter(
      (account) => account.blockers.length === 0 && Number(account.opening_adjustment) !== 0,
    ).length ?? 0;

  async function reconcileAll(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!preview || !approveAll) return;
    setSubmitting(true);
    setError("");
    setSuccess("");
    try {
      const response = await platformApiFetch("/api/platform/billing-reconciliation", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fingerprint: preview.fingerprint,
          reason: reason.trim(),
          approve_all_opening_adjustments: true,
        }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { error?: string; reconciled_accounts?: number; blocked_accounts?: number }
        | null;
      if (!response.ok || !payload)
        throw new Error(payload?.error ?? "Could not reconcile learner accounts");
      setSuccess(
        `Reconciled ${payload.reconciled_accounts ?? 0} accounts. ${payload.blocked_accounts ?? 0} blocked accounts were left unchanged.`,
      );
      setReason("");
      setApproveAll(false);
      await loadPreview();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Could not reconcile learner accounts");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      <section className="glass-panel rounded-xl border border-primary/20 p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <div className="grid size-11 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
              <ShieldCheck className="size-6" />
            </div>
            <div className="min-w-0">
              <span className="text-xs font-semibold uppercase tracking-widest text-primary">
                Platform-wide financial transition
              </span>
              <h2 className="mt-1 font-display text-xl font-bold">Reconcile legacy learner accounts</h2>
              <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">
                Preview balances across every school, then reconcile all eligible accounts with one
                approval. Verified school-fee payments are allocated; daily fees remain separate.
                Blocked accounts are never forced into the ledger.
              </p>
            </div>
          </div>
          {session.authenticated && (
            <Button
              type="button"
              variant="outline"
              className="min-h-11 shrink-0"
              disabled={loading || submitting}
              onClick={() => void loadPreview()}
            >
              <RefreshCw className={`mr-2 size-4 ${loading ? "animate-spin" : ""}`} />
              Refresh preview
            </Button>
          )}
        </div>
      </section>

      {session.checkingSession ? (
        <p role="status" className="py-8 text-center text-sm text-muted-foreground">
          Checking Super Admin session...
        </p>
      ) : !session.authenticated ? (
        <section className="glass-panel rounded-xl p-5 text-sm text-muted-foreground">
          Sign in to the Super Admin workspace first.{" "}
          <Link to="/admin" className="font-medium text-primary underline">
            Open Super Admin sign-in
          </Link>
        </section>
      ) : (
        <>
          {error && (
            <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
              {error}
            </p>
          )}
          {success && (
            <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-4 text-sm text-emerald-800">
              {success}
            </p>
          )}
          {loading && !preview ? (
            <p role="status" className="py-8 text-center text-sm text-muted-foreground">
              Preparing the all-school reconciliation preview...
            </p>
          ) : preview ? (
            <>
              <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Preview totals">
                <Metric label="Schools" value={String(preview.schools.length)} />
                <Metric label="Eligible accounts" value={String(eligibleCount)} />
                <Metric label="Eligible opening adjustments" value={String(adjustmentCount)} />
                <Metric label="Blocked accounts" value={String(blockedCount)} warning={blockedCount > 0} />
              </section>

              <section className="glass-panel overflow-hidden rounded-xl">
                <header className="border-b border-border p-5">
                  <h2 className="font-display text-lg font-bold">School-by-school preview</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Expand a school to inspect individual balances and any exceptions before approval.
                  </p>
                </header>
                <div className="divide-y divide-border">
                  {preview.schools.map((school) => {
                    const accounts = preview.accounts.filter((account) => account.school_id === school.id);
                    return (
                      <details key={school.id} className="group p-4 sm:p-5">
                        <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3">
                          <span className="font-semibold">{school.name} <span className="font-normal text-muted-foreground">· {school.subdomain}</span></span>
                          <span className="text-sm text-muted-foreground">
                            {school.eligible} eligible · {school.blocked} blocked
                          </span>
                        </summary>
                        {accounts.length === 0 ? (
                          <p className="pt-4 text-sm text-muted-foreground">No unreconciled learner accounts.</p>
                        ) : (
                          <div className="mt-4 grid gap-3 lg:grid-cols-2">
                            {accounts.map((account) => (
                              <article key={account.student_id} className="min-w-0 rounded-lg border border-border bg-background/50 p-4">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <h3 className="break-words font-medium">{account.student_name}</h3>
                                    <p className="mt-1 text-xs text-muted-foreground">
                                      {account.admission_number ?? "No admission number"}
                                    </p>
                                  </div>
                                  {account.blockers.length === 0 ? (
                                    <span className="rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-700">
                                      Ready
                                    </span>
                                  ) : (
                                    <span className="rounded-full bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-700">
                                      Exception
                                    </span>
                                  )}
                                </div>
                                <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
                                  <div><dt className="text-muted-foreground">Legacy balance</dt><dd className="mt-1 font-medium tabular-nums">{amount(account.legacy_balance)}</dd></div>
                                  <div><dt className="text-muted-foreground">Verified paid</dt><dd className="mt-1 font-medium tabular-nums">{amount(account.verified_paid)}</dd></div>
                                  <div><dt className="text-muted-foreground">Opening adjustment</dt><dd className="mt-1 font-medium tabular-nums">{amount(account.opening_adjustment)}</dd></div>
                                </dl>
                                {account.blockers.length > 0 && (
                                  <ul className="mt-3 space-y-1 text-xs text-amber-800">
                                    {account.blockers.map((blocker) => <li key={blocker}>• {blocker}</li>)}
                                  </ul>
                                )}
                              </article>
                            ))}
                          </div>
                        )}
                      </details>
                    );
                  })}
                </div>
              </section>

              <section className="glass-panel rounded-xl p-5 sm:p-6">
                {!preview.can_execute ? (
                  <p role="alert" className="text-sm text-destructive">
                    The preview is read-only because there is no unique active Super Admin identity to record as the auditor.
                  </p>
                ) : eligibleCount === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No accounts are currently eligible. Resolve the listed exceptions, then refresh the preview.
                  </p>
                ) : (
                  <form onSubmit={(event) => void reconcileAll(event)} className="space-y-4">
                    <label className="block text-sm">
                      <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
                        Audit reason for this bulk reconciliation
                      </span>
                      <textarea
                        required
                        minLength={3}
                        maxLength={500}
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                        className="input min-h-20 w-full resize-y"
                        placeholder="For example: Approved legacy account migration after reviewing the all-school preview."
                      />
                    </label>
                    <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-background/50 p-4 text-sm">
                      <input
                        required
                        type="checkbox"
                        checked={approveAll}
                        onChange={(event) => setApproveAll(event.target.checked)}
                        className="mt-0.5 size-4 accent-primary"
                      />
                      <span>
                        I approve reconciliation for all {eligibleCount} eligible accounts, including the{" "}
                        {adjustmentCount} eligible opening adjustments shown above. Blocked accounts will remain unchanged.
                      </span>
                    </label>
                    <Button type="submit" className="min-h-11" disabled={submitting || loading || !approveAll}>
                      {submitting ? "Reconciling all eligible accounts..." : `Reconcile ${eligibleCount} eligible accounts across all schools`}
                    </Button>
                    <p className="text-xs text-muted-foreground">
                      This runs as one atomic batch. If any record changed after preview or a safety check fails, the entire batch rolls back.
                    </p>
                  </form>
                )}
              </section>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}

function Metric({ label, value, warning = false }: { label: string; value: string; warning?: boolean }) {
  return (
    <article className="glass-panel rounded-lg p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className={`mt-2 font-display text-2xl ${warning ? "text-amber-700" : ""}`}>{value}</p>
    </article>
  );
}
