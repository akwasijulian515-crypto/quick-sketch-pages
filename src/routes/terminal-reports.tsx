import { createFileRoute } from "@tanstack/react-router";
import { FileDown, FileText, Files, ShieldCheck, Eye } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { getNeonAccessToken } from "../auth/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SchoolShell } from "@/components/school-shell";
import { useTenantBranding } from "@/components/tenant-branding-provider";
import type { TerminalReportPdfData } from "@/lib/terminal-report-pdf";
import {
  headteacherRemarkForAverage,
  isGeneratedHeadteacherRemark,
  reportAverage,
} from "@/lib/headteacher-remarks";
import { useReportDesign } from "@/lib/report-design";
import { TerminalReportView } from "@/components/terminal-report-view";
import {
  defaultReportCustomizationSettings,
  type ReportCustomizationSettings,
} from "@/lib/report-customization";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/terminal-reports")({
  head: () => ({
    meta: [
      { title: "Terminal Reports — Klasora" },
      { name: "description", content: "Generate standards-based terminal reports." },
      { property: "og:title", content: "Terminal Reports — Klasora" },
      {
        property: "og:description",
        content: "Review school-branded learner reports and download academic results.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: TerminalReportsPage,
});

type SchoolClass = {
  id: string;
  name: string;
  academic_year_id: string;
  academic_year_name: string;
  is_class_teacher: boolean;
};
type Term = { id: string; name: string; is_current: boolean; is_closed: boolean };
type AcademicYear = { id: string; name: string; terms: Term[] };
type ReportItem = {
  subject_id: string;
  subject_name: string;
  class_test_score: number | string | null;
  project_score: number | string | null;
  homework_score: number | string | null;
  group_work_score: number | string | null;
  exam_score: number | string | null;
  total_score: number | string | null;
  performance_level: string | null;
  remark: string | null;
};
type LearnerReport = {
  student_id: string;
  first_name: string;
  last_name: string;
  admission_number: string;
  school_name?: string;
  report_id: string | null;
  conduct: string | null;
  attitude: string | null;
  interest: string | null;
  attendance_present: number | null;
  attendance_total: number | null;
  teacher_remark: string | null;
  headteacher_remark: string | null;
  promotion_status: string | null;
  published_at: string | null;
  bill_slip: {
    bill_type: "standard" | "admission";
    currency: string;
    base_bill_amount: number | string;
    arrears_amount: number | string;
    daily_arrears_amount: number | string;
    adjustment_amount: number | string;
    total_amount_due: number | string;
    line_items: Record<string, unknown>;
  } | null;
  items: ReportItem[];
};
type Profile = {
  conduct: string;
  attitude: string;
  interest: string;
  teacher_remark: string;
  headteacher_remark: string;
  promotion_status: string;
};
type AttendanceDraft = { present: string; total: string };
type AttendanceSaveStatus = "saving" | "saved" | "error" | "invalid";

async function schoolApi<T>(path: string, init?: RequestInit): Promise<T> {
  const token = await getNeonAccessToken();
  const url = new URL(path, window.location.origin);
  const tenant =
    new URLSearchParams(window.location.search).get("tenant") ??
    sessionStorage.getItem("hg-school");
  if (tenant && !url.searchParams.has("tenant")) url.searchParams.set("tenant", tenant);
  const headers = new Headers(init?.headers);
  headers.set("authorization", `Bearer ${token}`);
  if (init?.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  const response = await fetch(`${url.pathname}${url.search}`, { ...init, headers });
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

function TerminalReportsPage() {
  const { primaryColor, crestUrl } = useTenantBranding();
  const { template } = useReportDesign();
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [classId, setClassId] = useState("");
  const [termId, setTermId] = useState("");
  const [reports, setReports] = useState<LearnerReport[]>([]);
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const [attendanceValues, setAttendanceValues] = useState<Record<string, AttendanceDraft>>({});
  const [attendanceSaveStatus, setAttendanceSaveStatus] = useState<
    Record<string, AttendanceSaveStatus>
  >({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [canPublish, setCanPublish] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reportCustomization, setReportCustomization] = useState(
    defaultReportCustomizationSettings,
  );
  const attendanceSaveTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const attendanceSaveVersions = useRef(new Map<string, number>());
  const attendanceSaveRequests = useRef(new Map<string, Promise<void>>());

  useEffect(
    () => () => {
      attendanceSaveTimers.current.forEach(clearTimeout);
      attendanceSaveTimers.current.clear();
    },
    [],
  );

  const loadSetup = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [classResult, yearResult, context] = await Promise.all([
        schoolApi<{ classes: SchoolClass[] }>("/api/school/classes"),
        schoolApi<{ academic_years: AcademicYear[] }>("/api/school/academic-periods"),
        schoolApi<{ membership?: { role?: string } }>("/api/auth/context"),
      ]);
      setClasses(classResult.classes);
      setYears(yearResult.academic_years);
      setCanPublish(context.membership?.role === "school_admin");
      setClassId((current) => current || classResult.classes[0]?.id || "");
      const currentYear =
        yearResult.academic_years.find((year) => year.terms.some((term) => term.is_current)) ??
        yearResult.academic_years[0];
      const currentTerm =
        currentYear?.terms.find((term) => term.is_current) ?? currentYear?.terms[0];
      setTermId((current) => current || currentTerm?.id || "");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load report setup");
      setCanPublish(false);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadReportCustomization = useCallback(async () => {
    const result = await schoolApi<{
      report_customization_settings?: Partial<ReportCustomizationSettings>;
    }>("/api/school/report-settings");
    setReportCustomization({
      ...defaultReportCustomizationSettings,
      ...result.report_customization_settings,
    });
  }, []);

  useEffect(() => {
    void loadReportCustomization().catch((loadError: unknown) => {
      setError(
        loadError instanceof Error ? loadError.message : "Could not load report customization",
      );
    });
    const refresh = () => {
      void loadReportCustomization().catch((loadError: unknown) => {
        setError(
          loadError instanceof Error ? loadError.message : "Could not refresh report settings",
        );
      });
    };
    window.addEventListener("report-customization-settings-updated", refresh);
    return () => window.removeEventListener("report-customization-settings-updated", refresh);
  }, [loadReportCustomization]);

  const loadReports = useCallback(async () => {
    if (!classId || !termId) {
      setReports([]);
      setProfiles({});
      return;
    }
    setLoading(true);
    setError("");
    try {
      const result = await schoolApi<{ reports: LearnerReport[] }>(
        `/api/school/terminal-reports?class_id=${encodeURIComponent(classId)}&term_id=${encodeURIComponent(termId)}`,
      );
      setReports(result.reports);
      setAttendanceValues(
        Object.fromEntries(
          result.reports.map((report) => [
            report.student_id,
            {
              present: String(report.attendance_present ?? 0),
              total: String(report.attendance_total ?? 0),
            },
          ]),
        ),
      );
      setAttendanceSaveStatus({});
      setProfiles(
        Object.fromEntries(
          result.reports.map((report) => [
            report.student_id,
            {
              conduct: report.conduct ?? "",
              attitude: report.attitude ?? "",
              interest: report.interest ?? "",
              teacher_remark: report.teacher_remark ?? "",
              headteacher_remark:
                report.headteacher_remark && !isGeneratedHeadteacherRemark(report.headteacher_remark)
                  ? report.headteacher_remark
                  : headteacherRemarkForAverage(reportAverage(report.items)),
              promotion_status: report.promotion_status ?? "",
            },
          ]),
        ),
      );
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load learner reports");
    } finally {
      setLoading(false);
    }
  }, [classId, termId]);

  useEffect(() => {
    void loadSetup();
  }, [loadSetup]);
  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  function updateProfile(studentId: string, field: keyof Profile, value: string) {
    setProfiles((current) => ({
      ...current,
      [studentId]: {
        ...(current[studentId] ?? {
          conduct: "",
          attitude: "",
          interest: "",
          teacher_remark: "",
          headteacher_remark: "",
          promotion_status: "",
        }),
        [field]: value,
      },
    }));
  }

  function updateAttendance(studentId: string, field: keyof AttendanceDraft, value: string) {
    const current = attendanceValues[studentId] ?? { present: "0", total: "0" };
    const next = { ...current, [field]: value };
    setAttendanceValues((values) => ({ ...values, [studentId]: next }));
    const timer = attendanceSaveTimers.current.get(studentId);
    if (timer) {
      clearTimeout(timer);
      attendanceSaveTimers.current.delete(studentId);
    }
    const version = (attendanceSaveVersions.current.get(studentId) ?? 0) + 1;
    attendanceSaveVersions.current.set(studentId, version);

    const present = Number(next.present);
    const total = Number(next.total);
    if (
      next.present.trim() === "" ||
      next.total.trim() === "" ||
      !Number.isInteger(present) ||
      !Number.isInteger(total) ||
      present < 0 ||
      total < 0 ||
      present > 366 ||
      total > 366 ||
      present > total
    ) {
      setAttendanceSaveStatus((statuses) => ({ ...statuses, [studentId]: "invalid" }));
      return;
    }

    setAttendanceSaveStatus((statuses) => ({ ...statuses, [studentId]: "saving" }));
    const timerId = setTimeout(() => {
      attendanceSaveTimers.current.delete(studentId);
      const previousRequest = attendanceSaveRequests.current.get(studentId) ?? Promise.resolve();
      const saveRequest = previousRequest
        .catch(() => undefined)
        .then(async () => {
          if (attendanceSaveVersions.current.get(studentId) !== version) return;
          await schoolApi<{ saved: boolean }>("/api/school/terminal-reports", {
            method: "PATCH",
            body: JSON.stringify({
              class_id: classId,
              term_id: termId,
              student_id: studentId,
              attendance_present: present,
              attendance_total: total,
            }),
          });
          if (attendanceSaveVersions.current.get(studentId) === version)
            setAttendanceSaveStatus((statuses) => ({ ...statuses, [studentId]: "saved" }));
        })
        .catch((saveError: unknown) => {
          if (attendanceSaveVersions.current.get(studentId) === version) {
            setAttendanceSaveStatus((statuses) => ({ ...statuses, [studentId]: "error" }));
            setError(
              saveError instanceof Error
                ? saveError.message
                : "Attendance could not be saved. Check your connection and try again.",
            );
          }
        });
      attendanceSaveRequests.current.set(studentId, saveRequest);
      void saveRequest.finally(() => {
        if (attendanceSaveRequests.current.get(studentId) === saveRequest)
          attendanceSaveRequests.current.delete(studentId);
      });
    }, 700);
    attendanceSaveTimers.current.set(studentId, timerId);
  }

  async function save(publish: boolean) {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await schoolApi<{
        saved_count: number;
        published: boolean;
        email_sent_count: number;
        email_error: string | null;
      }>("/api/school/terminal-reports", {
        method: "POST",
        body: JSON.stringify({
          class_id: classId,
          term_id: termId,
          publish,
          profiles: reports.map((report) => ({
            student_id: report.student_id,
            ...profiles[report.student_id],
            attendance_present: Number(attendanceValues[report.student_id]?.present ?? 0),
            attendance_total: Number(attendanceValues[report.student_id]?.total ?? 0),
          })),
        }),
      });
      setNotice(
        publish
          ? `${result.saved_count} report(s) published. ${result.email_sent_count} results email(s) sent.${result.email_error ? ` ${result.email_error}` : ""}`
          : `${result.saved_count} report(s) saved as drafts.`,
      );
      await loadReports();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save reports");
    } finally {
      setSaving(false);
    }
  }

  async function downloadReports(selection: TerminalReportPdfData[]) {
    setDownloading(true);
    setError("");
    try {
      const { downloadTerminalReports } = await import("@/lib/terminal-report-pdf");
      await downloadTerminalReports(selection);
    } catch (downloadError) {
      setError(
        downloadError instanceof Error
          ? downloadError.message
          : "Could not generate terminal report PDF",
      );
    } finally {
      setDownloading(false);
    }
  }

  const selectedClass = classes.find((item) => item.id === classId);
  const canEditTeacherProfile = canPublish === true || selectedClass?.is_class_teacher === true;
  const attendancePending = Object.values(attendanceSaveStatus).some(
    (status) => status === "saving" || status === "invalid",
  );
  const availableTerms = years.flatMap((year) =>
    year.terms.map((term) => ({ ...term, year_name: year.name })),
  );
  const selectedTerm = availableTerms.find((term) => term.id === termId);
  const exportReports: TerminalReportPdfData[] = reports.map((report) => ({
    schoolName: report.school_name ?? "School",
    primaryColor,
    crestUrl,
    student: `${report.first_name} ${report.last_name}`,
    admission: report.admission_number,
    className: selectedClass?.name ?? "",
    term: `${selectedTerm?.year_name ?? ""} ${selectedTerm?.name ?? ""}`.trim(),
    attendance: `${attendanceValues[report.student_id]?.present ?? report.attendance_present ?? 0} / ${attendanceValues[report.student_id]?.total ?? report.attendance_total ?? 0} days`,
    conduct: profiles[report.student_id]?.conduct ?? "",
    attitude: profiles[report.student_id]?.attitude ?? "",
    interest: profiles[report.student_id]?.interest ?? "",
    teacherRemark: profiles[report.student_id]?.teacher_remark ?? "",
    headteacherRemark: profiles[report.student_id]?.headteacher_remark ?? "",
    template,
    headteacherSignatureUrl: reportCustomization.headteacher_signature_url,
    officialStampUrl: reportCustomization.official_stamp_url,
    generalAnnouncement: reportCustomization.general_announcement,
    resumptionDate: reportCustomization.next_term_resumption_date,
    vacationDate: reportCustomization.vacation_date,
    showClassPosition: reportCustomization.show_class_position,
    showSubjectStatistics: reportCustomization.show_subject_statistics,
    appendBillSlip: reportCustomization.append_bill_slip,
    billDeliveryMode: reportCustomization.bill_delivery_mode,
    billSlip: report.bill_slip ? {
      billType: report.bill_slip.bill_type,
      currency: report.bill_slip.currency,
      baseBillAmount: Number(report.bill_slip.base_bill_amount),
      arrearsAmount: Number(report.bill_slip.arrears_amount),
      dailyArrearsAmount: Number(report.bill_slip.daily_arrears_amount),
      priorArrearsAmount: Number(report.bill_slip.line_items?.["prior_arrears"] ?? 0),
      adjustmentAmount: Number(report.bill_slip.adjustment_amount),
      totalAmountDue: Number(report.bill_slip.total_amount_due),
    } : null,
    promotionStatus: profiles[report.student_id]?.promotion_status ?? "",
    results: report.items.map((item) => ({
      subject: item.subject_name,
      score: Number(item.total_score ?? 0),
      teacher: "",
      remark: item.remark ?? "",
      classTest: item.class_test_score === null ? null : Number(item.class_test_score),
      project: item.project_score === null ? null : Number(item.project_score),
      groupWork: item.group_work_score === null ? null : Number(item.group_work_score),
      homework: item.homework_score === null ? null : Number(item.homework_score),
      exam: item.exam_score === null ? null : Number(item.exam_score),
    })),
  }));

  if (canPublish === null) {
    return (
      <div className="grid min-h-screen place-items-center bg-background text-sm text-muted-foreground">
        Checking report access...
      </div>
    );
  }

  return (
    <SchoolShell
      title="Terminal reports"
      schoolAdmin={canPublish}
      schoolAdminOrTeacher
      teacherPortal={!canPublish}
    >
      <div className="mx-auto max-w-6xl rise">
        <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <div className="mb-3 grid size-10 place-items-center rounded-md bg-secondary text-secondary-foreground ring-1 ring-border">
              <FileText className="size-5" />
            </div>
            <h1 className="font-display text-3xl font-bold">Terminal reports</h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              Review marks, edit attendance for offline registers, and add learner profiles and
              remarks. Attendance changes auto-save to the draft report.
            </p>
            {!canEditTeacherProfile && (
              <p className="mt-2 max-w-2xl text-xs text-muted-foreground">
                Attendance, conduct, attitude, interest, and teacher remarks can only be entered by
                the assigned class teacher. School Admins can manage all class profiles.
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={!reports.length || loading || downloading}
              onClick={() => void downloadReports(exportReports)}
            >
              <Files />
              {downloading ? "Preparing..." : "Download class reports"}
            </Button>
            <Button
              variant="outline"
              disabled={reports.length !== 1 || loading || downloading}
              onClick={() => void downloadReports(exportReports.slice(0, 1))}
            >
              <FileDown />
              {downloading ? "Preparing..." : "Download report"}
            </Button>
          </div>
        </div>

        <section className="glass-panel mt-6 rounded-lg p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-medium text-muted-foreground">
              Class
              <select
                value={classId}
                onChange={(event) => setClassId(event.target.value)}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="">Select a class</option>
                {classes.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} · {item.academic_year_name}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs font-medium text-muted-foreground">
              Academic term
              <select
                value={termId}
                onChange={(event) => setTermId(event.target.value)}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="">Select a term</option>
                {availableTerms.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.year_name} · {item.name}
                    {item.is_closed ? " · closed" : ""}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {error && (
            <p
              role="alert"
              className="mt-3 rounded-md border border-destructive/30 px-3 py-2 text-sm text-destructive"
            >
              {error}
            </p>
          )}
          {notice && (
            <p
              role="status"
              className="mt-3 rounded-md border border-emerald-600/20 bg-emerald-600/5 px-3 py-2 text-sm text-emerald-800"
            >
              {notice}
            </p>
          )}
        </section>

        {loading ? (
          <div className="glass-panel mt-4 rounded-lg p-8 text-sm text-muted-foreground">
            Loading report data...
          </div>
        ) : reports.length === 0 ? (
          <div className="glass-panel mt-4 rounded-lg border border-dashed border-border p-12 text-center">
            <ShieldCheck className="mx-auto size-7 text-primary/55" />
            <h2 className="mt-3 font-display text-lg font-bold">
              {classId && termId ? "No active students in this class" : "Select a class and term"}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {classId && termId
                ? "Reports will appear when students are enrolled in this class."
                : "Choose the records you want to prepare reports for."}
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {reports.map((report) => {
              const average = reportAverage(report.items);
              const profile = profiles[report.student_id] ?? {
                conduct: "",
                attitude: "",
                interest: "",
                teacher_remark: "",
                headteacher_remark: "",
                promotion_status: "",
              };
              return (
                <article key={report.student_id} className="glass-panel rounded-lg p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="font-display text-lg font-bold">
                        {report.first_name} {report.last_name}
                      </h2>
                      <p className="font-mono text-xs text-muted-foreground">
                        {report.admission_number}
                      </p>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Attendance
                      {report.published_at ? (
                        <span className="ml-2 font-normal">
                          {attendanceValues[report.student_id]?.present ?? 0} /{" "}
                          {attendanceValues[report.student_id]?.total ?? 0} days
                        </span>
                      ) : (
                        <span className="ml-2 inline-flex flex-wrap items-center gap-2 font-normal">
                          <label className="inline-flex items-center gap-1">
                            Present
                            <Input
                              type="number"
                              min={0}
                              max={366}
                              step={1}
                              className="h-8 w-20"
                              aria-label={`Present attendance days for ${report.first_name} ${report.last_name}`}
                              value={attendanceValues[report.student_id]?.present ?? "0"}
                              disabled={!canEditTeacherProfile}
                              onChange={(event) =>
                                updateAttendance(report.student_id, "present", event.target.value)
                              }
                            />
                          </label>
                          <span>/</span>
                          <label className="inline-flex items-center gap-1">
                            Total
                            <Input
                              type="number"
                              min={0}
                              max={366}
                              step={1}
                              className="h-8 w-20"
                              aria-label={`Total attendance days for ${report.first_name} ${report.last_name}`}
                              value={attendanceValues[report.student_id]?.total ?? "0"}
                              disabled={!canEditTeacherProfile}
                              onChange={(event) =>
                                updateAttendance(report.student_id, "total", event.target.value)
                              }
                            />
                          </label>
                          <span aria-live="polite">
                            {attendanceSaveStatus[report.student_id] === "saving" && "Saving..."}
                            {attendanceSaveStatus[report.student_id] === "saved" && "Saved"}
                            {attendanceSaveStatus[report.student_id] === "invalid" &&
                              "Enter whole days (present cannot exceed total)"}
                            {attendanceSaveStatus[report.student_id] === "error" &&
                              "Could not save; try again"}
                          </span>
                        </span>
                      )}
                      {report.published_at
                        ? " · Published"
                        : report.report_id
                          ? " · Draft saved"
                          : ""}
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setPreviewId(report.student_id)}
                    >
                      <Eye />
                      Preview
                    </Button>
                  </div>
                  <div className="mt-4 grid gap-3 sm:grid-cols-3">
                    {(["conduct", "attitude", "interest"] as const).map((field) => (
                      <label
                        key={field}
                        className="space-y-1 text-xs font-medium capitalize text-muted-foreground"
                      >
                        {field}
                        <Input
                          value={profile[field]}
                          maxLength={80}
                          disabled={!canEditTeacherProfile}
                          onChange={(event) =>
                            updateProfile(report.student_id, field, event.target.value)
                          }
                        />
                      </label>
                    ))}
                  </div>
                  <p className="mt-4 text-xs font-semibold text-secondary-foreground">
                    Subject results
                  </p>
                  {report.items.length ? (
                    <ul className="mt-2 divide-y divide-border/70 rounded-md border border-border">
                      {report.items.map((item) => (
                        <li
                          key={item.subject_id}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
                        >
                          <span>{item.subject_name}</span>
                          <span className="text-muted-foreground">
                            {Number(item.total_score).toFixed(1)} / 100 ·{" "}
                            {item.performance_level ?? "Not graded"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 rounded-md border border-dashed border-border px-3 py-3 text-sm text-muted-foreground">
                      No complete subject marks have been entered for this term.
                    </p>
                  )}
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <label className="space-y-1 text-xs font-medium text-muted-foreground">
                      Teacher remark
                      <textarea
                        value={profile.teacher_remark}
                        maxLength={2000}
                        disabled={!canEditTeacherProfile}
                        onChange={(event) =>
                          updateProfile(report.student_id, "teacher_remark", event.target.value)
                        }
                        className="min-h-20 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
                      />
                    </label>
                    {canPublish && (
                      <label className="space-y-1 text-xs font-medium text-muted-foreground">
                        Headteacher remark
                        <span className="block text-xs font-normal">
                          {average === null
                            ? "A remark will be suggested when subject marks are available."
                            : `Auto-filled from the ${average.toFixed(1)}% average; edit it as needed.`}
                        </span>
                        <textarea
                          value={profile.headteacher_remark}
                          maxLength={2000}
                          onChange={(event) =>
                            updateProfile(
                              report.student_id,
                              "headteacher_remark",
                              event.target.value,
                            )
                          }
                          className="min-h-20 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
                        />
                      </label>
                    )}
                  </div>
                </article>
              );
            })}
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="outline"
                disabled={saving || attendancePending}
                onClick={() => void save(false)}
              >
                {saving ? "Saving..." : "Save drafts"}
              </Button>
              {canPublish && (
                <Button disabled={saving || attendancePending} onClick={() => void save(true)}>
                  {saving ? "Publishing..." : "Publish reports"}
                </Button>
              )}
            </div>
          </div>
        )}

        <section className="mt-5 rounded-lg border border-border bg-muted/30 p-4 text-xs text-muted-foreground">
          <p className="font-medium text-secondary-foreground">NaCCA performance levels</p>
          <p className="mt-1">HP: 80%+ · P: 68–79% · AP: 54–67% · D: 40–53% · E: 39% and below.</p>
        </section>
        <Dialog
          open={previewId !== null}
          onOpenChange={(open) => {
            if (!open) setPreviewId(null);
          }}
        >
          <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-5xl">
            <DialogHeader>
              <DialogTitle>Terminal report preview</DialogTitle>
              <DialogDescription>
                {selectedClass?.name} · {selectedTerm?.name}
              </DialogDescription>
            </DialogHeader>
            {(() => {
              const index = reports.findIndex((report) => report.student_id === previewId);
              const report = exportReports[index];
              return report ? (
                <>
                  <Button
                    variant="outline"
                    disabled={downloading}
                    onClick={() => void downloadReports([report])}
                  >
                    <FileDown />
                    Download PDF
                  </Button>
                  <TerminalReportView report={report} template={template} />
                </>
              ) : null;
            })()}
          </DialogContent>
        </Dialog>
      </div>
    </SchoolShell>
  );
}
