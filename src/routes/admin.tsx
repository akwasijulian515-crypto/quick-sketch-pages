import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Activity, Building2, CalendarDays, Check, CheckCircle2, Clock3, Copy, Download, ExternalLink, Eye, Mail, Plus, Search, ShieldCheck, Trash2, UserPlus, X } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { SchoolShell } from "@/components/school-shell";
import { usePlatformSession } from "@/hooks/use-platform-session";
import { platformApiFetch } from "@/lib/platform-api";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin")({ head: () => ({ meta: [{ title: "Super Admin — Klasora" }, { name: "description", content: "Manage school tenants, onboarding, and platform controls." }] }), component: SuperAdminPage });

type SchoolStatus = "Active" | "Trial" | "Suspended";
type School = { id: string; name: string; subdomain: string; students: number | null; admins: number | null; status: SchoolStatus; color: string };
type Application = { id: string; schoolName: string; subdomain: string; applicant: string; email: string; phone: string | null; submitted: string; reviewedAt: string | null; color: string; status: "Pending" | "Approved" | "Rejected" | "Cancelled" };
const slugify = (value: string) => value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

function tenantLoginUrl(subdomain: string, rootDomain: string | null) {
  const isLocalHost = ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname);
  if (isLocalHost) {
    const url = new URL("/login", window.location.origin);
    url.searchParams.set("tenant", subdomain);
    return url.toString();
  }
  const domain = rootDomain?.trim().replace(/^\.+|\.+$/g, "").toLowerCase();
  if (domain && domain !== "localhost") return `https://${subdomain}.${domain}/login`;
  const url = new URL("/login", window.location.origin);
  url.searchParams.set("tenant", subdomain);
  return url.toString();
}

