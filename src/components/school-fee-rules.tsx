import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

import { getNeonAccessToken, getNeonSessionCredential } from "../auth/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type SchoolClass = { id: string; name: string };
type AcademicYear = {
  id: string;
  name: string;
  is_current: boolean;
  terms: { id: string; name: string }[];
};
type FeeRule = {
  id: string;
  class_id: string;
  class_name: string;
  academic_year_id: string;
  academic_year_name: string;
  term_id: string | null;
  term_name: string | null;
  fee_type: "daily" | "daily_feeding" | "tuition" | "pta" | "exam" | "other";
  description: string;
  amount: number | string;
  currency: string;
  include_in_bill: boolean;
  billing_target: "all" | "returning_only" | "new_admissions_only";
  is_active: boolean;
};

async function schoolApi<T>(path: string, init?: RequestInit): Promise<T> {
  const token = await getNeonAccessToken();
  const url = new URL(path, window.location.origin);
  const tenant =
    new URLSearchParams(window.location.search).get("tenant") ??
    sessionStorage.getItem("hg-school");
  if (tenant && !url.searchParams.has("tenant")) url.searchParams.set("tenant", tenant);
  const requestWithToken = (credential: string) => {
    const headers = new Headers(init?.headers);
    headers.set("authorization", `******`);
    if (init?.body && !headers.has("content-type")) headers.set("content-type", "application/json");
    return fetch(`${url.pathname}${url.search}`, { ...init, headers });
  };
  let response = await requestWithToken(token);
  if (response.status === 401) {
    const sessionCredential = await getNeonSessionCredential();
    if (sessionCredential !== token) response = await requestWithToken(sessionCredential);
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      payload &&
      typeof payload === "object" &&
      "error" in payload &&
      typeof payload.error === "string"
        ? payload.error
        : "The school request failed";
    throw new Error(message);
  }
  return payload as T;
}

