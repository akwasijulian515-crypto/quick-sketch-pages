import { createFileRoute } from "@tanstack/react-router";
import { AlertTriangle, Printer, RefreshCw, ReceiptText } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { fetchWithNeonAuth } from "../auth/client";
import { Button } from "@/components/ui/button";
import { SchoolShell } from "@/components/school-shell";
import { useTenantBranding } from "@/components/tenant-branding-provider";

export const Route = createFileRoute("/term-billing")({
  head: () => ({
    meta: [
      { title: "Term Bills — Klasora" },
      { name: "description", content: "Preview, generate, and print next-term student bills." },
    ],
  }),
  component: TermBillingPage,
});

type Term = {
  id: string;
  name: string;
  starts_on: string;
  ends_on: string;
  is_current: boolean;
};
type AcademicYear = { id: string; name: string; terms: Term[] };
type SchoolClass = { id: string; name: string; academic_year_id: string };
type BillItem = { kind: string; description: string; amount: number | string };
type BillStudent = {
  id: string;
  student_name: string;
  admission_number: string;
  target_class: string | null;
  balance: number | string;
  pending_amount: number | string;
  blocker: string | null;
  items: BillItem[];
  missing_charges: unknown[];
  total_amount_due: number | string;
  remaining_credit: number | string;
};
type Preview = {
  students: BillStudent[];
  fingerprint: string;
  source_term_id: string;
  target_term_id: string;
};
type Snapshot = {
  id: string;
  bill_number: string;
  generated_at: string;
  total_amount_due: number | string;
  remaining_credit: number | string;
  contents: BillStudent;
  student_id: string;
};
type MissingCharge = { student_name?: string; description?: string; amount?: number | string };

async function schoolApi<T>(path: string, init?: RequestInit): Promise<T> {
  const url = new URL(path, window.location.origin);
  const tenant =
    new URLSearchParams(window.location.search).get("tenant") ??
    sessionStorage.getItem("hg-school");
  if (tenant) url.searchParams.set("tenant", tenant);
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  const response = await fetchWithNeonAuth(`${url.pathname}${url.search}`, { ...init, headers });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      payload &&
      typeof payload === "object" &&
      "error" in payload &&
      typeof payload.error === "string"
        ? payload.error
        : "The request failed";
    throw new Error(message);
  }
  return payload as T;
}

