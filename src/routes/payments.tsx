import { createFileRoute } from "@tanstack/react-router";
import {
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  Download,
  ReceiptText,
  Search,
  Settings2,
  ShieldCheck,
  UserRound,
  Wallet,
  XCircle,
} from "lucide-react";
import { useEffect, useState } from "react";

import { getNeonAccessToken } from "../auth/client";
import { SchoolFeeRules } from "@/components/school-fee-rules";
import { SchoolShell } from "@/components/school-shell";
import { useTenantBranding } from "@/components/tenant-branding-provider";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { downloadPaymentReceipt } from "@/lib/payment-receipt-pdf";

export const Route = createFileRoute("/payments")({
  head: () => ({
    meta: [
      { title: "Payments & Fee Collection — Klasora" },
      {
        name: "description",
        content: "Record school fees, validate receipts, review payment records, and manage class fee rules.",
      },
      { property: "og:title", content: "Payments & Fee Collection — Klasora" },
      {
        property: "og:description",
        content: "A focused school payment desk for collections, validation, receipts, and fee rules.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PaymentsPage,
});

type Payment = {
  id: string;
  receipt_number: string | null;
  amount: number | string;
  currency: string;
  category: string;
  method: string;
  status: string;
  paid_at: string;
  fee_description: string | null;
  class_name: string | null;
  balance_due?: number | string | null;
  first_name: string;
  last_name: string;
  admission_number: string;
};

type FeeRule = {
  id: string;
  class_name: string;
  academic_year_name: string;
  term_name: string | null;
  fee_type: string;
  description: string;
  amount: number | string;
  currency: string;
  is_active: boolean;
};

type FeeBalance = {
  student_id: string;
  first_name: string;
  last_name: string;
  admission_number: string;
  class_name: string;
  original_amount: number | string;
  paid_amount: number | string;
  pending_amount: number | string;
  balance_due: number | string;
  currency: string;
};

type OtherFeePayment = Payment & {
  fee_description: string | null;
  class_name: string | null;
  recorded_by: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  rejection_reason: string | null;
};

type ReviewTab = "pending" | "verified" | "rejected";
type WorkspaceTab = "record" | "validation" | "receipts" | "rules";

async function schoolApi<T>(path: string, init?: RequestInit): Promise<T> {
  const token = await getNeonAccessToken();
  const url = new URL(path, window.location.origin);
  const tenant =
    new URLSearchParams(window.location.search).get("tenant") ?? sessionStorage.getItem("hg-school");
  if (tenant) url.searchParams.set("tenant", tenant);
  const headers = new Headers(init?.headers);
  headers.set("authorization", `Bearer ${token}`);
  if (init?.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  const response = await fetch(`${url.pathname}${url.search}`, { ...init, headers });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
        ? payload.error
        : "The school request failed";
    throw new Error(message);
  }
  return payload as T;
}

function PaymentsPage() {
  const { schoolName, primaryColor } = useTenantBranding();
  const [payments, setPayments] = useState<Payment[]>([]);
  const [otherPayments, setOtherPayments] = useState<OtherFeePayment[]>([]);
  const [schoolFees, setSchoolFees] = useState<FeeRule[]>([]);
  const [selectedSchoolFeeId, setSelectedSchoolFeeId] = useState("");
  const [feeBalances, setFeeBalances] = useState<FeeBalance[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("cash");
  const [loading, setLoading] = useState(true);
  const [feeBalancesLoading, setFeeBalancesLoading] = useState(false);
  const [recordingSchoolFee, setRecordingSchoolFee] = useState(false);
  const [reviewingId, setReviewingId] = useState("");
  const [activeWorkspace, setActiveWorkspace] = useState<WorkspaceTab>("record");
  const [reviewTab, setReviewTab] = useState<ReviewTab>("pending");
  const [learnerSearch, setLearnerSearch] = useState("");
  const [receiptSearch, setReceiptSearch] = useState("");
  const [error, setError] = useState("");
  const [schoolFeeError, setSchoolFeeError] = useState("");
  const [notice, setNotice] = useState("");
  const [newReceipt, setNewReceipt] = useState<{
    receiptNumber: string;
    studentName: string;
    admissionNumber: string;
    className: string;
    feeDescription: string;
    amount: number;
    balanceDue: number;
    currency: string;
    paidAt: string;
    method: string;
    status: string;
  } | null>(null);

  const pendingOtherPayments = otherPayments.filter((payment) => payment.status === "pending");
  const verifiedOtherPayments = otherPayments.filter((payment) => payment.status === "verified");
  const rejectedOtherPayments = otherPayments.filter((payment) => payment.status === "voided");
  const visibleReviewPayments =
    reviewTab === "pending"
      ? pendingOtherPayments
      : reviewTab === "verified"
        ? verifiedOtherPayments
        : rejectedOtherPayments;
  const fee = schoolFees.find((item) => item.id === selectedSchoolFeeId);
  const student = feeBalances.find((item) => item.student_id === selectedStudentId);
  const learnerQuery = learnerSearch.trim().toLowerCase();
  const visibleLearners = feeBalances.filter((learner) =>
    `${learner.first_name} ${learner.last_name} ${learner.admission_number} ${learner.class_name}`
      .toLowerCase()
      .includes(learnerQuery),
  );
  const receiptQuery = receiptSearch.trim().toLowerCase();
  const visiblePayments = payments.filter((payment) =>
    `${payment.first_name} ${payment.last_name} ${payment.admission_number} ${payment.receipt_number ?? ""} ${payment.fee_description ?? ""}`
      .toLowerCase()
      .includes(receiptQuery),
  );

  async function refreshPayments() {
    const result = await schoolApi<{ payments: Payment[] }>("/api/school/payments");
    setPayments(result.payments);
  }

  useEffect(() => {
    let cancelled = false;
    async function loadPayments() {
      try {
        const [paymentResult, otherPaymentResult, feeResult] = await Promise.all([
          schoolApi<{ payments: Payment[] }>("/api/school/payments"),
          schoolApi<{ payments: OtherFeePayment[] }>("/api/school/other-payments"),
          schoolApi<{ fees: FeeRule[] }>("/api/school/fees"),
        ]);
        if (!cancelled) {
          setPayments(paymentResult.payments);
          setOtherPayments(otherPaymentResult.payments);
          const activeFees = feeResult.fees.filter(
            (item) => item.is_active && ["tuition", "pta"].includes(item.fee_type),
          );
          setSchoolFees(activeFees);
          setSelectedSchoolFeeId((current) => current || activeFees[0]?.id || "");
        }
      } catch (loadError) {
        if (!cancelled)
          setError(loadError instanceof Error ? loadError.message : "Could not load recorded payments");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void loadPayments();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setSelectedStudentId("");
    setAmount("");
    setLearnerSearch("");
    setFeeBalances([]);
    setSchoolFeeError("");
    if (!selectedSchoolFeeId) {
      setFeeBalancesLoading(false);
      return;
    }
    setFeeBalancesLoading(true);
    void schoolApi<{ balances: FeeBalance[] }>(
      `/api/school/payments?fee_id=${encodeURIComponent(selectedSchoolFeeId)}`,
    )
      .then((result) => {
        if (!cancelled) setFeeBalances(result.balances);
      })
      .catch((loadError) => {
        if (!cancelled)
          setSchoolFeeError(
            loadError instanceof Error ? loadError.message : "Could not load fee balances",
          );
      })
      .finally(() => {
        if (!cancelled) setFeeBalancesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedSchoolFeeId]);

  async function recordSchoolFeePayment() {
    const paymentAmount = Number(amount);
    if (
      !fee ||
      !student ||
      !Number.isFinite(paymentAmount) ||
      paymentAmount <= 0 ||
      paymentAmount > Number(student.balance_due)
    ) {
      setSchoolFeeError("Choose a learner and enter an amount within the remaining school-fee balance.");
      return;
    }
    setRecordingSchoolFee(true);
    setSchoolFeeError("");
    setNotice("");
    setNewReceipt(null);
    try {
      const result = await schoolApi<{
        payment: { receipt_number: string; paid_at: string; status: string };
        balance_due: number;
      }>("/api/school/payments", {
        method: "POST",
        body: JSON.stringify({
          student_id: student.student_id,
          fee_id: selectedSchoolFeeId,
          amount: paymentAmount,
          method,
        }),
      });
      setNewReceipt({
        receiptNumber: result.payment.receipt_number,
        studentName: `${student.first_name} ${student.last_name}`,
        admissionNumber: student.admission_number,
        className: student.class_name,
        feeDescription: fee.description,
        amount: paymentAmount,
        currency: student.currency,
        paidAt: result.payment.paid_at,
        method,
        status: result.payment.status,
        balanceDue: Number(result.balance_due),
      });
      setNotice(
        result.payment.status === "verified"
          ? `Payment recorded and verified. Receipt ${result.payment.receipt_number} is ready to download.`
          : `Payment recorded as pending validation. Receipt ${result.payment.receipt_number} is ready to download.`,
      );
      setSelectedStudentId("");
      setAmount("");
      try {
        const [balanceResult] = await Promise.all([
          schoolApi<{ balances: FeeBalance[] }>(
            `/api/school/payments?fee_id=${encodeURIComponent(selectedSchoolFeeId)}`,
          ),
          refreshPayments(),
          schoolApi<{ payments: OtherFeePayment[] }>("/api/school/other-payments").then((pendingResult) =>
            setOtherPayments(pendingResult.payments),
          ),
        ]);
        setFeeBalances(balanceResult.balances);
      } catch (refreshError) {
        setSchoolFeeError(
          `Payment was recorded, but the lists could not refresh: ${refreshError instanceof Error ? refreshError.message : "Refresh failed"}`,
        );
      }
    } catch (saveError) {
      setSchoolFeeError(saveError instanceof Error ? saveError.message : "Could not record school-fee payment");
    } finally {
      setRecordingSchoolFee(false);
    }
  }

  function downloadNewReceipt() {
    if (!newReceipt) return;
    downloadPaymentReceipt({
      schoolName,
      primaryColor,
      ...newReceipt,
      feeCategory: "school_fee",
    });
  }

  function downloadExistingReceipt(payment: Payment) {
    downloadPaymentReceipt({
      schoolName,
      primaryColor,
      receiptNumber: payment.receipt_number ?? payment.id,
      studentName: `${payment.first_name} ${payment.last_name}`,
      admissionNumber: payment.admission_number,
      className: payment.class_name ?? "—",
      feeDescription: payment.fee_description ?? "School fee",
      amount: Number(payment.amount),
      currency: payment.currency,
      method: payment.method,
      paidAt: payment.paid_at,
      status: payment.status,
      feeCategory: "school_fee",
      balanceDue: payment.balance_due == null ? undefined : Number(payment.balance_due),
    });
  }

  async function reviewPayment(payment: OtherFeePayment, action: "approve" | "reject") {
    const reason =
      action === "reject" ? window.prompt(`Why are you rejecting receipt ${payment.receipt_number}?`) : null;
    if (action === "reject" && reason === null) return;
    if (action === "reject" && !reason?.trim()) {
      setError("A rejection reason is required.");
      return;
    }
    setReviewingId(payment.id);
    setError("");
    try {
      await schoolApi(`/api/school/payments/${payment.id}/review`, {
        method: "PATCH",
        body: JSON.stringify({ action, ...(action === "reject" ? { reason } : {}) }),
      });
      try {
        const [reviewResult, paymentResult] = await Promise.all([
          schoolApi<{ payments: OtherFeePayment[] }>("/api/school/other-payments"),
          schoolApi<{ payments: Payment[] }>("/api/school/payments"),
        ]);
        setOtherPayments(reviewResult.payments);
        setPayments(paymentResult.payments);
      } catch (refreshError) {
        setError(
          `Payment was reviewed, but the lists could not refresh: ${refreshError instanceof Error ? refreshError.message : "Refresh failed"}`,
        );
      }
    } catch (reviewError) {
      setError(reviewError instanceof Error ? reviewError.message : "Could not review payment");
    } finally {
      setReviewingId("");
    }
  }

  function downloadReviewReceipt(payment: OtherFeePayment) {
    downloadPaymentReceipt({
      schoolName,
      primaryColor,
      receiptNumber: payment.receipt_number ?? payment.id,
      studentName: `${payment.first_name} ${payment.last_name}`,
      admissionNumber: payment.admission_number,
      className: payment.class_name ?? "—",
      feeDescription: payment.fee_description ?? "Fee payment",
      amount: Number(payment.amount),
      currency: payment.currency,
      method: payment.method,
      paidAt: payment.paid_at,
      status: payment.status,
      feeCategory: payment.category === "school_fee" ? "school_fee" : "other_fee",
      balanceDue: payment.balance_due == null ? undefined : Number(payment.balance_due),
    });
  }

  function chooseLearner(learner: FeeBalance) {
    setSelectedStudentId(learner.student_id);
    setAmount("");
    setLearnerSearch("");
    setSchoolFeeError("");
  }

  return (
    <SchoolShell title="Payments" schoolAdmin>
      <div className="mobile-cards mx-auto max-w-6xl rise">
        <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4">
          <div className="min-w-0">
            <div className="mb-3 grid size-10 place-items-center rounded-md bg-secondary text-secondary-foreground ring-1 ring-border">
              <CreditCard className="size-5" />
            </div>
            <h1 className="font-display text-2xl font-bold sm:text-3xl">Payments & controls</h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              One focused workspace for collections, independent validation, receipts, and fee setup.
            </p>
          </div>
          {pendingOtherPayments.length > 0 && (
            <span className="shrink-0 rounded-full bg-highlight/20 px-3 py-1.5 text-xs font-semibold text-foreground ring-1 ring-highlight/30">
              {pendingOtherPayments.length} to review
            </span>
          )}
        </header>

        <Tabs
          value={activeWorkspace}
          onValueChange={(value) => setActiveWorkspace(value as WorkspaceTab)}
          className="mt-5"
        >
          <TabsList
            aria-label="Payment workspaces"
            className="grid h-auto w-full grid-cols-2 gap-2 rounded-xl border border-border/70 bg-card/70 p-2 shadow-sm backdrop-blur-xl sm:grid-cols-4"
          >
            <TabsTrigger
              value="record"
              className="min-h-12 gap-2 px-3 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground"
            >
              <Wallet className="size-4 shrink-0" />
              <span>Record fee</span>
            </TabsTrigger>
            <TabsTrigger
              value="validation"
              className="min-h-12 gap-2 px-3 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground"
            >
              <ShieldCheck className="size-4 shrink-0" />
              <span>Validation</span>
              {pendingOtherPayments.length > 0 && (
                <span
                  className={`grid min-w-5 place-items-center rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    activeWorkspace === "validation"
                      ? "bg-primary-foreground/15 text-primary-foreground"
                      : "bg-highlight/25 text-foreground"
                  }`}
                >
                  {pendingOtherPayments.length}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger
              value="receipts"
              className="min-h-12 gap-2 px-3 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground"
            >
              <ReceiptText className="size-4 shrink-0" />
              <span>Receipts</span>
            </TabsTrigger>
            <TabsTrigger
              value="rules"
              className="min-h-12 gap-2 px-3 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground"
            >
              <Settings2 className="size-4 shrink-0" />
              <span>Fee rules</span>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="record" className="mt-4">
            <section className="glass-panel rounded-xl p-4 sm:p-6">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">Collection desk</p>
                  <h2 className="mt-1 font-display text-xl font-bold">Record a school-fee payment</h2>
                  <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                    Choose the fee, find one learner, then enter the amount. Admin collections verify immediately; Finance collections await independent review.
                  </p>
                </div>
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary ring-1 ring-primary/15">
                  <Wallet className="size-5" />
                </span>
              </div>

              {schoolFees.length === 0 && !loading ? (
                <div className="mt-6 rounded-xl border border-dashed border-border bg-background/40 px-5 py-8 text-center">
                  <Settings2 className="mx-auto size-6 text-muted-foreground" />
                  <h3 className="mt-3 font-display text-lg font-semibold">Set up a tuition or PTA fee first</h3>
                  <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
                    An active tuition or PTA rule is needed before a school-fee payment can be recorded.
                  </p>
                  <Button className="mt-4 min-h-11" onClick={() => setActiveWorkspace("rules")}>
                    Open fee rules <ArrowRight className="ml-2 size-4" />
                  </Button>
                </div>
              ) : (
                <div className="mt-6 space-y-6">
                  <section aria-labelledby="payment-fee-step">
                    <div className="mb-3 flex items-center gap-2">
                      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground">1</span>
                      <h3 id="payment-fee-step" className="font-display text-base font-semibold">Choose the configured fee</h3>
                    </div>
                    <label className="block space-y-1.5 text-xs font-medium text-muted-foreground">
                      School fee
                      <select
                        value={selectedSchoolFeeId}
                        onChange={(event) => setSelectedSchoolFeeId(event.target.value)}
                        className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                      >
                        {schoolFees.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.class_name} · {item.description} · {item.academic_year_name}
                            {item.term_name ? ` · ${item.term_name}` : ""} · {item.currency} {Number(item.amount).toFixed(2)}
                          </option>
                        ))}
                      </select>
                    </label>
                    {fee && (
                      <div className="mt-3 flex flex-wrap gap-2 text-xs">
                        <span className="rounded-full bg-secondary px-3 py-1 font-medium text-secondary-foreground">{fee.class_name}</span>
                        <span className="rounded-full bg-muted px-3 py-1 text-muted-foreground">{fee.term_name ?? fee.academic_year_name}</span>
                        <span className="rounded-full bg-primary/10 px-3 py-1 font-semibold text-primary">{fee.currency} {Number(fee.amount).toFixed(2)}</span>
                      </div>
                    )}
                  </section>

                  <section aria-labelledby="payment-learner-step" className="border-t border-border/70 pt-5">
                    <div className="mb-3 flex items-center gap-2">
                      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground">2</span>
                      <h3 id="payment-learner-step" className="font-display text-base font-semibold">Find the learner</h3>
                    </div>

                    {student ? (
                      <div className="rounded-xl border border-primary/25 bg-primary/5 p-4 ring-1 ring-primary/10 sm:p-5">
                        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                              <UserRound className="size-5" />
                            </span>
                            <div className="min-w-0">
                              <p className="truncate font-semibold">{student.first_name} {student.last_name}</p>
                              <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">{student.admission_number} · {student.class_name}</p>
                            </div>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="min-h-10 shrink-0"
                            onClick={() => {
                              setSelectedStudentId("");
                              setAmount("");
                            }}
                          >
                            Change
                          </Button>
                        </div>
                        <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-primary/15 pt-4 text-sm lg:grid-cols-4">
                          {([
                            ["Original fee", student.original_amount],
                            ["Verified paid", student.paid_amount],
                            ["Pending", student.pending_amount],
                            ["Balance due", student.balance_due],
                          ] as const).map(([label, value]) => (
                            <div key={label} className="rounded-lg bg-background/60 p-3">
                              <dt className="text-xs text-muted-foreground">{label}</dt>
                              <dd className={`mt-1 font-semibold ${label === "Balance due" ? "text-primary" : ""}`}>
                                {student.currency} {Number(value).toFixed(2)}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                    ) : (
                      <div>
                        <label className="relative block">
                          <span className="sr-only">Search learners by name, admission number, or class</span>
                          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                          <input
                            type="search"
                            value={learnerSearch}
                            onChange={(event) => setLearnerSearch(event.target.value)}
                            disabled={feeBalancesLoading || !selectedSchoolFeeId}
                            placeholder="Search name, admission number, or class"
                            className="h-11 w-full rounded-md border border-input bg-background pl-10 pr-3 text-sm text-foreground placeholder:text-muted-foreground disabled:opacity-60"
                          />
                        </label>
                        <div className="mt-3 overflow-hidden rounded-xl border border-border/80 bg-background/45">
                          {feeBalancesLoading ? (
                            <p className="px-4 py-8 text-center text-sm text-muted-foreground">Loading learner balances...</p>
                          ) : !selectedSchoolFeeId ? (
                            <p className="px-4 py-8 text-center text-sm text-muted-foreground">Choose a fee to load its learners.</p>
                          ) : feeBalances.length === 0 ? (
                            <p className="px-4 py-8 text-center text-sm text-muted-foreground">No active learners are enrolled in the selected fee’s class.</p>
                          ) : visibleLearners.length === 0 ? (
                            <p className="px-4 py-8 text-center text-sm text-muted-foreground">No learners match “{learnerSearch}”.</p>
                          ) : (
                            <div className="max-h-80 divide-y divide-border/70 overflow-y-auto overscroll-contain">
                              {visibleLearners.map((learner) => {
                                const balance = Number(learner.balance_due);
                                return (
                                  <button
                                    key={learner.student_id}
                                    type="button"
                                    onClick={() => chooseLearner(learner)}
                                    className="grid min-h-16 w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-primary/5 focus-visible:bg-primary/5 sm:px-4"
                                  >
                                    <span className="min-w-0">
                                      <span className="block truncate text-sm font-semibold">{learner.first_name} {learner.last_name}</span>
                                      <span className="mt-0.5 block truncate font-mono text-xs text-muted-foreground">{learner.admission_number} · {learner.class_name}</span>
                                    </span>
                                    <span className="text-right">
                                      <span className={`block text-sm font-semibold ${balance > 0 ? "text-foreground" : "text-secondary-foreground"}`}>
                                        {learner.currency} {balance.toFixed(2)}
                                      </span>
                                      <span className="block text-[11px] text-muted-foreground">{balance > 0 ? "Balance due" : "Fully paid"}</span>
                                    </span>
                                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </section>

                  <section aria-labelledby="payment-details-step" className="border-t border-border/70 pt-5">
                    <div className="mb-3 flex items-center gap-2">
                      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground">3</span>
                      <h3 id="payment-details-step" className="font-display text-base font-semibold">Enter payment details</h3>
                    </div>
                    {student ? (
                      <>
                        <div className="grid gap-4 sm:grid-cols-2">
                          <label className="block space-y-1.5 text-xs font-medium text-muted-foreground">
                            Amount ({student.currency})
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0.01"
                              max={student.balance_due}
                              step="0.01"
                              value={amount}
                              onChange={(event) => setAmount(event.target.value)}
                              disabled={recordingSchoolFee}
                              placeholder="0.00"
                              className="h-12 w-full rounded-md border border-input bg-background px-3 text-lg font-semibold text-foreground disabled:opacity-60"
                            />
                          </label>
                          <label className="block space-y-1.5 text-xs font-medium text-muted-foreground">
                            Payment method
                            <select
                              value={method}
                              onChange={(event) => setMethod(event.target.value)}
                              className="h-12 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                            >
                              <option value="cash">Cash</option>
                              <option value="mobile_money">Mobile money</option>
                              <option value="bank_transfer">Bank transfer</option>
                              <option value="card">Card</option>
                              <option value="other">Other</option>
                            </select>
                          </label>
                        </div>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <Button type="button" size="sm" variant="outline" className="min-h-10" onClick={() => setAmount(Number(student.balance_due).toFixed(2))}>
                            Full balance · {student.currency} {Number(student.balance_due).toFixed(2)}
                          </Button>
                          <Button type="button" size="sm" variant="outline" className="min-h-10" onClick={() => setAmount((Number(student.balance_due) / 2).toFixed(2))}>
                            Half balance
                          </Button>
                        </div>
                        <div className="mt-4 flex items-center justify-between gap-3 rounded-lg bg-muted/60 px-4 py-3 text-sm">
                          <span className="text-muted-foreground">Remaining after payment</span>
                          <span className="shrink-0 font-semibold">
                            {student.currency} {Math.max(0, Number(student.balance_due) - (Number(amount) || 0)).toFixed(2)}
                          </span>
                        </div>
                      </>
                    ) : (
                      <p className="rounded-lg border border-dashed border-border px-4 py-5 text-center text-sm text-muted-foreground">
                        Select a learner above to enter an amount and payment method.
                      </p>
                    )}
                  </section>
                </div>
              )}

              {schoolFeeError && (
                <p role="alert" className="mt-4 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                  {schoolFeeError}
                </p>
              )}
              {notice && (
                <div role="status" className="mt-4 grid gap-3 rounded-xl border border-primary/20 bg-primary/5 p-4 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                  <span className="min-w-0">{notice}</span>
                  {newReceipt && (
                    <Button size="sm" variant="outline" className="min-h-11 w-full sm:w-auto" onClick={downloadNewReceipt}>
                      <Download className="mr-2 size-4" />Download receipt PDF
                    </Button>
                  )}
                </div>
              )}
              {student && (
                <div className="sticky bottom-3 z-10 mt-5 rounded-xl border border-border/80 bg-card/90 p-2 shadow-lg backdrop-blur-xl">
                  <Button
                    className="min-h-12 w-full text-sm sm:text-base"
                    disabled={!amount || Number(amount) <= 0 || Number(amount) > Number(student.balance_due) || recordingSchoolFee}
                    onClick={() => void recordSchoolFeePayment()}
                  >
                    <ReceiptText className="mr-2 size-4" />
                    {recordingSchoolFee ? "Recording payment..." : "Record payment & issue receipt"}
                  </Button>
                </div>
              )}
            </section>
          </TabsContent>

          <TabsContent value="validation" className="mt-4">
            <section className="glass-panel overflow-hidden rounded-xl">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4 border-b border-border px-4 py-5 sm:px-5">
                <div className="min-w-0">
                  <h2 className="font-display text-xl font-bold">Payment validation</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Review each receipt independently. Recorders cannot approve their own payments.
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-highlight/20 px-3 py-1.5 text-xs font-semibold ring-1 ring-highlight/30">
                  {pendingOtherPayments.length} pending
                </span>
              </div>

              <div role="tablist" aria-label="Payment review status" className="grid grid-cols-3 gap-2 border-b border-border px-3 py-3 sm:flex sm:px-5">
                {([
                  ["pending", "Pending", pendingOtherPayments.length],
                  ["verified", "Verified", verifiedOtherPayments.length],
                  ["rejected", "Rejected", rejectedOtherPayments.length],
                ] as const).map(([tab, label, count]) => (
                  <button
                    key={tab}
                    type="button"
                    role="tab"
                    aria-selected={reviewTab === tab}
                    onClick={() => setReviewTab(tab)}
                    className={`flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium transition-colors sm:px-4 sm:text-sm ${
                      reviewTab === tab
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    <span>{label}</span>
                    <span className="font-bold">{count}</span>
                  </button>
                ))}
              </div>

              {error && (
                <p role="alert" className="mx-4 mt-4 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive sm:mx-5">
                  {error}
                </p>
              )}
              {loading ? (
                <p className="py-10 text-center text-sm text-muted-foreground">Loading review queue...</p>
              ) : visibleReviewPayments.length === 0 ? (
                <div className="px-5 py-12 text-center">
                  <CheckCircle2 className="mx-auto size-7 text-secondary-foreground" />
                  <p className="mt-3 text-sm text-muted-foreground">
                    {reviewTab === "pending" ? "No payments need verification right now." : `No ${reviewTab} payments.`}
                  </p>
                </div>
              ) : (
                <>
                  <div className="grid gap-3 p-3 sm:p-5 xl:hidden">
                    {visibleReviewPayments.map((payment) => (
                      <article key={payment.id} className="rounded-xl border border-border/80 bg-background/65 p-4 shadow-sm">
                        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                          <div className="min-w-0">
                            <h3 className="truncate font-semibold">{payment.first_name} {payment.last_name}</h3>
                            <p className="mt-1 truncate font-mono text-xs text-muted-foreground">{payment.admission_number} · {payment.class_name}</p>
                          </div>
                          <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${
                            payment.status === "verified"
                              ? "bg-secondary text-secondary-foreground"
                              : payment.status === "voided"
                                ? "bg-destructive/10 text-destructive"
                                : "bg-highlight/20 text-foreground"
                          }`}>
                            {payment.status === "voided" ? "Rejected" : payment.status}
                          </span>
                        </div>
                        <p className="mt-4 font-display text-2xl font-bold">{payment.currency} {Number(payment.amount).toFixed(2)}</p>
                        <p className="mt-1 text-sm">{payment.fee_description}</p>
                        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border/70 pt-3 text-xs">
                          <div><dt className="text-muted-foreground">Fee type</dt><dd className="mt-1 capitalize">{payment.category.replaceAll("_", " ")}</dd></div>
                          <div><dt className="text-muted-foreground">Method</dt><dd className="mt-1 capitalize">{payment.method.replaceAll("_", " ")}</dd></div>
                          <div className="col-span-2"><dt className="text-muted-foreground">Receipt</dt><dd className="mt-1 break-all font-mono">{payment.receipt_number ?? "—"}</dd></div>
                          <div className="col-span-2"><dt className="text-muted-foreground">Recorded by</dt><dd className="mt-1">{payment.recorded_by ?? "Staff account"}</dd></div>
                          {payment.reviewed_by && <div className="col-span-2"><dt className="text-muted-foreground">Reviewed by</dt><dd className="mt-1">{payment.reviewed_by} · {payment.reviewed_at ? new Date(payment.reviewed_at).toLocaleString() : ""}</dd></div>}
                        </dl>
                        {payment.rejection_reason && <p className="mt-3 rounded-md bg-destructive/5 p-3 text-xs text-destructive">{payment.rejection_reason}</p>}
                        <div className="mt-4 grid gap-2">
                          {payment.status === "pending" && (
                            <div className="grid grid-cols-2 gap-2">
                              <Button className="min-h-11" disabled={reviewingId !== ""} onClick={() => void reviewPayment(payment, "approve")}>
                                <CheckCircle2 className="mr-1.5 size-4" />{reviewingId === payment.id ? "Saving..." : "Approve"}
                              </Button>
                              <Button className="min-h-11" variant="outline" disabled={reviewingId !== ""} onClick={() => void reviewPayment(payment, "reject")}>
                                <XCircle className="mr-1.5 size-4" />Reject
                              </Button>
                            </div>
                          )}
                          <Button className="min-h-11 w-full" variant="outline" onClick={() => downloadReviewReceipt(payment)}>
                            <Download className="mr-2 size-4" />Download receipt
                          </Button>
                        </div>
                      </article>
                    ))}
                  </div>

                  <div className="hidden overflow-x-auto xl:block">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-muted/60 text-xs text-muted-foreground">
                        <tr>{["Student", "Fee", "Receipt", "Amount", "Recorded by", "Status / review", "Actions"].map((label) => <th key={label} className="px-4 py-3 font-medium">{label}</th>)}</tr>
                      </thead>
                      <tbody className="divide-y divide-border/70">
                        {visibleReviewPayments.map((payment) => (
                          <tr key={payment.id}>
                            <td className="px-4 py-3 font-medium">{payment.first_name} {payment.last_name}<p className="font-mono text-xs text-muted-foreground">{payment.admission_number} · {payment.class_name}</p></td>
                            <td className="px-4 py-3">{payment.fee_description}<p className="text-xs capitalize text-muted-foreground">{payment.category.replaceAll("_", " ")}</p></td>
                            <td className="px-4 py-3 font-mono text-xs">{payment.receipt_number ?? "—"}</td>
                            <td className="px-4 py-3 font-semibold">{payment.currency} {Number(payment.amount).toFixed(2)}<p className="text-xs font-normal capitalize text-muted-foreground">{payment.method.replaceAll("_", " ")}</p></td>
                            <td className="px-4 py-3">{payment.recorded_by ?? "Staff account"}</td>
                            <td className="px-4 py-3 capitalize">{payment.status === "voided" ? "Rejected" : payment.status}{payment.reviewed_by && <p className="text-xs text-muted-foreground">{payment.reviewed_by} · {payment.reviewed_at ? new Date(payment.reviewed_at).toLocaleString() : ""}</p>}{payment.rejection_reason && <p className="max-w-48 text-xs text-destructive">{payment.rejection_reason}</p>}</td>
                            <td className="px-4 py-3"><div className="flex flex-wrap gap-2">
                              <Button size="sm" variant="outline" onClick={() => downloadReviewReceipt(payment)}><Download className="mr-1 size-4" />Receipt</Button>
                              {payment.status === "pending" && <>
                                <Button size="sm" disabled={reviewingId !== ""} onClick={() => void reviewPayment(payment, "approve")}><CheckCircle2 className="mr-1 size-4" />{reviewingId === payment.id ? "Saving..." : "Approve"}</Button>
                                <Button size="sm" variant="outline" disabled={reviewingId !== ""} onClick={() => void reviewPayment(payment, "reject")}><XCircle className="mr-1 size-4" />Reject</Button>
                              </>}
                            </div></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </section>
          </TabsContent>

          <TabsContent value="receipts" className="mt-4">
            <section className="glass-panel overflow-hidden rounded-xl">
              <div className="grid gap-4 border-b border-border px-4 py-5 sm:px-5 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,22rem)] lg:items-center">
                <div>
                  <h2 className="font-display text-xl font-bold">Receipts & payment records</h2>
                  <p className="mt-1 text-sm text-muted-foreground">Find any recorded payment and download an eligible receipt again.</p>
                </div>
                <label className="relative block">
                  <span className="sr-only">Search receipts</span>
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="search"
                    value={receiptSearch}
                    onChange={(event) => setReceiptSearch(event.target.value)}
                    placeholder="Learner, receipt number, or fee"
                    className="h-11 w-full rounded-md border border-input bg-background pl-10 pr-3 text-sm text-foreground placeholder:text-muted-foreground"
                  />
                </label>
              </div>

              {error && <p role="alert" className="mx-4 mt-4 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive sm:mx-5">{error}</p>}
              {loading ? (
                <p className="py-10 text-center text-sm text-muted-foreground">Loading payments...</p>
              ) : payments.length === 0 ? (
                <p className="px-5 py-12 text-center text-sm text-muted-foreground">No payments have been recorded for this school yet.</p>
              ) : visiblePayments.length === 0 ? (
                <p className="px-5 py-12 text-center text-sm text-muted-foreground">No payment records match “{receiptSearch}”.</p>
              ) : (
                <>
                  <div className="grid gap-3 p-3 sm:p-5 xl:hidden">
                    {visiblePayments.map((payment) => (
                      <article key={payment.id} className="rounded-xl border border-border/80 bg-background/65 p-4 shadow-sm">
                        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                          <div className="min-w-0">
                            <p className="text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">{payment.fee_description ?? "School fee"}</p>
                            <h3 className="mt-1 truncate font-semibold">{payment.first_name} {payment.last_name}</h3>
                            <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">{payment.admission_number}{payment.class_name ? ` · ${payment.class_name}` : ""}</p>
                          </div>
                          <p className="shrink-0 font-display text-xl font-bold">{payment.currency} {Number(payment.amount).toFixed(2)}</p>
                        </div>
                        <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-border/70 pt-3 text-xs">
                          <div className="col-span-2"><dt className="text-muted-foreground">Receipt number</dt><dd className="mt-1 break-all font-mono">{payment.receipt_number ?? "—"}</dd></div>
                          <div><dt className="text-muted-foreground">Method</dt><dd className="mt-1 capitalize">{payment.method.replaceAll("_", " ")}</dd></div>
                          <div><dt className="text-muted-foreground">Status</dt><dd className="mt-1 capitalize">{payment.status}</dd></div>
                          <div className="col-span-2"><dt className="text-muted-foreground">Paid at</dt><dd className="mt-1">{new Date(payment.paid_at).toLocaleString()}</dd></div>
                        </dl>
                        {payment.category === "school_fee" && payment.status === "verified" && (
                          <Button className="mt-4 min-h-11 w-full" variant="outline" onClick={() => downloadExistingReceipt(payment)}>
                            <Download className="mr-2 size-4" />Download receipt PDF
                          </Button>
                        )}
                      </article>
                    ))}
                  </div>

                  <div className="hidden overflow-x-auto xl:block">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-muted/60 text-xs text-muted-foreground">
                        <tr>{["Student", "Fee", "Amount", "Status", "Paid at", "Receipt"].map((label) => <th key={label} className="px-5 py-3 font-medium">{label}</th>)}</tr>
                      </thead>
                      <tbody className="divide-y divide-border/70">
                        {visiblePayments.map((payment) => (
                          <tr key={payment.id}>
                            <td className="px-5 py-3 font-medium">{payment.first_name} {payment.last_name}<p className="font-mono text-xs font-normal text-muted-foreground">{payment.admission_number}</p></td>
                            <td className="px-5 py-3">{payment.fee_description ?? "—"}<p className="text-xs capitalize text-muted-foreground">{payment.category.replaceAll("_", " ")}{payment.class_name ? ` · ${payment.class_name}` : ""}</p><p className="mt-1 font-mono text-xs">{payment.receipt_number ?? "—"}</p></td>
                            <td className="px-5 py-3 font-semibold">{payment.currency} {Number(payment.amount).toFixed(2)}<p className="text-xs font-normal capitalize text-muted-foreground">{payment.method.replaceAll("_", " ")}</p></td>
                            <td className="px-5 py-3 capitalize">{payment.status}</td>
                            <td className="px-5 py-3">{new Date(payment.paid_at).toLocaleString()}</td>
                            <td className="px-5 py-3">{payment.category === "school_fee" && payment.status === "verified" ? <Button size="sm" variant="outline" onClick={() => downloadExistingReceipt(payment)}><Download className="mr-2 size-4" />Receipt</Button> : <span className="text-xs text-muted-foreground">Not available</span>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </section>
          </TabsContent>

          <TabsContent value="rules" className="mt-0">
            <SchoolFeeRules />
          </TabsContent>
        </Tabs>
      </div>
    </SchoolShell>
  );
}
