import { useCallback, useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Banknote, Download, Printer, ReceiptText, RefreshCw, ShieldCheck } from "lucide-react";

import { fetchWithNeonAuth } from "../auth/client";
import { Button } from "@/components/ui/button";
import type { LiveBillPdfData } from "@/lib/live-bill-pdf";

type LiveBill = LiveBillPdfData & {
  term_id: string;
};

type LiveTerm = {
  term_id: string;
  term_name: string;
  academic_year_name: string;
  bill_count: number;
  attendance_register_closed_at: string | null;
  next_term_id: string | null;
  next_term_name: string | null;
  next_academic_year_name: string | null;
};

type LiveBillResponse = {
  bills?: LiveBill[];
  terms?: LiveTerm[];
  error?: string;
};

type GenerationOutcome = {
  source_term: { id: string; name: string };
  target_term: { id: string; name: string; academic_year_name: string };
  generated_count: number;
  already_generated_count: number;
  error?: string;
};

async function requestLiveBills(termId?: string, includeAll = false) {
  const tenant =
    new URLSearchParams(window.location.search).get("tenant") ??
    sessionStorage.getItem("hg-school");
  const url = new URL("/api/school/term-billing/live", window.location.origin);
  if (tenant) url.searchParams.set("tenant", tenant);
  if (termId) url.searchParams.set("term_id", termId);
  if (includeAll) url.searchParams.set("all", "true");

  const response = await fetchWithNeonAuth(`${url.pathname}${url.search}`);
  const payload = (await response.json()) as LiveBillResponse;
  if (!response.ok) throw new Error(payload.error ?? "Could not load live bills");
  return payload;
}