const money = (value: number | string) =>
  `GH₵${Number(value).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function TermBillingPage() {
  const { schoolName } = useTenantBranding();
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [sourceId, setSourceId] = useState("");
  const [targetId, setTargetId] = useState("");
  const [classId, setClassId] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [missingCharges, setMissingCharges] = useState<MissingCharge[]>([]);
  const [acknowledgePending, setAcknowledgePending] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const terms = useMemo(() => years.flatMap((year) => year.terms), [years]);
  const sourceTerm = terms.find((term) => term.id === sourceId);
  const targetTerm = terms.find((term) => term.id === targetId);
  const pendingCount =
    preview?.students.filter((student) => Number(student.pending_amount) > 0).length ?? 0;
  const blockedCount = preview?.students.filter((student) => student.blocker).length ?? 0;
  const previewMissingCount =
    preview?.students.reduce((total, student) => total + student.missing_charges.length, 0) ?? 0;

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [periods, classResult, status] = await Promise.all([
        schoolApi<{ academic_years: AcademicYear[] }>("/api/school/academic-periods"),
        schoolApi<{ classes: SchoolClass[] }>("/api/school/classes"),
        schoolApi<{ enabled?: boolean; term_id?: string; missing_charges?: MissingCharge[] }>(
          "/api/school/term-charges/status",
        ),
      ]);
      setYears(periods.academic_years);
      setClasses(classResult.classes);
      setEnabled(status.enabled !== false);
      setMissingCharges(status.missing_charges ?? []);
      if (!sourceId) {
        const allTerms = periods.academic_years.flatMap((year) => year.terms);
        const active = allTerms.find((term) => term.is_current) ?? allTerms[0];
        const next =
          active &&
          allTerms
            .filter((term) => term.starts_on > active.starts_on)
            .sort((a, b) => a.starts_on.localeCompare(b.starts_on))[0];
        if (active) setSourceId(active.id);
        if (next) setTargetId(next.id);
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load billing data");
    } finally {
      setLoading(false);
    }
  }, [sourceId]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadSnapshots = useCallback(async () => {
    if (!targetId) return;
    const query = new URLSearchParams({ target_term_id: targetId });
    if (classId) query.set("class_id", classId);
    const result = await schoolApi<{ snapshots: Snapshot[] }>(
      `/api/school/term-bill-snapshots?${query.toString()}`,
    );
    setSnapshots(result.snapshots);
  }, [classId, targetId]);

  useEffect(() => {
    if (enabled && targetId) {
      void loadSnapshots().catch((snapshotError: unknown) => {
        setError(
          snapshotError instanceof Error ? snapshotError.message : "Could not load saved bills",
        );
      });
    }
  }, [enabled, loadSnapshots, targetId]);

  async function runPreview() {
    if (!sourceId || !targetId) {
      setError("Choose the current term and the following term first.");
      return;
    }
    setWorking(true);
    setError("");
    setNotice("");
    setAcknowledgePending(false);
    try {
      const result = await schoolApi<{ preview: Preview }>(
        "/api/school/term-bill-snapshots/preview",
        {
          method: "POST",
          body: JSON.stringify({
            source_term_id: sourceId,
            target_term_id: targetId,
            ...(classId ? { class_id: classId } : {}),
          }),
        },
      );
      setPreview(result.preview);
      await loadSnapshots();
    } catch (previewError) {
      setError(previewError instanceof Error ? previewError.message : "Could not preview bills");
      setPreview(null);
    } finally {
      setWorking(false);
    }
  }

  async function startCharges() {
    if (!sourceId) return;
    setWorking(true);
    setError("");
    setNotice("");
    try {
      await schoolApi("/api/school/term-charges/start", {
        method: "POST",
        body: JSON.stringify({ term_id: sourceId }),
      });
      await load();
      setNotice("Current-term charges recorded. Refresh the bill preview to continue.");
      setPreview(null);
    } catch (chargeError) {
      setError(
        chargeError instanceof Error ? chargeError.message : "Could not record term charges",
      );
    } finally {
      setWorking(false);
    }
  }

  async function generateBills() {
    if (!preview) return;
    setWorking(true);
    setError("");
    setNotice("");
    try {
      await schoolApi("/api/school/term-bill-snapshots/generate", {
        method: "POST",
        body: JSON.stringify({
          source_term_id: sourceId,
          target_term_id: targetId,
          fingerprint: preview.fingerprint,
          acknowledge_pending: acknowledgePending,
          ...(classId ? { class_id: classId } : {}),
        }),
      });
      await loadSnapshots();
      setNotice("Bills saved. You can print them below.");
    } catch (generateError) {
      setError(generateError instanceof Error ? generateError.message : "Could not generate bills");
    } finally {
      setWorking(false);
    }
  }

  return (
    <SchoolShell title="Term billing">
      <div className="mx-auto max-w-6xl rise">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="mb-3 grid size-10 place-items-center rounded-md bg-secondary text-secondary-foreground ring-1 ring-border">
              <ReceiptText className="size-5" />
            </div>
            <h1 className="font-display text-3xl font-bold">Term Billing</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Preview next-term fees, arrears, and credit for {schoolName}.
            </p>
          </div>
          <Button variant="outline" onClick={() => window.print()} disabled={!snapshots.length}>
            <Printer className="mr-2 size-4" /> Print saved bills
          </Button>
        </div>

        {error && (
          <p
            role="alert"
            className="mb-4 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm"
          >
            {error}
          </p>
        )}
        {notice && (
          <p
            role="status"
            className="mb-4 rounded-md border border-emerald-600/30 bg-emerald-50 p-3 text-sm text-emerald-900"
          >
            {notice}
          </p>
        )}
        {!enabled && (
          <div
            role="alert"
            className="mb-4 rounded-md border border-amber-500/40 bg-amber-50 p-4 text-sm text-amber-950"
          >
            Term Billing is not enabled for this deployment. The API reports it as awaiting
            activation; ask your administrator to check the billing feature flag.
          </div>
        )}

        <section className="glass-panel rounded-lg p-5 print:hidden">
          <h2 className="font-display text-lg font-bold">Build next-term bills</h2>
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <label className="text-sm font-medium">
              Current term
              <select
                className="input mt-1 block w-full"
                value={sourceId}
                onChange={(event) => {
                  setSourceId(event.target.value);
                  setPreview(null);
                }}
              >
                <option value="">Choose current term</option>
                {years.flatMap((year) =>
                  year.terms.map((term) => (
                    <option key={term.id} value={term.id}>
                      {year.name} · {term.name}
                      {term.is_current ? " (active)" : ""}
                    </option>
                  )),
                )}
              </select>
            </label>
            <label className="text-sm font-medium">
              Bill for
              <select
                className="input mt-1 block w-full"
                value={targetId}
                onChange={(event) => {
                  setTargetId(event.target.value);
                  setPreview(null);
                }}
              >
                <option value="">Choose next term</option>
                {years.flatMap((year) =>
                  year.terms.map((term) => (
                    <option key={term.id} value={term.id}>
                      {year.name} · {term.name}
                    </option>
                  )),
                )}
              </select>
            </label>
            <label className="text-sm font-medium">
              Class (optional)
              <select
                className="input mt-1 block w-full"
                value={classId}
                onChange={(event) => {
                  setClassId(event.target.value);
                  setPreview(null);
                }}
              >
                <option value="">All eligible classes</option>
                {classes
                  .filter(
                    (schoolClass) =>
                      !targetTerm ||
                      schoolClass.academic_year_id ===
                        years.find((year) => year.terms.some((term) => term.id === targetTerm.id))
                          ?.id,
                  )
                  .map((schoolClass) => (
                    <option key={schoolClass.id} value={schoolClass.id}>
                      {schoolClass.name}
                    </option>
                  ))}
              </select>
            </label>
          </div>
          {sourceTerm && targetTerm && targetTerm.starts_on <= sourceTerm.starts_on && (
            <p className="mt-3 text-sm text-destructive">
              Select a term that starts after the current term.
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              onClick={() => void runPreview()}
              disabled={
                loading ||
                working ||
                !enabled ||
                !sourceId ||
                !targetId ||
                (targetTerm?.starts_on ?? "") <= (sourceTerm?.starts_on ?? "")
              }
            >
              {working ? "Working..." : "Preview bills"}
            </Button>
            <Button variant="outline" onClick={() => void load()} disabled={loading || working}>
              <RefreshCw className="mr-2 size-4" /> Refresh
            </Button>
          </div>
        </section>

        {missingCharges.length > 0 && (
          <section
            role="alert"
            className="mt-4 rounded-lg border border-amber-500/50 bg-amber-50 p-4 text-amber-950 print:hidden"
          >
            <h2 className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="size-5" /> Current-term charges are missing
            </h2>
            <p className="mt-1 text-sm">
              Bills are blocked until charges are recorded for the active term. Recording charges
              uses the current fee rules once; it does not generate bills.
            </p>
            <ul className="mt-2 max-h-36 list-inside list-disc overflow-auto text-sm">
              {missingCharges.slice(0, 12).map((item, index) => (
                <li key={`${item.student_name ?? "student"}-${index}`}>
                  {item.student_name ?? "Student"}
                  {item.description ? ` · ${item.description}` : ""}
                  {item.amount != null ? ` · ${money(item.amount)}` : ""}
                </li>
              ))}
              {missingCharges.length > 12 && (
                <li>And {missingCharges.length - 12} more missing charges</li>
              )}
            </ul>
            <Button
              className="mt-3"
              onClick={() => void startCharges()}
              disabled={working || !enabled || !sourceId}
            >
              Record current-term charges
            </Button>
          </section>
        )}

        {preview && (
          <section className="mt-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 print:hidden">
              <div>
                <h2 className="font-display text-xl font-bold">
                  Preview · {preview.students.length} students
                </h2>
                <p className="text-sm text-muted-foreground">
                  Preview is not saved until you generate the bills.
                </p>
              </div>
              <Button
                onClick={() => void generateBills()}
                disabled={
                  working ||
                  !enabled ||
                  blockedCount > 0 ||
                  previewMissingCount > 0 ||
                  (pendingCount > 0 && !acknowledgePending)
                }
              >
                Generate saved bills
              </Button>
            </div>
            {previewMissingCount > 0 && (
              <div
                role="alert"
                className="mb-3 rounded-md border border-amber-500/50 bg-amber-50 p-3 text-sm text-amber-950"
              >
                Generation is blocked: {previewMissingCount} missing current-term charge record(s).
                Record current-term charges, then refresh this preview.
              </div>
            )}
            {blockedCount > 0 && (
              <div
                role="alert"
                className="mb-3 rounded-md border border-destructive/40 p-3 text-sm"
              >
                {blockedCount} student(s) need attention before bills can be generated (for example,
                an approved promotion class or supported currency).
              </div>
            )}
            {pendingCount > 0 && (
              <label className="mb-3 flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-50 p-3 text-sm text-amber-950 print:hidden">
                <input
                  type="checkbox"
                  checked={acknowledgePending}
                  onChange={(event) => setAcknowledgePending(event.target.checked)}
                />
                {pendingCount} student(s) have pending payments. They are not deducted from
                balances; acknowledge to continue.
              </label>
            )}
            <div className="grid gap-3 lg:grid-cols-2">
              {preview.students.map((student) => (
                <article
                  key={student.id}
                  className="bill-card rounded-lg border border-border bg-card p-4"
                >
                  <div className="flex justify-between gap-3">
                    <div>
                      <h3 className="font-semibold">{student.student_name}</h3>
                      <p className="text-xs text-muted-foreground">
                        {student.admission_number} · {student.target_class ?? "Class not set"}
                      </p>
                    </div>
                    <strong>{money(student.total_amount_due)}</strong>
                  </div>
                  {student.blocker && (
                    <p className="mt-2 text-sm text-destructive">{student.blocker}</p>
                  )}
                  <ul className="mt-3 divide-y divide-border text-sm">
                    {student.items.map((item, index) => (
                      <li
                        key={`${item.kind}-${index}`}
                        className="flex justify-between gap-3 py-1.5"
                      >
                        <span>{item.description}</span>
                        <span className="whitespace-nowrap">{money(item.amount)}</span>
                      </li>
                    ))}
                  </ul>
                  {Number(student.pending_amount) > 0 && (
                    <p className="mt-2 text-xs text-amber-800">
                      Pending payments excluded: {money(student.pending_amount)}
                    </p>
                  )}
                  {Number(student.remaining_credit) > 0 && (
                    <p className="mt-1 text-xs text-emerald-800">
                      Credit remaining: {money(student.remaining_credit)}
                    </p>
                  )}
                </article>
              ))}
            </div>
          </section>
        )}

        {snapshots.length > 0 && (
          <section className="mt-6">
            <h2 className="mb-3 font-display text-xl font-bold print:hidden">
              Saved bills · {targetTerm?.name ?? "selected term"}
            </h2>
            <div className="grid gap-3 lg:grid-cols-2">
              {snapshots.map((snapshot) => {
                const bill = snapshot.contents;
                return (
                  <article
                    key={snapshot.id}
                    className="bill-card rounded-lg border border-border bg-card p-4"
                  >
                    <div className="flex justify-between gap-3">
                      <div>
                        <h3 className="font-semibold">{bill.student_name}</h3>
                        <p className="text-xs text-muted-foreground">
                          {snapshot.bill_number} · {bill.admission_number} · {bill.target_class}
                        </p>
                      </div>
                      <strong>{money(snapshot.total_amount_due)}</strong>
                    </div>
                    <ul className="mt-3 divide-y divide-border text-sm">
                      {bill.items?.map((item, index) => (
                        <li
                          key={`${item.kind}-${index}`}
                          className="flex justify-between gap-3 py-1.5"
                        >
                          <span>{item.description}</span>
                          <span className="whitespace-nowrap">{money(item.amount)}</span>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-3 text-xs text-muted-foreground">
                      Generated {new Date(snapshot.generated_at).toLocaleString()}
                    </p>
                  </article>
                );
              })}
            </div>
          </section>
        )}
      </div>
      <style>{`@media print {
        @page { size: A4; margin: 14mm; }
        body { background: white !important; color: black !important; }
        aside, header, nav, button, .print\\\\:hidden { display: none !important; }
        main { display: block !important; overflow: visible !important; }
        .bill-card { break-inside: avoid; border: 1px solid #999 !important; color: black !important; box-shadow: none !important; }
      }`}</style>
    </SchoolShell>
  );
}
