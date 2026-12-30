import { Link, createFileRoute } from "@tanstack/react-router";
import {
  BookOpen,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Link2,
  Plus,
  Settings2,
  ShieldCheck,
  Trash2,
  UsersRound,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";

import { fetchWithNeonAuth } from "../auth/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SchoolShell } from "@/components/school-shell";
import { Switch } from "@/components/ui/switch";
import { SchoolFeeRules } from "@/components/school-fee-rules";
import { SchoolPromotionReview } from "@/components/school-promotion-review";
import { PortalAccountSetup } from "@/components/portal-account-setup";
import { ReportDesignPicker } from "@/components/report-design-picker";
import { ReportCustomizationSettingsPanel } from "@/components/report-customization-settings";

export const Route = createFileRoute("/school-admin")({
  head: () => ({
    meta: [
      { title: "School Admin — Klasora" },
      {
        name: "description",
        content: "Manage school records, portal access, and terminal reports.",
      },
      { property: "og:title", content: "School Administration — Klasora" },
      { property: "og:description", content: "Manage your school's classes, accounts, and academic settings." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): { section?: AdminSection } =>
    isAdminSection(search["section"]) ? { section: search["section"] } : {},
  component: SchoolAdminPage,
});

const adminSections = ["profile", "accounts", "fees", "calendar", "promotions", "reports"] as const;
export type AdminSection = (typeof adminSections)[number];
function isAdminSection(value: unknown): value is AdminSection {
  return typeof value === "string" && (adminSections as readonly string[]).includes(value);
}
const sectionCopy: Record<AdminSection, { title: string; note: string }> = {
  profile: { title: "School profile", note: "Your school's name, badge, brand colour, and official contacts." },
  accounts: { title: "Accounts & access", note: "Create staff, parent, and student sign-ins and share activation links." },
  fees: { title: "Fee structures", note: "Set term fees, daily fee amounts, and how fees are collected." },
  calendar: { title: "School holidays", note: "Mark public holidays and breaks so registers skip them." },
  promotions: { title: "Promotions", note: "Review end-of-year promotion decisions for each class." },
  reports: { title: "Report design", note: "Choose how your school's terminal reports look." },
};

type SchoolClass = {
  id: string;
  name: string;
  grade_level: string;
  class_teacher_id: string | null;
  class_teacher_name: string | null;
  academic_year_id: string;
  academic_year_name: string;
  term_id: string | null;
  term_name: string | null;
  student_count: number;
};

type ClassTeacher = {
  staff_profile_id: string | null;
  display_name: string;
  role: string;
  active: boolean;
};

type AcademicYear = {
  id: string;
  name: string;
  is_current: boolean;
  terms: { id: string; name: string; is_current: boolean }[];
};

async function schoolApi<T>(path: string, init?: RequestInit): Promise<T> {
  const url = new URL(path, window.location.origin);
  const tenant =
    new URLSearchParams(window.location.search).get("tenant") ??
    sessionStorage.getItem("hg-school");
  if (tenant && !url.searchParams.has("tenant")) url.searchParams.set("tenant", tenant);
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  const response = await fetchWithNeonAuth(`${url.pathname}${url.search}`, { ...init, headers });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error =
      payload &&
      typeof payload === "object" &&
      "error" in payload &&
      typeof payload.error === "string"
        ? payload.error
        : "The school request failed";
    throw new Error(error);
  }
  return payload as T;
}

function SchoolAdminPage() {
  const section: AdminSection = Route.useSearch().section ?? "profile";
  const [summary, setSummary] = useState<{
    active_users: number;
    pending_activations: number;
    terminal_reports: number;
    linked_student_accounts: number;
    linked_parent_accounts: number;
  } | null>(null);
  const [summaryError, setSummaryError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void schoolApi<typeof summary>("/api/school/admin-summary")
      .then((result) => {
        if (!cancelled) setSummary(result);
      })
      .catch((error: unknown) => {
        if (!cancelled)
          setSummaryError(error instanceof Error ? error.message : "Could not load school summary");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <SchoolShell title="School Admin" schoolAdmin>
      <div className="mobile-cards staff-setup mx-auto min-w-0 max-w-6xl rise">
        <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <div className="mb-3 grid size-10 place-items-center rounded-md bg-secondary text-secondary-foreground ring-1 ring-border">
              <UsersRound className="size-5" />
            </div>
            <h1 className="font-display text-3xl font-bold">{sectionCopy[section].title}</h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              {sectionCopy[section].note}
            </p>
          </div>
        </div>
        {summaryError && (
          <p
            role="alert"
            className="mt-4 rounded-md border border-destructive/30 px-4 py-3 text-sm text-destructive"
          >
            {summaryError}
          </p>
        )}
        {section === "profile" && (
          <>
        <section className="mt-7 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Card
            label="School accounts"
            value={summary ? String(summary.active_users) : "—"}
            note={
              summary
                ? `${summary.linked_student_accounts} student and ${summary.linked_parent_accounts} parent portals linked`
                : "Loading saved accounts"
            }
          />
          <Card
            label="Pending activations"
            value={summary ? String(summary.pending_activations) : "—"}
            note="Accounts awaiting email verification"
          />
          <Card
            label="Terminal reports"
            value={summary ? String(summary.terminal_reports) : "—"}
            note="Saved report records"
          />
        </section>
        <SchoolProfileEditor />
        <SchoolDataArchiveDownload />
          </>
        )}
        {section === "accounts" && <PortalAccountSetup />}
        {section === "fees" && (
          <>
            <SchoolFeeRules />
            <SchoolWorkflowSettings />
          </>
        )}
        {section === "calendar" && <SchoolHolidays />}
        {section === "promotions" && <SchoolPromotionReview />}
        {section === "reports" && (
          <>
            <section id="report-card-terminal-records" className="mt-8">
              <ReportDesignPicker />
              <ReportCustomizationSettingsPanel />
            </section>
          </>
        )}
      </div>
    </SchoolShell>
  );
}

type WorkflowSettings = {
  class_teachers_can_record_daily_fees: boolean;
  attendance_print_format: "daily_register" | "ges_term_to_date";
  daily_fee_split_enabled: boolean;
  daily_fee_arrears_mode: "isolated" | "consolidated";
  append_bill_to_report: boolean;
  bill_delivery_mode: "embedded_footer" | "separate_sheet" | "none";
};

type SplitFeeClass = { id: string; name: string };
type SplitFeeAcademicYear = { id: string; name: string; is_current: boolean };
type SplitFeeRule = {
  fee_type: "daily" | "daily_feeding";
  amount: number | string;
  currency: string;
};

function notifyWorkflowSettingsChanged() {
  window.dispatchEvent(new Event("school-workflow-settings-updated"));
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel("school-workflow-settings");
  channel.postMessage("updated");
  channel.close();
}

function SchoolWorkflowSettings() {
  const [settings, setSettings] = useState<WorkflowSettings>({
    class_teachers_can_record_daily_fees: false,
    attendance_print_format: "ges_term_to_date",
    daily_fee_split_enabled: false,
    daily_fee_arrears_mode: "isolated",
    append_bill_to_report: false,
    bill_delivery_mode: "none",
  });
  const [loading, setLoading] = useState(true);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [splitFeeClasses, setSplitFeeClasses] = useState<SplitFeeClass[]>([]);
  const [splitFeeYears, setSplitFeeYears] = useState<SplitFeeAcademicYear[]>([]);
  const [splitFeeClassId, setSplitFeeClassId] = useState("");
  const [splitFeeYearId, setSplitFeeYearId] = useState("");
  const [studiesAmount, setStudiesAmount] = useState("");
  const [feedingAmount, setFeedingAmount] = useState("");
  const [splitFeeCurrency, setSplitFeeCurrency] = useState("GHS");
  const [splitFeeOptionsLoading, setSplitFeeOptionsLoading] = useState(false);
  const [splitFeeRulesLoading, setSplitFeeRulesLoading] = useState(false);
  const [splitFeeError, setSplitFeeError] = useState("");

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await schoolApi<WorkflowSettings>("/api/school/workflow-settings");
      setSettings(result);
      setSettingsLoaded(true);
    } catch (loadError: unknown) {
      setSettingsLoaded(false);
      setError(
        loadError instanceof Error ? loadError.message : "Could not load school workflow settings",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    if (!settingsLoaded || !settings.daily_fee_split_enabled) return;
    let cancelled = false;
    setSplitFeeOptionsLoading(true);
    setSplitFeeError("");
    void Promise.all([
      schoolApi<{ classes: SplitFeeClass[] }>("/api/school/classes"),
      schoolApi<{ academic_years: SplitFeeAcademicYear[] }>("/api/school/academic-periods"),
    ])
      .then(([classResult, yearResult]) => {
        if (cancelled) return;
        setSplitFeeClasses(classResult.classes);
        setSplitFeeYears(yearResult.academic_years);
        setSplitFeeClassId((current) => current || classResult.classes[0]?.id || "");
        const currentYear =
          yearResult.academic_years.find((year) => year.is_current) ?? yearResult.academic_years[0];
        setSplitFeeYearId((current) => current || currentYear?.id || "");
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          setSplitFeeError(
            loadError instanceof Error ? loadError.message : "Could not load classes and years",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setSplitFeeOptionsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [settings.daily_fee_split_enabled, settingsLoaded]);

  useEffect(() => {
    if (!settings.daily_fee_split_enabled || !splitFeeClassId || !splitFeeYearId) return;
    let cancelled = false;
    setSplitFeeRulesLoading(true);
    setSplitFeeError("");
    const query = new URLSearchParams({
      class_id: splitFeeClassId,
      academic_year_id: splitFeeYearId,
    });
    void schoolApi<{ fees: SplitFeeRule[] }>(`/api/school/fees?${query}`)
      .then(({ fees }) => {
        if (cancelled) return;
        const studies = fees.find((fee) => fee.fee_type === "daily");
        const feeding = fees.find((fee) => fee.fee_type === "daily_feeding");
        setStudiesAmount(studies ? String(studies.amount) : "");
        setFeedingAmount(feeding ? String(feeding.amount) : "");
        setSplitFeeCurrency(studies?.currency ?? feeding?.currency ?? "GHS");
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          setSplitFeeError(
            loadError instanceof Error ? loadError.message : "Could not load daily fee rules",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setSplitFeeRulesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [settings.daily_fee_split_enabled, splitFeeClassId, splitFeeYearId]);

  async function saveSettings() {
    if (settings.daily_fee_split_enabled) {
      const studies = Number(studiesAmount);
      const feeding = Number(feedingAmount);
      if (!splitFeeClassId || !splitFeeYearId) {
        setSplitFeeError("Choose a class and academic year for the split daily fees.");
        return;
      }
      if (!Number.isFinite(studies) || studies <= 0 || !Number.isFinite(feeding) || feeding <= 0) {
        setSplitFeeError("Enter a positive amount for both studies and feeding.");
        return;
      }
      if (splitFeeCurrency.trim().length !== 3) {
        setSplitFeeError("Enter a three-letter currency code.");
        return;
      }
    }
    setSaving(true);
    setError("");
    setSplitFeeError("");
    setNotice("");
    try {
      if (settings.daily_fee_split_enabled) {
        const feeRule = async (
          feeType: "daily" | "daily_feeding",
          description: string,
          amount: number,
        ) =>
          schoolApi("/api/school/fees", {
            method: "POST",
            body: JSON.stringify({
              class_id: splitFeeClassId,
              academic_year_id: splitFeeYearId,
              term_id: null,
              fee_type: feeType,
              description,
              amount,
              currency: splitFeeCurrency.trim().toUpperCase(),
            }),
          });
        await feeRule("daily", "Daily studies fee", Number(studiesAmount));
        await feeRule("daily_feeding", "Daily feeding fee", Number(feedingAmount));
      }
      const result = await schoolApi<WorkflowSettings>("/api/school/workflow-settings", {
        method: "PUT",
        body: JSON.stringify(settings),
      });
      setSettings(result);
      notifyWorkflowSettingsChanged();
      setNotice(
        settings.daily_fee_split_enabled
          ? "Split fees and school workflow settings saved."
          : "School workflow settings saved.",
      );
    } catch (saveError) {
      const message =
        saveError instanceof Error ? saveError.message : "Could not save school workflow settings";
      if (settings.daily_fee_split_enabled) setSplitFeeError(message);
      else setError(message);
    } finally {
      setSaving(false);
    }
  }

  async function handleSplitFeeToggle(enabled: boolean) {
    if (enabled) {
      setSettings((current) => ({ ...current, daily_fee_split_enabled: true }));
      setError("");
      setNotice("");
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await schoolApi<WorkflowSettings>("/api/school/workflow-settings", {
        method: "PUT",
        body: JSON.stringify({ ...settings, daily_fee_split_enabled: false }),
      });
      setSettings(result);
      notifyWorkflowSettingsChanged();
      setNotice("Split fees turned off. Daily payments now use one combined fee.");
    } catch (saveError) {
      setError(
        saveError instanceof Error ? saveError.message : "Could not turn off split daily fees",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="glass-panel mt-4 rounded-lg p-5">
      <div className="flex items-center gap-2">
        <Settings2 className="size-5 text-primary" />
        <h2 className="font-display text-xl font-bold">School workflow settings</h2>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        These settings apply only to this school.
      </p>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <label className="space-y-1 text-xs font-medium text-muted-foreground">
          Daily-fee arrears on term bills
          <select
            value={settings.daily_fee_arrears_mode}
            onChange={(event) =>
              setSettings((current) => ({
                ...current,
                daily_fee_arrears_mode: event.target.value as WorkflowSettings["daily_fee_arrears_mode"],
              }))
            }
            disabled={!settingsLoaded || loading || saving}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
          >
            <option value="isolated">Separate daily-arrears invoice</option>
            <option value="consolidated">Combine with the term bill</option>
          </select>
        </label>
        <label className="grid gap-2 rounded-md border border-border px-3 py-2 text-sm font-medium">
          Next-term bill delivery
          <select
            value={settings.bill_delivery_mode}
            disabled={!settingsLoaded || loading || saving}
            onChange={(event) => {
              const mode = event.target.value as WorkflowSettings["bill_delivery_mode"];
              setSettings((current) => ({
                ...current,
                bill_delivery_mode: mode,
                append_bill_to_report: mode !== "none",
              }));
            }}
            className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"
          >
            <option value="embedded_footer">Add bill to terminal report</option>
            <option value="separate_sheet">Print bill separately</option>
            <option value="none">Do not include bill</option>
          </select>
        </label>
      </div>
      <div className="mt-4 flex flex-col gap-4 rounded-lg border border-primary/25 bg-primary/5 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="max-w-3xl">
          <h3 className="font-semibold">Split daily fees into studies and feeding</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            When enabled, enter both amounts for each class and academic year below. Record studies
            only or studies plus feeding from each learner&apos;s row. When disabled, the system
            collects one combined Daily fee.
          </p>
          {!settingsLoaded && !loading && (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <span role="alert" className="text-sm text-destructive">
                Load the saved school settings before changing this option.
              </span>
              <Button size="sm" variant="outline" onClick={() => void loadSettings()}>
                Retry loading settings
              </Button>
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <span className="text-sm font-medium">
            {settings.daily_fee_split_enabled ? "On" : "Off"}
          </span>
          <Switch
            aria-label="Split daily fees into studies and feeding"
            checked={settings.daily_fee_split_enabled}
            disabled={!settingsLoaded || loading || saving}
            onCheckedChange={(checked) => void handleSplitFeeToggle(checked)}
          />
        </div>
      </div>
      {settingsLoaded && settings.daily_fee_split_enabled && (
        <div className="mt-4 rounded-lg border border-border p-4">
          <h3 className="font-semibold">Split daily fee amounts</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Enter the studies and feeding amounts for a class. Saving settings also saves these
            amounts as the class&apos;s daily fee rules. Repeat for each class that uses split fees.
          </p>
          {splitFeeError && (
            <p role="alert" className="mt-3 text-sm text-destructive">
              {splitFeeError}
            </p>
          )}
          {splitFeeOptionsLoading ? (
            <p className="mt-3 text-sm text-muted-foreground">
              Loading classes and academic years...
            </p>
          ) : (
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <label className="space-y-1 text-xs font-medium text-muted-foreground">
                Class
                <select
                  value={splitFeeClassId}
                  onChange={(event) => setSplitFeeClassId(event.target.value)}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                >
                  <option value="">Select class</option>
                  {splitFeeClasses.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs font-medium text-muted-foreground">
                Academic year
                <select
                  value={splitFeeYearId}
                  onChange={(event) => setSplitFeeYearId(event.target.value)}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                >
                  <option value="">Select academic year</option>
                  {splitFeeYears.map((year) => (
                    <option key={year.id} value={year.id}>
                      {year.name}
                      {year.is_current ? " (Current)" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs font-medium text-muted-foreground">
                Studies amount
                <Input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={studiesAmount}
                  onChange={(event) => setStudiesAmount(event.target.value)}
                  disabled={splitFeeRulesLoading}
                  placeholder="0.00"
                />
              </label>
              <label className="space-y-1 text-xs font-medium text-muted-foreground">
                Feeding amount
                <Input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={feedingAmount}
                  onChange={(event) => setFeedingAmount(event.target.value)}
                  disabled={splitFeeRulesLoading}
                  placeholder="0.00"
                />
              </label>
              <label className="space-y-1 text-xs font-medium text-muted-foreground">
                Currency
                <Input
                  value={splitFeeCurrency}
                  onChange={(event) => setSplitFeeCurrency(event.target.value)}
                  maxLength={3}
                  placeholder="GHS"
                />
              </label>
              {splitFeeRulesLoading && (
                <p className="text-xs text-muted-foreground sm:col-span-2 lg:col-span-5">
                  Loading saved amounts for this class and year...
                </p>
              )}
            </div>
          )}
          <p className="mt-3 text-xs text-muted-foreground">
            Studies is required. Feeding can be included or left out when recording the payment.
          </p>
        </div>
      )}
      {error && (
        <p
          role="alert"
          className="mt-4 rounded-md border border-destructive/30 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      )}
      {loading ? (
        <p className="py-5 text-sm text-muted-foreground">Loading workflow settings...</p>
      ) : !settingsLoaded ? (
        <div className="mt-4">
          <p className="text-sm text-muted-foreground">
            Other workflow settings are unavailable until the saved school settings can be
            retrieved.
          </p>
        </div>
      ) : (
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          <label className="flex items-start gap-3 rounded-md border border-border p-4">
            <input
              type="checkbox"
              checked={settings.class_teachers_can_record_daily_fees}
              onChange={(event) =>
                setSettings((current) => ({
                  ...current,
                  class_teachers_can_record_daily_fees: event.target.checked,
                }))
              }
              className="mt-1 size-4 accent-primary"
            />
            <span>
              <span className="block text-sm font-semibold">
                Allow assigned class teachers to record daily fees
              </span>
              <span className="mt-1 block text-xs text-muted-foreground">
                Teachers can confirm the configured daily amount and payment method for learners in
                their assigned class. Recorded collections appear in Finance.
              </span>
            </span>
          </label>
          <label className="space-y-2 text-sm font-medium">
            Default attendance print format
            <select
              value={settings.attendance_print_format}
              onChange={(event) =>
                setSettings((current) => ({
                  ...current,
                  attendance_print_format: event.target
                    .value as WorkflowSettings["attendance_print_format"],
                }))
              }
              className="block h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="daily_register">Daily class register</option>
              <option value="ges_term_to_date">Whole-school term-to-date GES-style register</option>
            </select>
            <span className="block text-xs font-normal text-muted-foreground">
              The school-wide option includes every class, its configured term, saved daily marks,
              and cumulative totals. The layout is not verified against the official GES form until
              you share its reference photo.
            </span>
          </label>
        </div>
      )}
      {!loading && settingsLoaded && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button
            onClick={() => void saveSettings()}
            disabled={
              saving ||
              !settingsLoaded ||
              (settings.daily_fee_split_enabled &&
                (splitFeeOptionsLoading ||
                  splitFeeRulesLoading ||
                  !splitFeeClassId ||
                  !splitFeeYearId))
            }
          >
            {saving
              ? "Saving..."
              : settings.daily_fee_split_enabled
                ? "Save split fees and settings"
                : "Save settings"}
          </Button>
          {notice && <span className="text-sm text-emerald-700">{notice}</span>}
        </div>
      )}
    </section>
  );
}

type SchoolHoliday = { date: string; name: string };

function SchoolHolidays() {
  const [holidays, setHolidays] = useState<SchoolHoliday[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [removingDate, setRemovingDate] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await schoolApi<{ holidays: SchoolHoliday[] }>("/api/school/holidays");
      setHolidays(result.holidays);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load school holidays");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveHoliday(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const date = String(form.get("date") ?? "");
    const name = String(form.get("name") ?? "").trim();
    try {
      await schoolApi("/api/school/holidays", {
        method: "POST",
        body: JSON.stringify({ date, name }),
      });
      setNotice(`${name} saved for ${date}. Daily fees and attendance are disabled for that day.`);
      formElement.reset();
      await load();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save school holiday");
    } finally {
      setSaving(false);
    }
  }

  async function removeHoliday(holiday: SchoolHoliday) {
    if (
      !window.confirm(
        `Remove ${holiday.name} on ${holiday.date}? The date will be treated as a regular school day again.`,
      )
    )
      return;
    setRemovingDate(holiday.date);
    setError("");
    setNotice("");
    try {
      await schoolApi(`/api/school/holidays?date=${encodeURIComponent(holiday.date)}`, {
        method: "DELETE",
      });
      setNotice(`${holiday.name} was removed from the school calendar.`);
      await load();
    } catch (removeError) {
      setError(
        removeError instanceof Error ? removeError.message : "Could not remove school holiday",
      );
    } finally {
      setRemovingDate("");
    }
  }

  return (
    <section className="glass-panel mt-4 rounded-lg p-5">
      <div className="flex items-center gap-2">
        <CalendarDays className="size-5 text-primary" />
        <h2 className="font-display text-xl font-bold">School holidays</h2>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        Mark a school-wide holiday. Daily-fee collection and attendance entry will be blocked, and
        the date will not count as an open school day in attendance totals.
      </p>
      {error && (
        <p
          role="alert"
          className="mt-4 rounded-md border border-destructive/30 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="mt-4 rounded-md border border-emerald-600/20 px-3 py-2 text-sm text-emerald-800"
        >
          {notice}
        </p>
      )}
      <form
        onSubmit={(event) => void saveHoliday(event)}
        className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]"
      >
        <label className="space-y-1 text-xs font-medium text-muted-foreground">
          Holiday date
          <Input name="date" type="date" required />
        </label>
        <label className="space-y-1 text-xs font-medium text-muted-foreground">
          Holiday name
          <Input
            name="name"
            required
            minLength={2}
            maxLength={120}
            placeholder="e.g. Founders Day"
          />
        </label>
        <div className="flex items-end">
          <Button type="submit" disabled={saving}>
            {saving ? "Saving..." : "Mark holiday"}
          </Button>
        </div>
      </form>
      {loading ? (
        <p className="py-5 text-sm text-muted-foreground">Loading school holidays...</p>
      ) : holidays.length === 0 ? (
        <p className="py-5 text-sm text-muted-foreground">No school holidays have been set.</p>
      ) : (
        <ul className="mt-4 divide-y divide-border rounded-md border border-border">
          {holidays.map((holiday) => (
            <li
              key={holiday.date}
              className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5"
            >
              <div>
                <p className="text-sm font-medium">{holiday.name}</p>
                <p className="text-xs text-muted-foreground">
                  {new Date(`${holiday.date}T00:00:00`).toLocaleDateString()}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={removingDate === holiday.date}
                onClick={() => void removeHoliday(holiday)}
              >
                <Trash2 />
                {removingDate === holiday.date ? "Removing..." : "Remove"}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DirectoryManager() {
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [teachers, setTeachers] = useState<ClassTeacher[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [classDialogOpen, setClassDialogOpen] = useState(false);
  const [classBeingEdited, setClassBeingEdited] = useState<SchoolClass | null>(null);
  const [editedClassName, setEditedClassName] = useState("");
  const [editedClassTeacher, setEditedClassTeacher] = useState("");
  const [classYearId, setClassYearId] = useState("");

  const loadClasses = useCallback(async () => {
    const result = await schoolApi<{ classes: SchoolClass[] }>("/api/school/classes");
    setClasses(result.classes);
  }, []);

  const loadAcademicYears = useCallback(async () => {
    const result = await schoolApi<{ academic_years: AcademicYear[] }>(
      "/api/school/academic-periods",
    );
    setAcademicYears(result.academic_years);
  }, []);

  const loadTeachers = useCallback(async () => {
    const result = await schoolApi<{ team: ClassTeacher[] }>("/api/school/team");
    setTeachers(
      result.team.filter(
        (member) => member.role === "teacher" && member.active && member.staff_profile_id,
      ),
    );
  }, []);

  const reloadDirectory = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      await Promise.all([loadClasses(), loadAcademicYears(), loadTeachers()]);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load school records");
    } finally {
      setLoading(false);
    }
  }, [loadAcademicYears, loadClasses, loadTeachers]);

  useEffect(() => {
    void reloadDirectory();
  }, [reloadDirectory]);

  async function submitClass(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    const form = new FormData(event.currentTarget);
    try {
      await schoolApi("/api/school/classes", {
        method: "POST",
        body: JSON.stringify({
          name: form.get("class_name"),
          grade_level: form.get("grade_level"),
          academic_year_id: form.get("academic_year_id") || null,
          term_id: form.get("term_id") || null,
        }),
      });
      setClassDialogOpen(false);
      setNotice("Class created.");
      await Promise.all([loadClasses(), loadAcademicYears()]);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not create class");
    } finally {
      setSaving(false);
    }
  }

  async function saveClassChanges(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!classBeingEdited) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await schoolApi(`/api/school/classes/${encodeURIComponent(classBeingEdited.id)}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: editedClassName,
          class_teacher_id: editedClassTeacher || null,
        }),
      });
      setClassBeingEdited(null);
      setNotice("Class details and class teacher updated.");
      await loadClasses();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not update this class");
    } finally {
      setSaving(false);
    }
  }

  const filteredYears = academicYears;
  const currentYear = filteredYears.find((year) => year.is_current) ?? filteredYears[0];
  const selectedYear = filteredYears.find((year) => year.id === classYearId) ?? currentYear;
  const visibleYears = filteredYears.length ? filteredYears : [];
  return (
    <section className="mt-7 space-y-4">
      {error && (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="rounded-md border border-emerald-600/20 bg-emerald-600/5 px-4 py-3 text-sm text-emerald-800"
        >
          {notice}
        </p>
      )}
      <article className="glass-panel rounded-lg p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <BookOpen className="size-5 text-primary" />
              <h2 className="font-display text-xl font-bold">Classes</h2>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              Create classes for your academic years and assign their class teachers.
            </p>
          </div>
          <Button onClick={() => setClassDialogOpen(true)}>
            <Plus />
            Add Class
          </Button>
        </div>
        {loading ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Loading classes...</p>
        ) : classes.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            No classes created yet. Click &apos;Add Class&apos; to start
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="staff-mobile-list w-full min-w-[640px] text-left text-sm">
              <thead className="border-b text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Class</th>
                  <th className="px-3 py-2 font-medium">Grade level</th>
                  <th className="px-3 py-2 font-medium">Academic year</th>
                  <th className="px-3 py-2 font-medium">Term</th>
                  <th className="px-3 py-2 font-medium">Class teacher</th>
                  <th className="px-3 py-2 text-right font-medium">Students</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {classes.map((item) => (
                  <tr key={item.id}>
                    <td className="px-3 py-3 font-medium">{item.name}</td>
                    <td className="px-3 py-3">{item.grade_level}</td>
                    <td className="px-3 py-3">{item.academic_year_name}</td>
                    <td className="px-3 py-3">{item.term_name ?? "—"}</td>
                    <td className="px-3 py-3">{item.class_teacher_name ?? "Unassigned"}</td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {Number(item.student_count)}
                    </td>
                    <td data-label="Actions" className="px-3 py-3 text-right">
                      <div className="flex justify-end gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setClassBeingEdited(item);
                            setEditedClassName(item.name);
                            setEditedClassTeacher(item.class_teacher_id ?? "");
                          }}
                        >
                          Edit
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </article>

      <article className="glass-panel flex flex-col gap-3 rounded-lg p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <UsersRound className="size-5 text-primary" />
            <h2 className="font-display text-xl font-bold">Student directory</h2>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Search, admit, and manage students from the Students page.
          </p>
        </div>
        <Button variant="outline" asChild>
          <Link to="/students">Open Students</Link>
        </Button>
      </article>

      <Dialog
        open={classDialogOpen}
        onOpenChange={(open) => {
          setClassYearId("");
          setClassDialogOpen(open);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Add class</DialogTitle>
            <DialogDescription>
              Choose a class name, grade level, and academic period.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(event) => void submitClass(event)} className="space-y-4">
            <FormField label="Class name">
              <Input
                name="class_name"
                required
                minLength={2}
                maxLength={100}
                placeholder="Form 1A"
              />
            </FormField>
            <FormField label="Grade level">
              <Input name="grade_level" maxLength={100} placeholder="Form 1" />
            </FormField>
            <FormField label="Academic year">
              <select
                name="academic_year_id"
                value={classYearId}
                onChange={(event) => setClassYearId(event.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">Current or create initial year automatically</option>
                {visibleYears.map((year) => (
                  <option key={year.id} value={year.id}>
                    {year.name}
                    {year.is_current ? " (Current)" : ""}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Academic term">
              <select
                name="term_id"
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">Current or create initial term automatically</option>
                {(selectedYear?.terms ?? []).map((term) => (
                  <option key={term.id} value={term.id}>
                    {term.name}
                    {term.is_current ? " (Current)" : ""}
                  </option>
                ))}
              </select>
            </FormField>
            <DialogFooter>
              <Button type="submit" disabled={saving}>
                {saving ? "Saving..." : "Create class"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={classBeingEdited !== null}
        onOpenChange={(open) => {
          if (!open && !saving) setClassBeingEdited(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit class</DialogTitle>
            <DialogDescription>
              Update the class name or assign an active teacher from this school.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(event) => void saveClassChanges(event)} className="space-y-4">
            <FormField label="Class name">
              <Input
                required
                minLength={2}
                maxLength={100}
                value={editedClassName}
                onChange={(event) => setEditedClassName(event.target.value)}
              />
            </FormField>
            <FormField label="Class teacher">
              <select
                value={editedClassTeacher}
                onChange={(event) => setEditedClassTeacher(event.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">Unassigned</option>
                {classBeingEdited?.class_teacher_id &&
                  !teachers.some(
                    (teacher) => teacher.staff_profile_id === classBeingEdited.class_teacher_id,
                  ) && (
                    <option value={classBeingEdited.class_teacher_id}>
                      {classBeingEdited.class_teacher_name ?? "Current teacher"} (inactive)
                    </option>
                  )}
                {teachers.map((teacher) => (
                  <option key={teacher.staff_profile_id} value={teacher.staff_profile_id ?? ""}>
                    {teacher.display_name}
                  </option>
                ))}
              </select>
            </FormField>
            <DialogFooter>
              <Button type="submit" disabled={saving}>
                {saving ? "Saving..." : "Save class"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function FormField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5 text-sm">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function Card({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <article className="glass-panel rounded-lg p-5">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-2 font-display text-3xl">{value}</p>
      <p className="mt-1 text-xs text-secondary-foreground">{note}</p>
    </article>
  );
}

type SchoolProfile = {
  name: string;
  subdomain: string;
  primaryColor: string;
  crestUrl: string;
  contactEmail: string;
  contactPhone: string;
  billAddress: string;
  billPaymentDetails: string;
  billPaymentDueDate: string;
};

function SchoolProfileEditor() {
  const [profile, setProfile] = useState<SchoolProfile | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void schoolApi<{ profile: SchoolProfile }>("/api/school/profile")
      .then((result) => {
        if (!cancelled) setProfile(result.profile);
      })
      .catch((loadError: unknown) => {
        if (!cancelled)
          setError(loadError instanceof Error ? loadError.message : "Could not load the school profile");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function update<K extends keyof SchoolProfile>(key: K, value: SchoolProfile[K]) {
    setProfile((current) => (current ? { ...current, [key]: value } : current));
  }

  function pickBadge(file: File | undefined) {
    if (!file) return;
    if (file.size > 1_000_000) {
      setError("Choose a badge image under 1 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => update("crestUrl", String(reader.result ?? ""));
    reader.readAsDataURL(file);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await schoolApi<{ profile: SchoolProfile }>("/api/school/profile", {
        method: "PUT",
        body: JSON.stringify(profile),
      });
      setProfile(result.profile);
      setNotice("School profile saved. Refresh to see the new branding everywhere.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save the school profile");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="glass-panel mt-4 rounded-lg p-5">
      <h2 className="font-display text-xl font-bold">School identity & contacts</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Shown on sign-in pages, receipts, and terminal reports.
      </p>
      {error && (
        <p role="alert" className="mt-4 rounded-md border border-destructive/30 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="mt-4 rounded-md border border-primary/25 bg-primary/5 px-3 py-2 text-sm">
          {notice}
        </p>
      )}
      {!profile ? (
        !error && <p className="py-5 text-sm text-muted-foreground">Loading school profile...</p>
      ) : (
        <form onSubmit={(event) => void save(event)} className="mt-5 grid gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
          <div className="flex flex-col items-center gap-3 rounded-lg border border-border p-4">
            <div className="grid size-28 place-items-center overflow-hidden rounded-full bg-secondary ring-2 ring-primary/30">
              {profile.crestUrl ? (
                <img src={profile.crestUrl} alt="School badge" className="size-full object-contain" />
              ) : (
                <span className="text-xs text-muted-foreground">No badge</span>
              )}
            </div>
            <label className="w-full text-center text-xs font-medium text-muted-foreground">
              <span className="mb-1 block">Upload new badge</span>
              <Input type="file" accept="image/*" onChange={(event) => pickBadge(event.target.files?.[0])} />
            </label>
            {profile.crestUrl && (
              <Button type="button" size="sm" variant="ghost" onClick={() => update("crestUrl", "")}>
                Remove badge
              </Button>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="School name">
              <Input required minLength={2} maxLength={160} value={profile.name} onChange={(e) => update("name", e.target.value)} />
            </FormField>
            <FormField label="School web address">
              <Input value={profile.subdomain} disabled readOnly />
            </FormField>
            <FormField label="Brand colour">
              <div className="flex gap-2">
                <input
                  type="color"
                  aria-label="Pick brand colour"
                  value={/^#[0-9a-f]{6}$/i.test(profile.primaryColor) ? profile.primaryColor : "#1f5c3b"}
                  onChange={(e) => update("primaryColor", e.target.value)}
                  className="h-9 w-12 cursor-pointer rounded-md border border-input bg-background"
                />
                <Input value={profile.primaryColor} maxLength={7} onChange={(e) => update("primaryColor", e.target.value)} />
              </div>
            </FormField>
            <FormField label="Official email">
              <Input type="email" value={profile.contactEmail} onChange={(e) => update("contactEmail", e.target.value)} placeholder="office@school.edu.gh" />
            </FormField>
            <FormField label="Official phone">
              <Input type="tel" maxLength={40} value={profile.contactPhone} onChange={(e) => update("contactPhone", e.target.value)} />
            </FormField>
            <FormField label="Bill address (optional)">
              <Input maxLength={500} value={profile.billAddress} onChange={(e) => update("billAddress", e.target.value)} placeholder="School postal or street address" />
            </FormField>
            <FormField label="Payment due date (optional)">
              <Input type="date" value={profile.billPaymentDueDate} onChange={(e) => update("billPaymentDueDate", e.target.value)} />
            </FormField>
            <FormField label="MoMo or bank payment details (optional)">
              <textarea
                className="min-h-24 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
                maxLength={500}
                value={profile.billPaymentDetails}
                onChange={(e) => update("billPaymentDetails", e.target.value)}
                placeholder="MoMo name and number, bank name and account number, or payment instructions"
              />
            </FormField>
            <div className="flex items-end sm:col-span-2">
              <Button type="submit" disabled={saving}>
                {saving ? "Saving..." : "Save profile"}
              </Button>
            </div>
          </div>
        </form>
      )}
    </section>
  );
}

function SchoolDataArchiveDownload() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");

  async function downloadArchive() {
    setDownloading(true);
    setError("");
    try {
      const url = new URL("/api/school/data-archive", window.location.origin);
      const tenant =
        new URLSearchParams(window.location.search).get("tenant") ??
        sessionStorage.getItem("hg-school");
      if (tenant) url.searchParams.set("tenant", tenant);
      const response = await fetchWithNeonAuth(`${url.pathname}${url.search}`);
      if (!response.ok) {
        const payload: unknown = await response.json().catch(() => null);
        const message =
          payload &&
          typeof payload === "object" &&
          "error" in payload &&
          typeof payload.error === "string"
            ? payload.error
            : "Could not create the school data archive";
        throw new Error(message);
      }

      const archive = await response.blob();
      if (archive.size === 0) throw new Error("The school data archive was empty");
      const objectUrl = URL.createObjectURL(archive);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download =
        /filename="([^"]+)"/i.exec(response.headers.get("content-disposition") ?? "")?.[1] ??
        "school-data-archive.zip";
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      setDialogOpen(false);
    } catch (downloadError) {
      setError(
        downloadError instanceof Error
          ? downloadError.message
          : "Could not create the school data archive",
      );
    } finally {
      setDownloading(false);
    }
  }

  return (
    <section className="glass-panel mt-4 rounded-lg p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-bold">School data archive</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Download a portable ZIP of school records for safekeeping or migration to another system.
          </p>
        </div>
        <Button variant="outline" onClick={() => setDialogOpen(true)}>
          <Download />
          Download archive
        </Button>
      </div>
      {error && (
        <p role="alert" className="mt-4 rounded-md border border-destructive/30 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Download school data archive?</DialogTitle>
            <DialogDescription>
              The ZIP contains school records, learner and staff details, attendance, assessments,
              reports, financial history, and account identities in JSON files. Stored school images
              and settings are included where present. Login credentials and active sessions are
              excluded.
            </DialogDescription>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            This archive contains personal and financial information. Store it securely. Creating
            it will not delete or change any school records.
          </p>
          <DialogFooter>
            <Button variant="outline" disabled={downloading} onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button disabled={downloading} onClick={() => void downloadArchive()}>
              <Download />
              {downloading ? "Preparing archive..." : "Download archive"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