export function SchoolFeeRules() {
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [fees, setFees] = useState<FeeRule[]>([]);
  const [classId, setClassId] = useState("");
  const [yearId, setYearId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingRule, setEditingRule] = useState<FeeRule | null>(null);
  const [dailyFeeSplitEnabled, setDailyFeeSplitEnabled] = useState(false);
  const [error, setError] = useState("");
  const selectedYear =
    years.find((year) => year.id === yearId) ?? years.find((year) => year.is_current) ?? years[0];
  const terms = useMemo(() => selectedYear?.terms ?? [], [selectedYear]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [classResult, yearResult, feeResult, workflowResult] = await Promise.all([
        schoolApi<{ classes: SchoolClass[] }>("/api/school/classes"),
        schoolApi<{ academic_years: AcademicYear[] }>("/api/school/academic-periods"),
        schoolApi<{ fees: FeeRule[] }>("/api/school/fees"),
        schoolApi<{ daily_fee_split_enabled: boolean }>("/api/school/workflow-settings"),
      ]);
      setClasses(classResult.classes);
      setYears(yearResult.academic_years);
      setFees(feeResult.fees);
      setDailyFeeSplitEnabled(workflowResult.daily_fee_split_enabled);
      if (classResult.classes[0]) setClassId((current) => current || classResult.classes[0]!.id);
      const currentYear =
        yearResult.academic_years.find((year) => year.is_current) ?? yearResult.academic_years[0];
      if (currentYear) setYearId((current) => current || currentYear.id);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load fee rules");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const refreshWorkflowSettings = () => void load();
    window.addEventListener("school-workflow-settings-updated", refreshWorkflowSettings);
    return () =>
      window.removeEventListener("school-workflow-settings-updated", refreshWorkflowSettings);
  }, [load]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      await schoolApi(
        editingRule ? `/api/school/fees/${encodeURIComponent(editingRule.id)}` : "/api/school/fees",
        {
          method: editingRule ? "PATCH" : "POST",
          body: JSON.stringify({
            class_id: classId,
            academic_year_id: yearId || selectedYear?.id,
            term_id: ["daily", "daily_feeding"].includes(String(form.get("fee_type")))
              ? null
              : form.get("term_id") || null,
            fee_type: form.get("fee_type"),
            description: form.get("description"),
            amount: Number(form.get("amount")),
            currency: form.get("currency"),
            include_in_bill: form.get("include_in_bill") === "on",
            billing_target: form.get("billing_target") || "all",
          }),
        },
      );
      await load();
      setEditingRule(null);
      formElement.reset();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save fee rule");
    } finally {
      setSaving(false);
    }
  }

  async function setRuleActive(fee: FeeRule, active: boolean) {
    if (
      !active &&
      !window.confirm(
        `Delete the ${fee.description} fee rule? Existing receipts and balances will be preserved.`,
      )
    ) {
      return;
    }
    setSaving(true);
    setError("");
    try {
      await schoolApi(`/api/school/fees/${encodeURIComponent(fee.id)}`, {
        method: active ? "PATCH" : "DELETE",
        ...(active
          ? {
              body: JSON.stringify({
                class_id: fee.class_id,
                academic_year_id: fee.academic_year_id,
                term_id: fee.term_id,
                fee_type: fee.fee_type,
                description: fee.description,
                amount: Number(fee.amount),
                currency: fee.currency,
                include_in_bill: fee.include_in_bill,
                billing_target: fee.billing_target,
              }),
            }
          : {}),
      });
      if (editingRule?.id === fee.id) setEditingRule(null);
      await load();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Could not update fee rule");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="glass-panel mt-4 rounded-lg p-5">
      <div>
        <h2 className="font-display text-xl font-bold">Class fee rules</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Set a class rate for daily collections or a fee for an academic term.
        </p>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        {dailyFeeSplitEnabled
          ? "Daily is the required studies fee. Add a Daily feeding rule for optional feeding collections."
          : "With daily-fee splitting off, Daily and Daily feeding rules are collected together as one Daily fee."}
      </p>
      {error && (
        <p
          role="alert"
          className="mt-4 rounded-md border border-destructive/30 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      )}
      {loading ? (
        <p className="py-6 text-sm text-muted-foreground">Loading fee rules...</p>
      ) : (
        <>
          <form
            key={editingRule?.id ?? "new-fee-rule"}
            onSubmit={(event) => void save(event)}
            className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <h3 className="font-display text-base font-semibold sm:col-span-2 lg:col-span-4">
              {editingRule ? `Edit fee rule · ${editingRule.description}` : "Add fee rule"}
            </h3>
            <label className="space-y-1 text-xs font-medium text-muted-foreground">
              Class
              <select
                required
                value={classId}
                onChange={(event) => setClassId(event.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="">Select class</option>
                {classes.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs font-medium text-muted-foreground">
              Academic year
              <select
                required
                value={yearId || selectedYear?.id || ""}
                onChange={(event) => setYearId(event.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="">Select year</option>
                {years.map((year) => (
                  <option key={year.id} value={year.id}>
                    {year.name}
                    {year.is_current ? " (Current)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs font-medium text-muted-foreground">
              Fee type
              <select
                name="fee_type"
                defaultValue={editingRule?.fee_type ?? "daily"}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="daily">
                  {dailyFeeSplitEnabled ? "Daily studies (required)" : "Daily"}
                </option>
                {dailyFeeSplitEnabled && (
                  <option value="daily_feeding">Daily feeding (optional)</option>
                )}
                <option value="tuition">Tuition</option>
                <option value="pta">PTA</option>
                <option value="exam">Exam</option>
                <option value="other">Other</option>
              </select>
            </label>
            <label className="space-y-1 text-xs font-medium text-muted-foreground">
              Term (optional)
              <select
                name="term_id"
                defaultValue={editingRule?.term_id ?? ""}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="">Whole academic year</option>
                {terms.map((term) => (
                  <option key={term.id} value={term.id}>
                    {term.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs font-medium text-muted-foreground">
              Description
              <Input
                name="description"
                required
                minLength={2}
                maxLength={160}
                defaultValue={editingRule?.description ?? ""}
                placeholder="e.g. Daily feeding fee"
              />
            </label>
            <label className="space-y-1 text-xs font-medium text-muted-foreground">
              Amount
              <Input
                name="amount"
                required
                type="number"
                min="0"
                max="99999999.99"
                step="0.01"
                defaultValue={editingRule?.amount ?? ""}
                placeholder="0.00"
              />
            </label>
            <label className="space-y-1 text-xs font-medium text-muted-foreground">
              Currency
              <Input
                name="currency"
                required
                minLength={3}
                maxLength={3}
                defaultValue={editingRule?.currency ?? "GHS"}
              />
            </label>
            <label className="space-y-1 text-xs font-medium text-muted-foreground">
              Applies to
              <select
                name="billing_target"
                defaultValue={editingRule?.billing_target ?? "all"}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="all">All enrolled learners</option>
                <option value="returning_only">Returning learners</option>
                <option value="new_admissions_only">New admissions</option>
              </select>
            </label>
            <label className="flex items-center gap-2 self-end rounded-md border border-border px-3 py-2 text-sm text-foreground">
              <input
                name="include_in_bill"
                type="checkbox"
                defaultChecked={editingRule?.include_in_bill ?? true}
                className="size-4 accent-primary"
              />
              Include in generated term bills
            </label>
            <div className="flex items-end gap-2">
              <Button type="submit" disabled={saving || !classId || !selectedYear}>
                {saving ? "Saving..." : editingRule ? "Update fee rule" : "Save fee rule"}
              </Button>
              {editingRule && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving}
                  onClick={() => setEditingRule(null)}
                >
                  Cancel
                </Button>
              )}
            </div>
          </form>
          {fees.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No fee rules have been set up yet.
            </p>
          ) : (
            <div className="mt-5 overflow-x-auto">
              <table className="staff-mobile-list w-full min-w-[780px] text-left text-sm">
                <thead className="border-b text-xs text-muted-foreground">
                  <tr>
                    {["Class", "Fee", "Billing target", "Period", "Amount", "Actions"].map((label) => (
                      <th key={label} className="px-3 py-2 font-medium">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {fees.map((fee) => (
                    <tr key={fee.id}>
                      <td className="px-3 py-3 font-medium">{fee.class_name}</td>
                      <td className="px-3 py-3">
                        {fee.description}
                        <p className="text-xs text-muted-foreground">
                          {fee.fee_type === "daily"
                            ? dailyFeeSplitEnabled
                              ? "Required studies"
                              : "Daily"
                            : fee.fee_type === "daily_feeding"
                              ? "Optional feeding"
                              : fee.fee_type.replaceAll("_", " ")}
                        </p>
                      </td>
                      <td className="px-3 py-3 text-xs">
                        {fee.billing_target === "new_admissions_only"
                          ? "New admissions"
                          : fee.billing_target === "returning_only"
                            ? "Returning learners"
                            : "All learners"}
                        {!fee.include_in_bill && (
                          <p className="text-muted-foreground">Excluded from bills</p>
                        )}
                      </td>
                      <td className="px-3 py-3">{fee.term_name ?? fee.academic_year_name}</td>
                      <td className="px-3 py-3">
                        {fee.currency} {Number(fee.amount).toFixed(2)}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={saving}
                            onClick={() => {
                              setEditingRule(fee);
                              setClassId(fee.class_id);
                              setYearId(fee.academic_year_id);
                            }}
                          >
                            Edit
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={saving}
                            onClick={() => void setRuleActive(fee, !fee.is_active)}
                          >
                            {fee.is_active ? "Delete" : "Restore"}
                          </Button>
                        </div>
                        {!fee.is_active && (
                          <p className="mt-1 text-xs text-muted-foreground">Inactive</p>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
