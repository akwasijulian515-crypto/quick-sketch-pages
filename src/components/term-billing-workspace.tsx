import { useCallback, useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Archive, Banknote, ReceiptText, RefreshCw, ShieldCheck } from "lucide-react";

import { fetchWithNeonAuth } from "../auth/client";
import { Button } from "@/components/ui/button";

type HistoricalBill = {
  id: string;
  created_at: string;
  student_name: string;
  admission_number: string | null;
  class_name: string;
  term_name: string;
  academic_year_name: string;
  bill_type: "standard" | "admission";
  currency: string;
  historical_total: number | string;
};

type LiveBill = {
  id: string;
  bill_number: string;
  student_name: string;
  admission_number: string | null;
  class_name: string;
  term_name: string;
  academic_year_name: string;
  tuition: number | string;
  credit: number | string;
  arrears: number | string;
  total_due: number | string;
  amount_paid: number | string;
  balance: number | string;
};

export function TermBillingWorkspace() {
  const [bills, setBills] = useState<HistoricalBill[]>([]);
  const [liveBills, setLiveBills] = useState<LiveBill[]>([]);
  const [loading, setLoading] = useState(true);
  const [liveLoading, setLiveLoading] = useState(true);
  const [error, setError] = useState("");
  const [liveError, setLiveError] = useState("");

  const loadArchive = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const tenant = new URLSearchParams(window.location.search).get("tenant") ??
        sessionStorage.getItem("hg-school");
      const url = new URL("/api/school/term-billing/archive", window.location.origin);
      if (tenant) url.searchParams.set("tenant", tenant);
      const response = await fetchWithNeonAuth(`${url.pathname}${url.search}`);
      const payload = await response.json() as { bills?: HistoricalBill[]; error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Could not load historical bills");
      setBills(payload.bills ?? []);
    } catch (loadError) {
      setBills([]);
      setError(loadError instanceof Error ? loadError.message : "Could not load historical bills");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadLiveBills = useCallback(async () => {
    setLiveLoading(true);
    setLiveError("");
    try {
      const tenant = new URLSearchParams(window.location.search).get("tenant") ??
        sessionStorage.getItem("hg-school");
      const url = new URL("/api/school/term-billing/live", window.location.origin);
      if (tenant) url.searchParams.set("tenant", tenant);
      const response = await fetchWithNeonAuth(`${url.pathname}${url.search}`);
      const payload = (await response.json()) as { bills?: LiveBill[]; error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Could not load live bill balances");
      setLiveBills(payload.bills ?? []);
    } catch (loadError) {
      setLiveBills([]);
      setLiveError(loadError instanceof Error ? loadError.message : "Could not load live bill balances");
    } finally {
      setLiveLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadArchive();
    void loadLiveBills();
  }, [loadArchive, loadLiveBills]);

  return (
    <div className="space-y-5">
      <section className="glass-panel rounded-xl border border-primary/20 p-5 sm:p-6" aria-labelledby="billing-transition-title">
        <div className="flex items-start gap-3">
          <div className="grid size-11 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
            <ShieldCheck className="size-6" />
          </div>
          <div className="min-w-0">
            <span className="text-xs font-semibold uppercase tracking-widest text-primary">Safe transition</span>
            <h2 id="billing-transition-title" className="mt-1 font-display text-xl font-bold">Previous bill generation retired</h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
              New term and admission bills cannot be generated using the previous system.
              Your existing bills, invoices, payments, and receipts have not been deleted.
              The live ledger is currently read-only; new bill generation remains disabled.
            </p>
          </div>
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <Link to="/payments" className="flex min-h-12 items-center gap-3 rounded-lg border border-border bg-background/50 px-4 py-3 text-sm font-medium transition-colors hover:bg-primary/5">
            <ReceiptText className="size-5 shrink-0 text-primary" />Payments & receipts
          </Link>
          <Link to="/daily-payments" className="flex min-h-12 items-center gap-3 rounded-lg border border-border bg-background/50 px-4 py-3 text-sm font-medium transition-colors hover:bg-primary/5">
            <Banknote className="size-5 shrink-0 text-primary" />Daily payments
          </Link>
        </div>
      </section>

      <section className="glass-panel overflow-hidden rounded-xl" aria-labelledby="live-bills-title">
        <header className="flex flex-col gap-3 border-b border-border p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 id="live-bills-title" className="flex items-center gap-2 font-display text-lg font-bold">
              <Banknote className="size-5 text-primary" />Live bill balances
            </h2>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground">
              Current balances from live bills, including prior arrears, verified payments, and applied
              credit. Showing the 100 newest bills; historical snapshots below are not included.
            </p>
          </div>
          <Button type="button" variant="outline" className="min-h-11 shrink-0" disabled={liveLoading} onClick={() => void loadLiveBills()}>
            <RefreshCw className={`mr-2 size-4 ${liveLoading ? "animate-spin" : ""}`} />Refresh balances
          </Button>
        </header>
        <div className="p-4 sm:p-5">
          {liveLoading ? <p role="status" className="py-8 text-center text-sm text-muted-foreground">Loading live balances...</p> :
            liveError ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{liveError}</p> :
            liveBills.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">No live-ledger bills are available yet. Historical records remain below.</p> : (
              <div className="grid gap-3 lg:grid-cols-2">
                {liveBills.map((bill) => (
                  <article key={bill.id} className="min-w-0 rounded-lg border border-border bg-background/50 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="break-words font-semibold">{bill.student_name}</h3>
                        <p className="mt-1 break-words text-xs text-muted-foreground">
                          {bill.admission_number ?? "No admission number"} · {bill.class_name}
                        </p>
                      </div>
                      <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">{bill.bill_number}</span>
                    </div>
                    <p className="mt-3 text-sm text-muted-foreground">{bill.term_name} · {bill.academic_year_name}</p>
                    <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                      <div><dt className="text-xs text-muted-foreground">Term charges</dt><dd className="mt-1 font-medium tabular-nums">GHS {Number(bill.tuition).toFixed(2)}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">Prior arrears</dt><dd className="mt-1 font-medium tabular-nums">GHS {Number(bill.arrears).toFixed(2)}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">Credit applied</dt><dd className="mt-1 font-medium tabular-nums">GHS {Number(bill.credit).toFixed(2)}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">Paid</dt><dd className="mt-1 font-medium tabular-nums">GHS {Number(bill.amount_paid).toFixed(2)}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">Total due</dt><dd className="mt-1 font-medium tabular-nums">GHS {Number(bill.total_due).toFixed(2)}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">Outstanding</dt><dd className="mt-1 font-semibold tabular-nums">GHS {Number(bill.balance).toFixed(2)}</dd></div>
                    </dl>
                  </article>
                ))}
              </div>
            )}
        </div>
      </section>

      <section className="glass-panel overflow-hidden rounded-xl" aria-labelledby="historical-bills-title">
        <header className="flex flex-col gap-3 border-b border-border p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 id="historical-bills-title" className="flex items-center gap-2 font-display text-lg font-bold">
              <Archive className="size-5 text-primary" />Historical bills
            </h2>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground">
              Read-only records, newest first (up to 100). Amounts are from the time of generation,
              not current balances. They are no longer attached to new terminal-report downloads.
            </p>
          </div>
          <Button type="button" variant="outline" className="min-h-11 shrink-0" disabled={loading} onClick={() => void loadArchive()}>
            <RefreshCw className={`mr-2 size-4 ${loading ? "animate-spin" : ""}`} />Refresh history
          </Button>
        </header>
        <div className="p-4 sm:p-5">
          {loading ? <p role="status" className="py-8 text-center text-sm text-muted-foreground">Loading historical bills...</p> :
            error ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{error}</p> :
            bills.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">No historical term bills for this school.</p> : (
              <div className="grid gap-3 lg:grid-cols-2">
                {bills.map((bill) => (
                  <article key={bill.id} className="min-w-0 rounded-lg border border-border bg-background/50 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="break-words font-semibold">{bill.student_name}</h3>
                        <p className="mt-1 break-words text-xs text-muted-foreground">{bill.admission_number ?? "No admission number"} · {bill.class_name}</p>
                      </div>
                      <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">Historical · {bill.bill_type === "admission" ? "Admission" : "Term"}</span>
                    </div>
                    <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                      <div><dt className="text-xs text-muted-foreground">Term & year</dt><dd className="mt-1 break-words">{bill.term_name} · {bill.academic_year_name}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">At time of generation</dt><dd className="mt-1 break-words font-semibold tabular-nums">{bill.currency} {Number(bill.historical_total).toFixed(2)}</dd></div>
                      <div className="col-span-2"><dt className="text-xs text-muted-foreground">Generated</dt><dd className="mt-1 text-xs">{new Date(bill.created_at).toLocaleString("en-GB")}</dd></div>
                    </dl>
                  </article>
                ))}
              </div>
            )}
        </div>
      </section>
    </div>
  );
}