function downloadSchoolDirectoryCsv(schools: School[], rootDomain: string | null) {
  const rows = [
    ["School", "Subdomain", "Tenant login URL", "Students", "Admins", "Status"],
    ...schools.map((school) => [
      school.name,
      school.subdomain,
      tenantLoginUrl(school.subdomain, rootDomain),
      String(school.students ?? ""),
      String(school.admins ?? ""),
      school.status,
    ]),
  ];
  const csv = rows
    .map((row) =>
      row
        .map((value) => {
          const safeValue = /^[=+\-@]/.test(value) ? `'${value}` : value;
          return `"${safeValue.replaceAll('"', '""')}"`;
        })
        .join(","),
    )
    .join("\r\n");
  const objectUrl = URL.createObjectURL(
    new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = `klasora-school-directory-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(objectUrl);
}

function SuperAdminPage() {
  const navigate = useNavigate();
  const session = usePlatformSession();
  const [tab, setTab] = useState<"schools" | "onboarding" | "calendar" | "platform">("schools");
  const [schools, setSchools] = useState<School[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [subdomain, setSubdomain] = useState("");
  const [color, setColor] = useState("#1f5c3b");
  const [rootDomain, setRootDomain] = useState<string | null>(null);
  const pending = applications.filter((application) => application.status === "Pending");
  const studentsAvailable = schools.every((school) => school.students !== null);
  useEffect(() => {
    function showTokenPrompt() {
      setTab("schools");
      setCreating(false);
    }
    window.addEventListener("platform-session-expired", showTokenPrompt);
    return () => window.removeEventListener("platform-session-expired", showTokenPrompt);
  }, []);
  useEffect(() => {
    function syncTabFromHash() {
      if (window.location.hash === "#academic-calendar") setTab("calendar");
      else if (!window.location.hash) setTab("schools");
    }
    syncTabFromHash();
    window.addEventListener("hashchange", syncTabFromHash);
    return () => window.removeEventListener("hashchange", syncTabFromHash);
  }, []);
  useEffect(() => {
    void fetch("/api/auth/config")
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load tenant domain configuration");
        const config = await response.json() as { rootDomain?: string | null };
        setRootDomain(config.rootDomain ?? null);
      })
      .catch((error) => console.error(error));
  }, []);
  async function createSchool(event: FormEvent) {
    event.preventDefault();
    const slug = slugify(subdomain);
    if (!name.trim() || !slug) return;
    try {
      const response = await platformApiFetch("/api/platform/schools", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: name.trim(), subdomain: slug, primaryColor: color }),
      });
      const payload = await response.json().catch(() => null) as { error?: string; school?: { id: string; name: string; subdomain: string; status: string; primaryColor: string } } | null;
      if (response.status === 401) return;
      if (!response.ok || !payload?.school) throw new Error(payload?.error ?? "Could not create school");
      setSchools((current) => [...current, { id: payload.school!.id, name: payload.school!.name, subdomain: payload.school!.subdomain, students: 0, admins: 0, status: "Trial", color: payload.school!.primaryColor }]);
      setName("");
      setSubdomain("");
      setCreating(false);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Could not create school");
    }
  }
  const approve = useCallback((application: Application) => {
    setApplications((current) => {
      const existing = current.some((item) => item.id === application.id);
      return existing
        ? current.map((item) => item.id === application.id ? application : item)
        : [...current, application];
    });
    if (application.status === "Approved") {
      setSchools((current) => current.some((school) => school.subdomain === application.subdomain)
        ? current
        : [...current, { id: application.id, name: application.schoolName, subdomain: application.subdomain, students: 0, admins: 1, status: "Trial", color: application.color }]);
    }
  }, []);
  const updateStatus = useCallback((id: string, status: SchoolStatus, loadedSchool?: School) => {
    setSchools((current) => {
      const existing = current.some((school) => school.id === id);
      if (existing) return current.map((school) => school.id === id ? { ...school, status } : school);
      return loadedSchool ? [...current, { ...loadedSchool, status }] : current;
    });
  }, []);
  function removeSchool(school: School) {
    setSchools((current) => current.filter((item) => item.id !== school.id));
    setApplications((current) => current.filter((application) => application.subdomain !== school.subdomain));
  }
  return <SchoolShell title="Super Admin" platform><div className="mx-auto max-w-6xl rise"><div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end"><div><div className="mb-3 grid size-10 place-items-center rounded-md bg-secondary text-secondary-foreground ring-1 ring-border"><ShieldCheck className="size-5" /></div><h1 className="font-display text-3xl font-bold">Klasora Platform</h1><p className="mt-2 max-w-2xl text-sm text-muted-foreground">Control school tenants, approve onboarding, and oversee platform health without entering a school&apos;s operational workspace.</p></div>{session.authenticated && <Button onClick={() => setCreating(true)}><Plus />Create school</Button>}</div><section className="mt-7 grid gap-3 sm:grid-cols-3"><Metric label="Active schools" value={String(schools.filter((school) => school.status === "Active").length)} note={`${schools.length} total tenant workspaces`} /><Metric label="Pending onboarding" value={String(pending.length)} note="Requires Super Admin approval" /><Metric label="Platform students" value={schools.reduce((total, school) => total + (school.students ?? 0), 0).toLocaleString()} note="Across active and trial schools" /></section><section className="glass-panel mt-4 overflow-hidden rounded-lg"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4"><div className="flex rounded-md border border-input bg-background/70 p-1"><Tab active={tab === "schools"} set={() => setTab("schools")} label="School directory" /><Tab active={tab === "onboarding"} set={() => setTab("onboarding")} label={`Onboarding (${pending.length})`} /><Tab active={tab === "calendar"} set={() => { setTab("calendar"); window.history.replaceState(null, "", "/admin#academic-calendar"); }} label="Academic calendar" /><Tab active={tab === "platform"} set={() => setTab("platform")} label="Platform health" /></div>{tab === "schools" && <div className="flex h-9 max-w-sm flex-1 items-center gap-2 rounded-md border border-input bg-background/70 px-3"><Search className="size-4 text-muted-foreground" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search schools or subdomains" className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground" /></div>}</div>  {tab === "schools" && <Directory schools={schools} query={query} setStatus={updateStatus} onDeleted={removeSchool} rootDomain={rootDomain} session={session} />}{tab === "onboarding" && <Onboarding applications={applications} approve={approve} openSignup={() => navigate({ to: "/signup" })} rootDomain={rootDomain} session={session} />}{tab === "calendar" && <AcademicCalendar />}{tab === "platform" && <Health schools={schools} />}</section></div>{creating && <CreateDialog name={name} subdomain={subdomain} color={color} setName={(value) => { setName(value); setSubdomain(slugify(value)); }} setSubdomain={(value) => setSubdomain(slugify(value))} setColor={setColor} close={() => setCreating(false)} submit={createSchool} />}</SchoolShell>;
}

function Directory({ schools, query, setStatus, onDeleted, rootDomain, session }: { schools: School[]; query: string; setStatus: (id: string, status: SchoolStatus, loadedSchool?: School) => void; onDeleted: (school: School) => void; rootDomain: string | null; session: ReturnType<typeof usePlatformSession> }) {
  const navigate = useNavigate();
  const [directorySchools, setDirectorySchools] = useState(schools);
  const [platformToken, setPlatformToken] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [copiedSchoolId, setCopiedSchoolId] = useState("");
  const [statusFilter, setStatusFilter] = useState<"All" | SchoolStatus>("All");
  const [deleteTarget, setDeleteTarget] = useState<School | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [deleting, setDeleting] = useState(false);
  const visibleSchools = directorySchools.filter(
    (school) =>
      (statusFilter === "All" || school.status === statusFilter) &&
      `${school.name} ${school.subdomain}`.toLowerCase().includes(query.trim().toLowerCase()),
  );

  const loadSchools = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await platformApiFetch("/api/platform/schools");
      const payload = await response.json().catch(() => null) as { error?: string; schools?: Array<{ id: string; name: string; subdomain: string; status: string; primaryColor: string; students: number; admins: number }> } | null;
      if (!response.ok) throw new Error(payload?.error ?? "Could not load schools");
      const savedSchools = (payload?.schools ?? []).map((school) => ({
        ...school,
        status: (school.status === "active" ? "Active" : school.status === "suspended" ? "Suspended" : "Trial") as SchoolStatus,
        color: school.primaryColor,
      }));
      setDirectorySchools(savedSchools);
      savedSchools.forEach((school) => setStatus(school.id, school.status, school));
      setLoaded(true);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load schools");
    } finally {
      setLoading(false);
    }
  }, [setStatus]);

  useEffect(() => {
    if (session.authenticated) void loadSchools();
  }, [session.authenticated, loadSchools]);

  async function signInWithPlatformToken(event: FormEvent) {
    event.preventDefault();
    if (await session.signIn(platformToken)) setPlatformToken("");
  }

  async function updateDirectoryStatus(id: string, status: SchoolStatus) {
    try {
      const response = await platformApiFetch(`/api/platform/schools/${encodeURIComponent(id)}/status`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: status.toLowerCase() }),
      });
      const payload = await response.json().catch(() => null) as { error?: string } | null;
      if (!response.ok) throw new Error(payload?.error ?? "Could not update school status");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not update school status");
      return;
    }
    setDirectorySchools((current) => current.map((school) => school.id === id ? { ...school, status } : school));
    setStatus(id, status);
  }

  async function copyTenantLink(school: School) {
    try {
      await navigator.clipboard.writeText(tenantLoginUrl(school.subdomain, rootDomain));
      setCopiedSchoolId(school.id);
      window.setTimeout(() => setCopiedSchoolId(""), 2000);
    } catch {
      setError("Could not copy the tenant link; open it and copy the address manually.");
    }
  }

  async function deleteSchool() {
    if (!deleteTarget || deleteConfirmation !== deleteTarget.name) return;
    setDeleting(true);
    setError("");
    try {
      const response = await platformApiFetch(`/api/platform/schools/${encodeURIComponent(deleteTarget.id)}`, {
        method: "DELETE",
      });
      const payload = await response.json().catch(() => null) as { error?: string } | null;
      if (!response.ok) throw new Error(payload?.error ?? "Could not delete school");
      setDirectorySchools((current) => current.filter((school) => school.id !== deleteTarget.id));
      onDeleted(deleteTarget);
      setDeleteTarget(null);
      setDeleteConfirmation("");
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Could not delete school");
    } finally {
      setDeleting(false);
    }
  }

  return <div>
    {session.checkingSession ? <p className="border-b border-border px-5 py-4 text-sm text-muted-foreground">Checking Super Admin session...</p> : session.authenticated ? (
      <div className="flex flex-col gap-3 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <p className="text-xs text-muted-foreground">{loaded ? `${directorySchools.length} saved schools loaded` : "Loading saved schools..."}</p>
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="school-status-filter">Filter schools by status</label>
          <select
            id="school-status-filter"
            aria-label="Filter schools by status"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as "All" | SchoolStatus)}
            className="h-9 rounded-md border border-input bg-background px-2 text-xs"
          >
            <option>All</option>
            <option>Active</option>
            <option>Trial</option>
            <option>Suspended</option>
          </select>
          <Button
            size="sm"
            variant="outline"
            onClick={() => downloadSchoolDirectoryCsv(visibleSchools, rootDomain)}
            disabled={!visibleSchools.length}
          >
            <Download />Export CSV
          </Button>
          <Button size="sm" variant="outline" onClick={() => void loadSchools()} disabled={loading}>{loading ? "Loading..." : "Refresh schools"}</Button>
          <Button size="sm" variant="ghost" onClick={() => void session.signOut()}>Sign out</Button>
        </div>
      </div>
    ) : (
      <div className="border-b border-border px-5 py-4">
        <p className="mb-3 text-sm text-muted-foreground">Enter the Super Admin token to access platform controls.</p>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <form onSubmit={signInWithPlatformToken} className="flex min-w-0 flex-1 gap-2">
            <input required type="password" autoComplete="off" aria-label="Super Admin token" placeholder="Super Admin token" value={platformToken} onChange={(event) => setPlatformToken(event.target.value)} className="input min-w-0 flex-1" />
            <Button type="submit" variant="outline">Use token</Button>
          </form>
        </div>
      </div>
    )}
    {(error || session.sessionError) && <p role="alert" className="border-b border-destructive/20 bg-destructive/5 px-5 py-3 text-sm text-destructive">{session.sessionError || error}</p>}
    {session.authenticated && <DirectoryTable schools={visibleSchools} setStatus={updateDirectoryStatus} rootDomain={rootDomain} copiedSchoolId={copiedSchoolId} copyTenantLink={copyTenantLink} onDelete={setDeleteTarget} />}
    {!session.authenticated && !session.checkingSession && <p className="px-5 py-10 text-center text-sm text-muted-foreground">Sign in to load schools saved in Neon.</p>}
    {deleteTarget && <DeleteSchoolDialog school={deleteTarget} confirmation={deleteConfirmation} setConfirmation={setDeleteConfirmation} deleting={deleting} onClose={() => { if (!deleting) { setDeleteTarget(null); setDeleteConfirmation(""); } }} onConfirm={() => void deleteSchool()} />}
  </div>;
}

function DirectoryTable({
  schools,
  setStatus,
  rootDomain,
  copiedSchoolId,
  copyTenantLink,
  onDelete,
}: {
  schools: School[];
  setStatus: (id: string, status: SchoolStatus) => void;
  rootDomain: string | null;
  copiedSchoolId: string;
  copyTenantLink: (school: School) => void;
  onDelete: (school: School) => void;
}) {
  return (
    <div className="mobile-cards overflow-x-auto px-3 sm:px-0">
      <table className="w-full min-w-[820px] text-left text-sm">
        <thead className="bg-muted/60 text-xs text-muted-foreground">
          <tr>
            {["School", "Workspace", "Students", "Admins", "Status", "Control"].map((column) => (
              <th key={column} className="px-5 py-3 font-medium">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/70">
          {schools.map((school) => {
            const loginUrl = tenantLoginUrl(school.subdomain, rootDomain);
            return (
              <tr key={school.id} className="hover:bg-muted/30">
                <td className="px-5 py-4">
                  <div className="flex min-w-0 items-center gap-3">
                    <div
                      className="grid size-8 shrink-0 place-items-center rounded-md text-white"
                      style={{ backgroundColor: school.color }}
                    >
                      <Building2 className="size-4" />
                    </div>
                    <span className="min-w-0 break-words font-medium">{school.name}</span>
                  </div>
                </td>
                <td className="px-5 py-4">
                  <div className="flex min-w-0 items-center gap-2">
                    <a
                      href={loginUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="min-w-0 max-w-64 break-all font-mono text-xs text-secondary-foreground underline"
                    >
                      {loginUrl}
                    </a>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Copy ${school.name} tenant login link`}
                      title="Copy tenant login link"
                      onClick={() => copyTenantLink(school)}
                    >
                      {copiedSchoolId === school.id ? <Check /> : <Copy />}
                    </Button>
                    <a
                      href={loginUrl}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`Open ${school.name} tenant login`}
                      title="Open tenant login"
                      className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
                    >
                      <ExternalLink className="size-4" />
                    </a>
                  </div>
                </td>
                <td className="px-5 py-4">{(school.students ?? 0).toLocaleString()}</td>
                <td className="px-5 py-4">{school.admins}</td>
                <td className="px-5 py-4">
                  <Status status={school.status} />
                </td>
                <td className="px-5 py-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={school.status}
                      onChange={(event) =>
                        setStatus(school.id, event.target.value as SchoolStatus)
                      }
                      className="h-8 max-w-full rounded-md border border-input bg-background px-2 text-xs outline-none"
                    >
                      <option>Active</option>
                      <option>Trial</option>
                      <option>Suspended</option>
                    </select>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={`Permanently delete ${school.name}`}
                      title={`Permanently delete ${school.name}`}
                      onClick={() => onDelete(school)}
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {schools.length === 0 && (
        <p className="px-5 py-10 text-center text-sm text-muted-foreground">
          No schools loaded. Enter the platform token above to load saved schools.
        </p>
      )}
    </div>
  );
}