async function requestNextTermGeneration(sourceTermId: string) {
  const tenant =
    new URLSearchParams(window.location.search).get("tenant") ??
    sessionStorage.getItem("hg-school");
  const url = new URL("/api/school/term-billing/live-generate", window.location.origin);
  if (tenant) url.searchParams.set("tenant", tenant);

  const response = await fetchWithNeonAuth(`${url.pathname}${url.search}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ source_term_id: sourceTermId }),
  });
  const payload = (await response.json()) as GenerationOutcome;
  if (!response.ok) throw new Error(payload.error ?? "Could not generate next-term bills");
  return payload;
}

export function TermBillingWorkspace() {
  const [liveBills, setLiveBills] = useState<LiveBill[]>([]);
  const [terms, setTerms] = useState<LiveTerm[]>([]);
  const [selectedTermId, setSelectedTermId] = useState("");
  const [billSearch, setBillSearch] = useState("");
  const [billPage, setBillPage] = useState(1);
  const [liveLoading, setLiveLoading] = useState(true);
  const [liveError, setLiveError] = useState("");
  const [pdfError, setPdfError] = useState("");
  const [pdfBusy, setPdfBusy] = useState<string | null>(null);
  const [generationError, setGenerationError] = useState("");
  const [generationBusy, setGenerationBusy] = useState(false);
  const [generationOutcome, setGenerationOutcome] = useState<GenerationOutcome | null>(null);

  const loadLiveBills = useCallback(async (termId?: string, includeAll = false) => {
    setLiveLoading(true);
    setLiveError("");
    try {
      const payload = await requestLiveBills(termId, includeAll);
      setLiveBills(payload.bills ?? []);
      setTerms(payload.terms ?? []);
      if (!termId && payload.terms?.[0]) {
        setSelectedTermId((current) => current || payload.terms![0]!.term_id);
      }
    } catch (loadError) {
      setLiveBills([]);
      setLiveError(loadError instanceof Error ? loadError.message : "Could not load live bills");
    } finally {
      setLiveLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLiveBills();
  }, [loadLiveBills]);

  useEffect(() => {
    if (selectedTermId) void loadLiveBills(selectedTermId, true);
  }, [loadLiveBills, selectedTermId]);

  async function downloadBills(bills: LiveBill[], busyId: string) {
    setPdfBusy(busyId);
    setPdfError("");
    try {
      const { downloadLiveBillsPdf } = await import("@/lib/live-bill-pdf");
      downloadLiveBillsPdf(bills);
    } catch (downloadError) {
      setPdfError(
        downloadError instanceof Error ? downloadError.message : "Could not create bill PDF",
      );
    } finally {
      setPdfBusy(null);
    }
  }

  async function downloadAllTermBills() {
    if (!selectedTermId) return;
    setPdfBusy("all");
    setPdfError("");
    try {
      const payload = await requestLiveBills(selectedTermId, true);
      const bills = payload.bills ?? [];
      if (bills.length === 0) throw new Error("There are no live bills to print for this term");
      const { downloadLiveBillsPdf } = await import("@/lib/live-bill-pdf");
      downloadLiveBillsPdf(bills);
    } catch (downloadError) {
      setPdfError(
        downloadError instanceof Error ? downloadError.message : "Could not create bulk bill PDF",
      );
    } finally {
      setPdfBusy(null);
    }
  }

  const selectedTerm = terms.find((term) => term.term_id === selectedTermId);

  async function generateNextTermBills() {
    if (
      !selectedTerm?.attendance_register_closed_at ||
      !selectedTerm.next_term_id ||
      !selectedTerm.next_term_name
    ) {
      return;
    }
    const targetLabel = selectedTerm.next_academic_year_name
      ? `${selectedTerm.next_term_name} · ${selectedTerm.next_academic_year_name}`
      : selectedTerm.next_term_name;
    if (
      !window.confirm(
        `Generate ${targetLabel} bills from ${selectedTerm.term_name}? Existing bills will not be duplicated.`,
      )
    ) {
      return;
    }

    setGenerationBusy(true);
    setGenerationError("");
    setGenerationOutcome(null);
    try {
      const outcome = await requestNextTermGeneration(selectedTerm.term_id);
      setGenerationOutcome(outcome);
      await loadLiveBills(selectedTerm.term_id, true);
      if (outcome.generated_count > 0) {
        setBillSearch("");
        setBillPage(1);
        setSelectedTermId(outcome.target_term.id);
      }
    } catch (generateError) {
      setGenerationError(
        generateError instanceof Error
          ? generateError.message
          : "Could not generate next-term bills",
      );
    } finally {
      setGenerationBusy(false);
    }
  }

  const normalizedSearch = billSearch.trim().toLocaleLowerCase();
  const filteredBills = normalizedSearch
    ? liveBills.filter((bill) =>
        `${bill.student_name} ${bill.admission_number ?? ""} ${bill.class_name} ${bill.bill_number}`
          .toLocaleLowerCase()
          .includes(normalizedSearch),
      )
    : liveBills;
  const pageSize = 50;
  const totalPages = Math.max(1, Math.ceil(filteredBills.length / pageSize));
  const currentPage = Math.min(billPage, totalPages);
  const visibleBills = filteredBills.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <div className="space-y-5">
      <section
        className="glass-panel rounded-xl border border-primary/20 p-5 sm:p-6"
        aria-labelledby="billing-transition-title"
      >
        <div className="flex items-start gap-3">
          <div className="grid size-11 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
            <ShieldCheck className="size-6" />
          </div>
          <div className="min-w-0">
            <span className="text-xs font-semibold uppercase tracking-widest text-primary">
              Safe transition
            </span>
            <h2 id="billing-transition-title" className="mt-1 font-display text-xl font-bold">
              Previous bill generation retired
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
              Existing bills, invoices, payments, and receipts are preserved. Prior unpaid balances
              are calculated after verified payments and carried into generated next-term live
              bills.
            </p>
          </div>
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <Link
            to="/payments"
            className="flex min-h-12 items-center gap-3 rounded-lg border border-border bg-background/50 px-4 py-3 text-sm font-medium transition-colors hover:bg-primary/5"
          >
            <ReceiptText className="size-5 shrink-0 text-primary" />
            Payments & receipts
          </Link>
          <Link
            to="/daily-payments"
            className="flex min-h-12 items-center gap-3 rounded-lg border border-border bg-background/50 px-4 py-3 text-sm font-medium transition-colors hover:bg-primary/5"
          >
            <Banknote className="size-5 shrink-0 text-primary" />
            Daily payments
          </Link>
        </div>
      </section>

      <section
        className="glass-panel rounded-xl border border-border p-5 sm:p-6"
        aria-labelledby="next-term-generation-title"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 id="next-term-generation-title" className="font-display text-lg font-bold">
              Generate next-term bills
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              After the selected term&apos;s attendance register is closed, generate next-term bills
              for the whole cohort. Existing bills are not duplicated; unpaid balances carry forward
              after verified payments.
            </p>
            <p className="mt-2 text-sm font-medium">
              {selectedTerm?.attendance_register_closed_at && selectedTerm.next_term_id
                ? `Ready: ${selectedTerm.next_term_name} · ${selectedTerm.next_academic_year_name}`
                : selectedTerm?.next_term_id
                  ? `Close ${selectedTerm.term_name}'s attendance register first.`
                  : "No next term is set up yet."}
            </p>
          </div>
          <Button
            type="button"
            className="min-h-11 shrink-0"
            disabled={
              !selectedTerm?.attendance_register_closed_at ||
              !selectedTerm.next_term_id ||
              liveLoading ||
              generationBusy
            }
            onClick={() => void generateNextTermBills()}
          >
            {generationBusy
              ? "Generating bills..."
              : `Generate ${selectedTerm?.next_term_name ?? "next term"} bills`}
          </Button>
        </div>
        {generationError ? (
          <p
            role="alert"
            className="mt-4 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
          >
            {generationError}
          </p>
        ) : null}
        {generationOutcome ? (
          <div
            role="status"
            className="mt-4 rounded-lg border border-primary/20 bg-primary/5 p-4 text-sm"
          >
            <p className="font-semibold">
              Generated {generationOutcome.generated_count} bills for{" "}
              {generationOutcome.target_term.name}.
              {generationOutcome.already_generated_count > 0
                ? ` ${generationOutcome.already_generated_count} already existed.`
                : ""}
            </p>
          </div>
        ) : null}
      </section>

      <section
        className="glass-panel overflow-hidden rounded-xl"
        aria-labelledby="live-bills-title"
      >
        <header className="flex flex-col gap-4 border-b border-border p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <h2
                id="live-bills-title"
                className="flex items-center gap-2 font-display text-lg font-bold"
              >
                <Banknote className="size-5 text-primary" />
                Live term bills
              </h2>
              <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                Bills include current term charges, prior arrears, verified payments, and applied
                credit. Historical snapshots are hidden here and retained in the records.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 shrink-0"
              disabled={liveLoading}
              onClick={() =>
                void loadLiveBills(selectedTermId || undefined, Boolean(selectedTermId))
              }
            >
              <RefreshCw className={`mr-2 size-4 ${liveLoading ? "animate-spin" : ""}`} />
              Refresh balances
            </Button>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-row sm:items-center sm:gap-2">
              Term
              <select
                className="h-10 min-w-0 rounded-md border border-input bg-background px-3 text-sm text-foreground sm:min-w-56"
                aria-label="Select term bills"
                value={selectedTermId}
                onChange={(event) => {
                  setSelectedTermId(event.target.value);
                  setBillPage(1);
                  setBillSearch("");
                  setGenerationOutcome(null);
                  setGenerationError("");
                }}
                disabled={terms.length === 0}
              >
                {terms.length === 0 ? <option value="">No live bills</option> : null}
                {terms.map((term) => (
                  <option key={term.term_id} value={term.term_id}>
                    {term.term_name} · {term.academic_year_name}
                  </option>
                ))}
              </select>
            </label>
            <Button
              type="button"
              className="min-h-11 shrink-0"
              disabled={
                liveLoading || !selectedTerm || selectedTerm.bill_count === 0 || pdfBusy !== null
              }
              onClick={() => void downloadAllTermBills()}
            >
              <Download className="mr-2 size-4" />
              {pdfBusy === "all"
                ? "Preparing PDF..."
                : `Print all ${selectedTerm?.bill_count ?? 0} bills (PDF)`}
            </Button>
          </div>
          {pdfError ? (
            <p
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
            >
              {pdfError}
            </p>
          ) : null}
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground sm:max-w-sm">
            Find a student or bill
            <input
              type="search"
              className="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground"
              value={billSearch}
              onChange={(event) => {
                setBillSearch(event.target.value);
                setBillPage(1);
              }}
              placeholder="Name, admission number, or bill number"
              disabled={liveBills.length === 0}
            />
          </label>
        </header>
        <div className="p-4 sm:p-5">
          {liveLoading ? (
            <p role="status" className="py-8 text-center text-sm text-muted-foreground">
              Loading live bills...
            </p>
          ) : liveError ? (
            <p
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
            >
              {liveError}
            </p>
          ) : liveBills.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No live bills are available for this term yet.
            </p>
          ) : (
            <>
              <p className="mb-4 text-xs text-muted-foreground">
                Showing {filteredBills.length === 0 ? 0 : (currentPage - 1) * pageSize + 1} to{" "}
                {Math.min(currentPage * pageSize, filteredBills.length)} of {filteredBills.length}{" "}
                matching bills
                {selectedTerm
                  ? ` for ${selectedTerm.term_name} · ${selectedTerm.academic_year_name}`
                  : ""}
                . Bulk PDF includes every bill for the selected term.
              </p>
              <div className="grid gap-3 lg:grid-cols-2">
                {visibleBills.map((bill) => (
                  <article
                    key={bill.id}
                    className="min-w-0 rounded-lg border border-border bg-background/50 p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="break-words font-semibold">{bill.student_name}</h3>
                        <p className="mt-1 break-words text-xs text-muted-foreground">
                          {bill.admission_number ?? "No admission number"} · {bill.class_name}
                        </p>
                      </div>
                      <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
                        {bill.bill_number}
                      </span>
                    </div>
                    <p className="mt-3 text-sm text-muted-foreground">
                      {bill.term_name} · {bill.academic_year_name}
                    </p>
                    <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                      <div>
                        <dt className="text-xs text-muted-foreground">Term charges</dt>
                        <dd className="mt-1 font-medium tabular-nums">
                          GHS {Number(bill.tuition).toFixed(2)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted-foreground">Prior arrears</dt>
                        <dd className="mt-1 font-medium tabular-nums">
                          GHS {Number(bill.arrears).toFixed(2)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted-foreground">Credit applied</dt>
                        <dd className="mt-1 font-medium tabular-nums">
                          GHS {Number(bill.credit).toFixed(2)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted-foreground">Paid</dt>
                        <dd className="mt-1 font-medium tabular-nums">
                          GHS {Number(bill.amount_paid).toFixed(2)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted-foreground">Total due</dt>
                        <dd className="mt-1 font-medium tabular-nums">
                          GHS {Number(bill.total_due).toFixed(2)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted-foreground">Outstanding</dt>
                        <dd className="mt-1 font-semibold tabular-nums">
                          GHS {Number(bill.balance).toFixed(2)}
                        </dd>
                      </div>
                    </dl>
                    <div className="mt-4 flex justify-end">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={pdfBusy !== null}
                        onClick={() => void downloadBills([bill], bill.id)}
                      >
                        <Printer className="mr-2 size-4" />
                        {pdfBusy === bill.id ? "Preparing PDF..." : "Print bill (PDF)"}
                      </Button>
                    </div>
                  </article>
                ))}
              </div>
              {filteredBills.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  No bills match that search.
                </p>
              ) : null}
              {totalPages > 1 ? (
                <div className="mt-5 flex items-center justify-between gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={currentPage === 1}
                    onClick={() => setBillPage((page) => page - 1)}
                  >
                    Previous
                  </Button>
                  <span className="text-sm text-muted-foreground">
                    Page {currentPage} of {totalPages}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={currentPage === totalPages}
                    onClick={() => setBillPage((page) => page + 1)}
                  >
                    Next
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </div>
      </section>
    </div>
  );
}
