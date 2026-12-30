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
type BillSettings = {
  school_name: string;
  contact_phone: string | null;
  bill_address: string | null;
  bill_payment_details: string | null;
  bill_payment_due_date: string | null;
};
type PrintEntry = {
  id: string;
  bill_number: string;
  generated_at: string;
  total_amount_due: number | string;
  contents: BillStudent;
  fullPage: boolean;
};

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
  const { schoolName, crestUrl } = useTenantBranding();
  const [billSettings, setBillSettings] = useState<BillSettings | null>(null);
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
  const targetYear = years.find((year) => year.terms.some((term) => term.id === targetId));
  const pendingCount =
    preview?.students.filter((student) => Number(student.pending_amount) > 0).length ?? 0;
  const blockedCount = preview?.students.filter((student) => student.blocker).length ?? 0;
  const previewMissingCount =
    preview?.students.reduce((total, student) => total + student.missing_charges.length, 0) ?? 0;
  const printGroups = useMemo(() => {
    const entries: PrintEntry[] = preview
      ? preview.students.map((student) => ({
          id: student.id,
          bill_number: "Preview",
          generated_at: new Date().toISOString(),
          total_amount_due: student.total_amount_due,
          contents: student,
          fullPage:
            student.items.length > 4 ||
            student.items.some((item) => item.description.length > 45) ||
            student.student_name.length > 32 ||
            student.admission_number.length > 24 ||
            (student.target_class?.length ?? 0) > 28 ||
            (billSettings?.bill_payment_details?.length ?? 0) > 125 ||
            (billSettings?.bill_address?.length ?? 0) > 75,
        }))
      : snapshots.map((snapshot) => ({
          id: snapshot.id,
          bill_number: snapshot.bill_number,
          generated_at: snapshot.generated_at,
          total_amount_due: snapshot.total_amount_due,
          contents: snapshot.contents,
          fullPage:
            snapshot.contents.items.length > 4 ||
            snapshot.contents.items.some((item) => item.description.length > 45) ||
            snapshot.contents.student_name.length > 32 ||
            snapshot.contents.admission_number.length > 24 ||
            (snapshot.contents.target_class?.length ?? 0) > 28 ||
            (billSettings?.bill_payment_details?.length ?? 0) > 125 ||
            (billSettings?.bill_address?.length ?? 0) > 75,
        }));
    const groups: { type: "pair" | "long"; entries: PrintEntry[] }[] = [];
    for (let index = 0; index < entries.length;) {
      const current = entries[index];
      if (!current) break;
      if (current.fullPage) {
        groups.push({ type: "long", entries: [current] });
        index += 1;
      } else {
        const pair: PrintEntry[] = [current];
        const next = entries[index + 1];
        if (next && !next.fullPage) pair.push(next);
        groups.push({ type: "pair", entries: pair });
        index += pair.length;
      }
    }
    return groups;
  }, [billSettings, preview, snapshots]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [periods, classResult, status, settings] = await Promise.all([
        schoolApi<{ academic_years: AcademicYear[] }>("/api/school/academic-periods"),
        schoolApi<{ classes: SchoolClass[] }>("/api/school/classes"),
        schoolApi<{ enabled?: boolean; term_id?: string; missing_charges?: MissingCharge[] }>(
          "/api/school/term-charges/status",
        ),
        schoolApi<{ settings: BillSettings | null }>("/api/school/term-bill-settings"),
      ]);
      setYears(periods.academic_years);
      setClasses(classResult.classes);
      setEnabled(status.enabled !== false);
      setMissingCharges(status.missing_charges ?? []);
      setBillSettings(settings.settings);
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
          <Button
            variant="outline"
            onClick={() => window.print()}
            disabled={!snapshots.length && !preview?.students.length}
          >
            <Printer className="mr-2 size-4" /> Print {preview ? "preview" : "saved"} bills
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
      {printGroups.length > 0 && (
        <section id="term-bill-print" aria-label="Printable term bills">
          {printGroups.map((group, groupIndex) => (
            <div
              className={group.type === "pair" ? "term-bill-sheet" : "term-bill-long-sheet"}
              key={`${group.type}-${groupIndex}`}
            >
              {group.entries.map((bill) => (
                <article
                  className={`term-bill ${group.type === "pair" ? "term-bill-a5" : "term-bill-long"}`}
                  key={bill.id}
                >
                  <header className="term-bill-heading">
                    {crestUrl && <img src={crestUrl} alt="" className="term-bill-crest" />}
                    <div>
                      <h1>{billSettings?.school_name || schoolName}</h1>
                      {billSettings?.bill_address && <p>{billSettings.bill_address}</p>}
                      {billSettings?.contact_phone && <p>Phone: {billSettings.contact_phone}</p>}
                      <p>School Fee Bill</p>
                    </div>
                  </header>
                  <hr />
                  <h2>
                    BILL FOR {targetTerm?.name?.toUpperCase() ?? "NEXT TERM"},{" "}
                    {targetYear?.name ?? ""}
                  </h2>
                  <dl className="term-bill-student">
                    <div>
                      <dt>Student</dt>
                      <dd>{bill.contents.student_name}</dd>
                    </div>
                    <div>
                      <dt>Class</dt>
                      <dd>{bill.contents.target_class ?? "—"}</dd>
                    </div>
                    <div>
                      <dt>ID</dt>
                      <dd>{bill.contents.admission_number}</dd>
                    </div>
                    <div>
                      <dt>Bill no.</dt>
                      <dd>{bill.bill_number}</dd>
                    </div>
                    <div>
                      <dt>Date</dt>
                      <dd>{new Date(bill.generated_at).toLocaleDateString("en-GB")}</dd>
                    </div>
                  </dl>
                  <table className="term-bill-items">
                    <thead>
                      <tr>
                        <th>Item</th>
                        <th>Amount (GH₵)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bill.contents.items?.map((item, index) => (
                        <tr key={`${item.kind}-${index}`}>
                          <td>{item.description}</td>
                          <td>
                            {Number(item.amount).toLocaleString("en-GH", {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <th>TOTAL TO PAY</th>
                        <th>{money(bill.total_amount_due)}</th>
                      </tr>
                    </tfoot>
                  </table>
                  <div className="term-bill-footer">
                    {billSettings?.bill_payment_due_date && (
                      <p>
                        Payment due:{" "}
                        {new Date(
                          `${billSettings.bill_payment_due_date}T00:00:00`,
                        ).toLocaleDateString("en-GB")}
                      </p>
                    )}
                    {billSettings?.bill_payment_details && (
                      <p className="term-bill-payment">
                        Payment details: {billSettings.bill_payment_details}
                      </p>
                    )}
                    <p>Next term begins: {targetTerm?.starts_on ?? "To be announced"}</p>
                    <div className="term-bill-signatures">
                      <span>Head teacher: ____________________</span>
                      <span>Stamp: ____________________</span>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ))}
        </section>
      )}
      <style>{`#term-bill-print { display: none; }
      @media print {
        @page { size: A4 portrait; margin: 10mm; }
        @page term-bill-pair { size: A4 landscape; margin: 5mm; }
        body * { visibility: hidden !important; }
        #term-bill-print, #term-bill-print * { visibility: visible !important; }
        #term-bill-print {
          display: block !important;
          position: absolute !important;
          inset: 0 auto auto 0 !important;
          width: 100% !important;
          padding: 0 !important;
          color: #111 !important;
          background: white !important;
          font: 10pt/1.35 Arial, sans-serif !important;
        }
        .term-bill-sheet { page: term-bill-pair; position: relative; display: grid; grid-template-columns: 1fr 1fr; gap: 0; height: 200mm; break-after: page; page-break-after: always; }
        .term-bill-sheet::after { content: ""; position: absolute; top: 0; bottom: 0; left: 50%; border-left: 1px dashed #555; }
        .term-bill-a5 { box-sizing: border-box; height: 200mm; padding: 4mm 6mm; break-inside: avoid; overflow-wrap: anywhere; }
        .term-bill-long-sheet { break-after: page; page-break-after: always; }
        .term-bill-long { page: auto; }
        .term-bill-heading { display: flex; align-items: center; gap: 8px; }
        .term-bill-crest { width: 42px; height: 42px; object-fit: contain; }
        .term-bill-heading h1 { margin: 0; font-size: 14pt; }
        .term-bill-heading p { margin: 1px 0 0; }
        .term-bill h2 { margin: 10px 0; text-align: center; font-size: 11pt; }
        .term-bill-student { display: grid; grid-template-columns: 2fr 1fr; gap: 3px 8px; margin: 9px 0; }
        .term-bill-student div { display: flex; gap: 6px; }
        .term-bill-student dt { font-weight: 700; }
        .term-bill-student dd { margin: 0; }
        .term-bill-items { width: 100%; border-collapse: collapse; margin-top: 8px; }
        .term-bill-items th, .term-bill-items td { padding: 4px 3px; border-bottom: 1px solid #999; text-align: left; }
        .term-bill-items th:last-child, .term-bill-items td:last-child { text-align: right; }
        .term-bill-items tr { break-inside: avoid; page-break-inside: avoid; }
        .term-bill-items tfoot th { border-top: 2px solid #222; font-size: 10pt; }
        .term-bill-footer { margin-top: 12px; }
        .term-bill-footer p { margin: 4px 0; }
        .term-bill-payment { white-space: pre-line; }
        .term-bill-signatures { display: flex; justify-content: space-between; margin-top: 20px; }
        .term-bill-long .term-bill-items th, .term-bill-long .term-bill-items td { padding: 8px 4px; }
        .term-bill-long .term-bill-footer { margin-top: 28px; }
        .term-bill-long .term-bill-signatures { margin-top: 42px; }
      }`}</style>
    </SchoolShell>
  );
}