function DeleteSchoolDialog({ school, confirmation, setConfirmation, deleting, onClose, onConfirm }: { school: School; confirmation: string; setConfirmation: (value: string) => void; deleting: boolean; onClose: () => void; onConfirm: () => void }) {
  return <div className="fixed inset-0 z-50 grid place-items-center bg-foreground/40 p-4 backdrop-blur-sm">
    <form role="dialog" aria-modal="true" aria-labelledby="delete-school-title" aria-describedby="delete-school-description" onSubmit={(event) => { event.preventDefault(); onConfirm(); }} className="glass-panel w-full max-w-lg rounded-lg border border-destructive/30 p-6 shadow-2xl">
      <div className="flex items-start gap-3">
        <div className="grid size-10 shrink-0 place-items-center rounded-md bg-destructive/10 text-destructive"><Trash2 className="size-5" /></div>
        <div><h2 id="delete-school-title" className="font-display text-xl font-bold">Permanently delete {school.name}?</h2><p id="delete-school-description" className="mt-2 text-sm text-muted-foreground">This permanently deletes the school, its tenant data, memberships, audit history, and matching onboarding application. This cannot be undone.</p><p className="mt-2 text-sm text-muted-foreground">Platform user accounts are retained, but their access through this school is removed.</p></div>
      </div>
      <label className="mt-5 block text-sm"><span className="mb-1 block text-xs font-medium text-muted-foreground">Type <span className="font-semibold text-foreground">{school.name}</span> to confirm</span><input autoFocus required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} className="h-10 w-full rounded-md border border-input bg-background/70 px-3 text-sm outline-none focus:ring-2 focus:ring-ring" /></label>
      <div className="mt-6 flex justify-end gap-2"><Button type="button" variant="outline" disabled={deleting} onClick={onClose}>Cancel</Button><Button type="submit" variant="destructive" disabled={deleting || confirmation !== school.name}>{deleting ? "Deleting..." : "Delete school permanently"}</Button></div>
    </form>
  </div>;
}
function Onboarding({ applications, approve, openSignup, rootDomain, session }: { applications: Application[]; approve: (application: Application) => void; openSignup: () => void; rootDomain: string | null; session: ReturnType<typeof usePlatformSession> }) {
  const [loading, setLoading] = useState(false);
  const [platformToken, setPlatformToken] = useState("");
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [approvedLoginUrl, setApprovedLoginUrl] = useState("");
  const [invitationNotice, setInvitationNotice] = useState("");
  const [invitationSent, setInvitationSent] = useState(false);
  const [copiedLoginUrl, setCopiedLoginUrl] = useState(false);

  const loadApplications = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await platformApiFetch("/api/platform/applications");
      const payload = await response.json().catch(() => null) as { error?: string; applications?: Array<{ id: string; schoolName: string; subdomain: string; applicant: string; email: string; phone: string | null; submitted: string; reviewedAt: string | null; color: string; status: "pending" | "approved" | "rejected" | "cancelled" }> } | null;
      if (!response.ok) throw new Error(payload?.error ?? "Could not load applications");
      for (const item of payload?.applications ?? []) {
        const statuses = { pending: "Pending", approved: "Approved", rejected: "Rejected", cancelled: "Cancelled" } as const;
        approve({ ...item, submitted: new Date(item.submitted).toLocaleString(), status: statuses[item.status] });
      }
      setLoaded(true);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load applications");
    } finally {
      setLoading(false);
    }
  }, [approve]);

  useEffect(() => {
    if (session.authenticated) void loadApplications();
  }, [session.authenticated, loadApplications]);

  async function signInWithPlatformToken(event: FormEvent) {
    event.preventDefault();
    if (await session.signIn(platformToken)) setPlatformToken("");
  }

  async function approveApplication(application: Application) {
    setApprovingId(application.id);
    setError("");
    try {
      const response = await platformApiFetch(`/api/platform/applications/${encodeURIComponent(application.id)}/approve`, {
        method: "POST",
      });
      const payload = await response.json().catch(() => null) as {
        error?: string;
        school?: { tenantLoginUrl?: string | null };
        invitation?: { sent: boolean; error?: string };
      } | null;
      if (!response.ok) throw new Error(payload?.error ?? "Could not approve this application");
      setApprovedLoginUrl(payload?.school?.tenantLoginUrl ?? "");
      setInvitationSent(payload?.invitation?.sent ?? false);
      setInvitationNotice(payload?.invitation?.sent
        ? `Invitation email sent to ${application.email}.`
        : `Tenant approved, but the invitation email was not sent. ${payload?.invitation?.error ?? "Use the activation link below to invite the school admin manually."}`);
      setCopiedLoginUrl(false);
      approve({ ...application, status: "Approved" });
      await loadApplications();
    } catch (approvalError) {
      setError(approvalError instanceof Error ? approvalError.message : "Could not approve this application");
    } finally {
      setApprovingId(null);
    }
  }

  async function copyApprovedLoginUrl() {
    try {
      await navigator.clipboard.writeText(approvedLoginUrl);
      setCopiedLoginUrl(true);
    } catch {
      setError("Could not copy the login link; select and copy it manually.");
    }
  }

  return <div>
    <div className="flex items-center justify-between border-b border-border px-5 py-4">
      <div><h2 className="font-display text-lg font-bold">School sign-ups</h2><p className="mt-1 text-xs text-muted-foreground">Review contact and registration details for pending and previously reviewed applications.</p></div>
      <Button size="sm" variant="outline" onClick={openSignup}><Mail />Open onboarding</Button>
    </div>
    {session.checkingSession ? <p className="border-b border-border px-5 py-4 text-sm text-muted-foreground">Checking Super Admin session...</p> : session.authenticated ? (
      <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3">
        <p className="text-xs text-muted-foreground">{loaded ? `${applications.filter((application) => application.status === "Pending").length} pending · ${applications.length} total sign-ups` : "Loading applications..."}</p>
        <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => void loadApplications()} disabled={loading}>{loading ? "Loading..." : "Refresh queue"}</Button><Button size="sm" variant="ghost" onClick={() => void session.signOut()}>Sign out</Button></div>
      </div>
    ) : (
      <div className="border-b border-border px-5 py-4">
        <p className="mb-3 text-sm text-muted-foreground">Enter the Super Admin token to access platform controls.</p>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <form onSubmit={signInWithPlatformToken} className="flex min-w-0 flex-1 gap-2">
            <input required type="password" autoComplete="off" aria-label="Super Admin token" placeholder="Super Admin token" value={platformToken} onChange={(event) => setPlatformToken(event.target.value)} className="input min-w-0 flex-1" />
            <Button type="submit" variant="outline">Use token</Button>
          </form>
        </div>
      </div>
    )}
    {(error || session.sessionError) && <p role="alert" className="border-b border-destructive/20 bg-destructive/5 px-5 py-3 text-sm text-destructive">{session.sessionError || error}</p>}
    {invitationNotice && <div role="status" className={cn("flex flex-col gap-3 border-b px-5 py-4 sm:flex-row sm:items-center sm:justify-between", invitationSent ? "border-emerald-500/20 bg-emerald-500/5" : "border-amber-500/20 bg-amber-500/5")}><div><p className={cn("text-sm font-medium", invitationSent ? "text-emerald-800" : "text-amber-800")}>{invitationNotice}</p>{approvedLoginUrl && <a href={approvedLoginUrl} className="mt-1 block break-all text-sm text-secondary-foreground underline">{approvedLoginUrl}</a>}</div>{approvedLoginUrl && <Button size="sm" variant="outline" onClick={() => void copyApprovedLoginUrl()}>{copiedLoginUrl ? <Check /> : <Copy />}{copiedLoginUrl ? "Copied" : "Copy link"}</Button>}</div>}
    <div className="divide-y divide-border/70">
      {session.authenticated && applications.map((application) => <article key={application.id} className="flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"><div className="flex items-center gap-3"><div className="grid size-10 place-items-center rounded-md text-white" style={{ backgroundColor: application.color }}><Building2 className="size-4" /></div><div><p className="font-medium">{application.schoolName} <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">{application.status}</span></p><p className="mt-0.5 text-xs text-muted-foreground"><a href={tenantLoginUrl(application.subdomain, rootDomain)} target="_blank" rel="noreferrer" className="underline">{application.subdomain}</a> · Submitted {application.submitted}{application.reviewedAt && ` · Reviewed ${new Date(application.reviewedAt).toLocaleString()}`}</p><p className="mt-1 text-xs text-secondary-foreground">Contact: {application.applicant} · <a href={`mailto:${application.email}`} className="underline">{application.email}</a>{application.phone && <> · <a href={`tel:${application.phone}`} className="underline">{application.phone}</a></>}</p></div></div>{application.status === "Pending" ? <Button size="sm" disabled={approvingId === application.id} onClick={() => void approveApplication(application)}><CheckCircle2 />{approvingId === application.id ? "Approving..." : "Approve tenant"}</Button> : application.status === "Approved" ? <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700"><CheckCircle2 className="size-4" />Tenant created</span> : null}</article>)}
      {session.authenticated && loaded && applications.length === 0 && <p className="px-5 py-10 text-center text-sm text-muted-foreground">No school sign-ups have been received.</p>}
    </div>
  </div>;
}
function AcademicCalendar() {
  type CalendarTerm = { id: string; name: string; starts_on: string; ends_on: string; is_active: boolean; dates_configured: boolean };
  type CalendarYear = { id: string; name: string; starts_on: string; ends_on: string; is_current: boolean; terms: CalendarTerm[] };
  type CalendarSchool = { id: string; name: string; subdomain: string; years: CalendarYear[] };
  const [schools, setSchools] = useState<CalendarSchool[]>([]);
  const [yearName, setYearName] = useState("");
  const [yearStart, setYearStart] = useState("");
  const [yearEnd, setYearEnd] = useState("");
  const [addingTerm, setAddingTerm] = useState<{ yearId: string; nextTerm: number } | null>(null);
  const [termStart, setTermStart] = useState("");
  const [termEnd, setTermEnd] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const sharedYears = new Map<string, {
    year: CalendarYear;
    schools: Set<string>;
    dateRanges: Set<string>;
    terms: Map<string, { term: CalendarTerm; schools: Set<string>; dateRanges: Set<string> }>;
  }>();

  for (const school of schools) {
    for (const year of school.years) {
      const group = sharedYears.get(year.name);
      if (group) {
        group.schools.add(school.id);
        if (year.terms.length > group.year.terms.length) group.year = year;
        group.dateRanges.add(`${year.starts_on.slice(0, 10)}|${year.ends_on.slice(0, 10)}`);
      } else {
        sharedYears.set(year.name, {
          year,
          schools: new Set([school.id]),
          dateRanges: new Set([`${year.starts_on.slice(0, 10)}|${year.ends_on.slice(0, 10)}`]),
          terms: new Map(),
        });
      }
      const yearGroup = sharedYears.get(year.name)!;
      for (const term of year.terms) {
        const termGroup = yearGroup.terms.get(term.name);
        const dateRange = `${term.starts_on.slice(0, 10)}|${term.ends_on.slice(0, 10)}`;
        if (termGroup) {
          termGroup.schools.add(school.id);
          termGroup.dateRanges.add(dateRange);
          if (term.is_active) termGroup.term = term;
        } else {
          yearGroup.terms.set(term.name, {
            term,
            schools: new Set([school.id]),
            dateRanges: new Set([dateRange]),
          });
        }
      }
    }
  }

  const load = useCallback(async () => {
    setError("");
    try {
      const response = await platformApiFetch("/api/platform/academic-calendar");
      const payload = await response.json().catch(() => null) as { schools?: CalendarSchool[]; error?: string } | null;
      if (!response.ok) throw new Error(payload?.error ?? "Could not load academic calendars");
      setSchools(payload?.schools ?? []);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load academic calendars");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function runAction(body: Record<string, unknown>, success: string): Promise<boolean> {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await platformApiFetch("/api/platform/academic-calendar", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const payload = await response.json().catch(() => null) as { error?: string } | null;
      if (!response.ok) throw new Error(payload?.error ?? "Calendar action failed");
      setNotice(success);
      await load();
      return true;
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Calendar action failed");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function createYear(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const saved = await runAction({
      action: "create_year",
      name: yearName.trim(),
      starts_on: yearStart,
      ends_on: yearEnd,
      is_current: false,
    }, "Academic year added to schools that were missing it.");
    if (saved) {
      setYearName("");
      setYearStart("");
      setYearEnd("");
    }
  }

  async function createTerm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!addingTerm) return;
    const saved = await runAction({
      action: "create_term",
      year_id: addingTerm.yearId,
      term_number: addingTerm.nextTerm,
      starts_on: termStart,
      ends_on: termEnd,
    }, `Term ${addingTerm.nextTerm} added to schools that were missing it.`);
    if (saved) {
      setAddingTerm(null);
      setTermStart("");
      setTermEnd("");
    }
  }

  function isYearActiveEverywhere(year: CalendarYear) {
    const matches = schools.flatMap((school) =>
      school.years.filter((candidate) => candidate.name === year.name),
    );
    return matches.length === schools.length && matches.every((candidate) => candidate.is_current);
  }

  function nextSharedTermNumber(year: CalendarYear) {
    const group = sharedYears.get(year.name);
    for (let number = 1; number <= 3; number += 1) {
      if ((group?.terms.get(`Term ${number}`)?.schools.size ?? 0) < schools.length) return number;
    }
    return 0;
  }

  return <div className="p-5">
    {(error || notice) && <p role="status" className={cn("mb-4 rounded-md border px-4 py-3 text-sm", error ? "border-destructive/20 bg-destructive/5 text-destructive" : "border-emerald-500/20 bg-emerald-500/5 text-emerald-700")}>{error || notice}</p>}
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(280px,360px)]">
      <div className="rounded-lg border border-border p-4">
        <h2 className="font-display text-lg font-bold">Shared academic calendar</h2>
        <p className="mt-1 text-sm text-muted-foreground">Academic years and terms are added to every school. New schools inherit the shared calendar. Setting an active year or term applies it across all schools.</p>
        <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={(event) => void createYear(event)}>
          <Field label="Academic year"><input className="input" required minLength={2} value={yearName} onChange={(event) => setYearName(event.target.value)} placeholder="2027/2028" /></Field>
          <Field label="Academic year starts"><input className="input" required type="date" value={yearStart} onChange={(event) => setYearStart(event.target.value)} /></Field>
          <Field label="Academic year ends"><input className="input" required type="date" value={yearEnd} onChange={(event) => setYearEnd(event.target.value)} /></Field>
          <Button className="sm:col-span-2" type="submit" disabled={saving}><CalendarDays />Add academic year</Button>
        </form>
      </div>

      <div className="rounded-lg border border-border p-4">
        <h2 className="font-display text-lg font-bold">Shared school calendar</h2>
        <p className="mt-1 text-xs text-muted-foreground">Each year and term appears once here. Changes apply across all {schools.length} schools.</p>
        <div className="mt-3 max-h-[520px] space-y-4 overflow-auto">
          {[...sharedYears.values()].map(({ year, schools: yearSchools, dateRanges, terms }) => (
            <article key={year.name} className="rounded-md border border-border p-3">
                <div className="mt-1">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium">{year.name}{isYearActiveEverywhere(year) && " · Active for all schools"}</p>
                      <p className="text-xs text-muted-foreground">
                        Configured for {yearSchools.size} of {schools.length} schools
                        {dateRanges.size > 1 ? " · Existing date ranges differ by school" : ` · ${year.starts_on.slice(0, 10)} to ${year.ends_on.slice(0, 10)}`}
                      </p>
                    </div>
                    <Button size="sm" variant="ghost" disabled={saving || isYearActiveEverywhere(year)} onClick={() => void runAction({ action: "set_active_year", year_id: year.id }, "Active academic year updated for all schools.")}>{isYearActiveEverywhere(year) ? "Active everywhere" : "Set active everywhere"}</Button>
                  </div>
                  <ul className="mt-2 space-y-2">
                    {[...terms.values()].map(({ term, schools: termSchools, dateRanges: termDateRanges }) => {
                      const activeEverywhere =
                        termSchools.size === schools.length &&
                        schools.every((school) => school.years
                          .filter((candidate) => candidate.name === year.name)
                          .some((candidate) => candidate.terms.some((item) => item.name === term.name && item.is_active)));
                      return (
                        <li key={term.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span>
                            {term.name} · {termDateRanges.size === 1 && term.dates_configured
                              ? `${term.starts_on.slice(0, 10)} to ${term.ends_on.slice(0, 10)}`
                              : termDateRanges.size > 1 ? "dates vary by school" : "dates need school configuration"}
                            {termSchools.size !== schools.length &&
                              ` · configured for ${termSchools.size}/${schools.length} schools`}
                          </span>
                          <Button size="sm" variant="outline" disabled={saving || activeEverywhere} onClick={() => void runAction({ action: "set_active_term", term_id: term.id }, "Active term selected for all schools. Schools can now configure their own term dates.")}>{activeEverywhere ? "Active everywhere" : "Set active everywhere"}</Button>
                        </li>
                      );
                    })}
                  </ul>
                  {nextSharedTermNumber(year) > 0 && (
                    <>
                    <Button
                      size="sm"
                      variant="outline"
                      className="mt-2"
                      disabled={saving}
                      onClick={() =>
                        void runAction(
                          {
                            action: "set_active_term",
                            year_id: year.id,
                            term_number: nextSharedTermNumber(year),
                          },
                          `Term ${nextSharedTermNumber(year)} activated for all schools. School admins can configure their own dates.`,
                        )
                      }
                    >
                      Set Term {nextSharedTermNumber(year)} active; schools configure dates
                    </Button>
                    {addingTerm?.yearId === year.id ? (
                      <form className="mt-3 grid gap-2 rounded-md border border-border p-3 sm:grid-cols-2" onSubmit={(event) => void createTerm(event)}>
                        <p className="text-sm font-medium sm:col-span-2">Term {addingTerm.nextTerm} dates for schools missing that term</p>
                        <Field label="Starts"><input className="input" required type="date" min={year.starts_on.slice(0, 10)} max={year.ends_on.slice(0, 10)} value={termStart} onChange={(event) => setTermStart(event.target.value)} /></Field>
                        <Field label="Ends"><input className="input" required type="date" min={year.starts_on.slice(0, 10)} max={year.ends_on.slice(0, 10)} value={termEnd} onChange={(event) => setTermEnd(event.target.value)} /></Field>
                        <div className="flex gap-2 sm:col-span-2">
                          <Button type="submit" size="sm" disabled={saving}>{saving ? "Saving..." : `Add Term ${addingTerm.nextTerm}`}</Button>
                          <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => setAddingTerm(null)}>Cancel</Button>
                        </div>
                      </form>
                    ) : (
                      <Button size="sm" variant="outline" className="mt-2" disabled={saving} onClick={() => {
                        setAddingTerm({ yearId: year.id, nextTerm: nextSharedTermNumber(year) });
                        setTermStart("");
                        setTermEnd("");
                      }}>
                        <Plus />Add or complete Term {nextSharedTermNumber(year)}
                      </Button>
                    )}
                    </>
                  )}
                  {terms.size > 0 && nextSharedTermNumber(year) > 0 && <p className="mt-2 text-xs text-muted-foreground">Term dates are added only where missing; existing school term dates and linked records are preserved.</p>}
                  {terms.size === 0 && <p className="mt-2 text-xs text-muted-foreground">Add term dates here; they will be created for every school.</p>}
                  {yearSchools.size !== schools.length && <p className="mt-2 text-xs text-amber-700">Missing years are added automatically when you activate this year.</p>}
                  {nextSharedTermNumber(year) === 0 && <p className="mt-2 text-xs text-muted-foreground">All three terms are configured across schools.</p>}
                </div>
            </article>
          ))}
          {schools.length === 0 && <p className="text-sm text-muted-foreground">No schools loaded.</p>}
        </div>
      </div>
    </div>
  </div>;
}

function Health({ schools }: { schools: School[] }) { return <div className="p-5"><div className="grid gap-4 md:grid-cols-3"><HealthCard icon={Activity} title="Platform API" value="Operational" note="Tenant and platform endpoint checks ready" tone="good" /><HealthCard icon={Clock3} title="Audit coverage" value="Enabled" note="Schools, payments, and reconciliation events" tone="good" /><HealthCard icon={Eye} title="Suspended tenants" value={String(schools.filter((school) => school.status === "Suspended").length)} note="Blocked from normal school access" tone="warning" /></div><div className="mt-5 rounded-lg border border-border bg-background/60 p-4"><h2 className="font-display text-lg font-bold">Platform safeguards</h2><ul className="mt-3 space-y-2 text-sm text-muted-foreground"><li>• School tenants are separated by school ID and database policies.</li><li>• Super Admin workspaces remain separate from normal school administration.</li><li>• School suspension becomes enforceable at sign-in once server-side authentication is connected.</li></ul></div></div>; }
function CreateDialog({ name, subdomain, color, setName, setSubdomain, setColor, close, submit }: { name: string; subdomain: string; color: string; setName: (value: string) => void; setSubdomain: (value: string) => void; setColor: (value: string) => void; close: () => void; submit: (event: FormEvent) => void }) { return <div className="fixed inset-0 z-50 grid place-items-center bg-foreground/30 p-4 backdrop-blur-sm"><form onSubmit={submit} className="glass-panel w-full max-w-md rounded-lg p-6 shadow-2xl"><div className="flex items-start justify-between gap-4"><div><h2 className="font-display text-xl font-bold">Create school tenant</h2><p className="mt-1 text-sm text-muted-foreground">Creates a trial workspace and first School Admin seat.</p></div><Button type="button" variant="ghost" size="icon" onClick={close} aria-label="Close"><X /></Button></div><Field label="School name"><input required value={name} onChange={(event) => setName(event.target.value)} placeholder="Sunrise International School" className="input" /></Field><Field label="Subdomain"><div className="flex h-10 items-center rounded-md border border-input bg-background/70"><input required value={subdomain} onChange={(event) => setSubdomain(event.target.value)} placeholder="sunrise" className="min-w-0 flex-1 bg-transparent px-3 text-sm outline-none" /><span className="pr-3 text-xs text-muted-foreground">.yourdomain.com</span></div></Field><Field label="Primary colour"><div className="flex h-10 items-center gap-3 rounded-md border border-input bg-background/70 px-3"><input type="color" value={color} onChange={(event) => setColor(event.target.value)} className="size-6 cursor-pointer rounded border-0 bg-transparent p-0" /><span className="font-mono text-sm uppercase">{color}</span></div></Field><div className="mt-6 flex justify-end gap-2"><Button type="button" variant="outline" onClick={close}>Cancel</Button><Button type="submit"><UserPlus />Create tenant</Button></div></form></div>; }
function Tab({ active, set, label }: { active: boolean; set: () => void; label: string }) { return <button type="button" onClick={set} className={cn("rounded px-3 py-1.5 text-xs font-medium transition-colors", active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>{label}</button>; }
function Status({ status }: { status: SchoolStatus }) { return <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-xs font-medium", status === "Active" ? "bg-emerald-500/10 text-emerald-700" : status === "Suspended" ? "bg-rose-500/10 text-rose-700" : "bg-amber-500/10 text-amber-700")}><CheckCircle2 className="size-3.5" />{status}</span>; }
function HealthCard({ icon: Icon, title, value, note, tone }: { icon: typeof Activity; title: string; value: string; note: string; tone: "good" | "warning" }) { return <article className="rounded-lg border border-border bg-background/60 p-4"><Icon className={cn("size-5", tone === "good" ? "text-emerald-700" : "text-amber-600")} /><p className="mt-3 text-xs font-medium text-muted-foreground">{title}</p><p className="mt-1 font-display text-xl">{value}</p><p className="mt-1 text-xs text-secondary-foreground">{note}</p></article>; }
function Metric({ label, value, note }: { label: string; value: string; note: string }) { return <article className="glass-panel rounded-lg p-5"><p className="text-xs font-medium text-muted-foreground">{label}</p><p className="mt-2 font-display text-3xl">{value}</p><p className="mt-1 text-xs text-secondary-foreground">{note}</p></article>; }
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="mt-4 block text-sm"><span className="mb-1.5 block text-xs font-medium text-muted-foreground">{label}</span>{children}</label>; }
