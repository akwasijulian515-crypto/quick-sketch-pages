import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  BadgeDollarSign,
  BarChart3,
  BookOpenCheck,
  CalendarCheck,
  GraduationCap,
  RefreshCcw,
  School,
  UsersRound,
} from "lucide-react";

import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/demo")({
  head: () => ({ meta: [{ title: "Try Klasora — Demo workspace" }] }),
  component: DemoPage,
});

const roles = [
  { id: "school_admin", label: "School Admin", icon: School, color: "#1f5c3b" },
  { id: "teacher", label: "Teacher", icon: GraduationCap, color: "#6a4b32" },
  { id: "finance", label: "Finance", icon: BadgeDollarSign, color: "#315f78" },
  { id: "parent", label: "Parent", icon: UsersRound, color: "#7a5b84" },
] as const;

type RoleId = (typeof roles)[number]["id"];

type Student = {
  id: number;
  name: string;
  admission: string;
  className: string;
  attendance: number;
  average: number;
  balance: number;
};

const seedStudents: Student[] = [
  { id: 1, name: "Ama Mensah", admission: "DEMO-025", className: "Basic 5", attendance: 58, average: 85, balance: 420 },
  { id: 2, name: "Kojo Boateng", admission: "DEMO-026", className: "Basic 5", attendance: 55, average: 78, balance: 180 },
  { id: 3, name: "Esi Addo", admission: "DEMO-027", className: "Basic 4", attendance: 60, average: 91, balance: 0 },
];

const DEMO_KEY = "klasora-demo-v1";
const DEMO_MAX_IDLE_MS = 30 * 60 * 1000;

function DemoPage() {
  const [role, setRole] = useState<RoleId>("school_admin");
  const [students, setStudents] = useState<Student[]>(seedStudents);
  const [notice, setNotice] = useState("Fictional demo workspace — changes reset automatically.");
  const [lastActive, setLastActive] = useState(Date.now());
  const [newName, setNewName] = useState("");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(DEMO_KEY);
      if (saved) {
        const state = JSON.parse(saved) as { students?: Student[]; role?: RoleId; savedAt?: number };
        if (state.savedAt && Date.now() - state.savedAt < DEMO_MAX_IDLE_MS) {
          if (Array.isArray(state.students)) setStudents(state.students);
          if (roles.some((item) => item.id === state.role)) setRole(state.role as RoleId);
        } else {
          localStorage.removeItem(DEMO_KEY);
        }
      }
    } catch {
      localStorage.removeItem(DEMO_KEY);
    }

    const keepAlive = () => setLastActive(Date.now());
    window.addEventListener("pointerdown", keepAlive);
    window.addEventListener("keydown", keepAlive);
    return () => {
      window.removeEventListener("pointerdown", keepAlive);
      window.removeEventListener("keydown", keepAlive);
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (Date.now() - lastActive >= DEMO_MAX_IDLE_MS) resetDemo();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [lastActive]);

  useEffect(() => {
    localStorage.setItem(DEMO_KEY, JSON.stringify({ students, role, savedAt: Date.now() }));
  }, [students, role]);

  function resetDemo() {
    setStudents(seedStudents);
    setRole("school_admin");
    setLastActive(Date.now());
    setNotice("Demo reset to the original fictional school data.");
    localStorage.removeItem(DEMO_KEY);
  }

  function addStudent() {
    const name = newName.trim();
    if (!name) return;
    setStudents((current) => [
      ...current,
      {
        id: Date.now(),
        name,
        admission: `DEMO-${String(current.length + 28).padStart(3, "0")}`,
        className: "Basic 5",
        attendance: 60,
        average: 80,
        balance: 300,
      },
    ]);
    setNewName("");
    setNotice(`${name} was added to the demo school.`);
  }

  function recordPayment(studentId: number) {
    setStudents((current) => current.map((student) =>
      student.id === studentId ? { ...student, balance: Math.max(0, student.balance - 100) } : student,
    ));
    setNotice("Fictional GHS 100 payment recorded and receipt created.");
  }

  const selectedRole = roles.find((item) => item.id === role) ?? roles[0];
  const totalBalance = useMemo(() => students.reduce((total, student) => total + student.balance, 0), [students]);

  return (
    <main className="min-h-screen bg-background font-body text-foreground">
      <header className="border-b border-border bg-background">
        <nav className="mx-auto flex min-h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <Link to="/" className="flex items-center gap-2.5" aria-label="Klasora home">
            <img src="/brand/klasora-logo-horizontal.png" alt="Klasora" className="h-9 w-auto" />
          </Link>
          <div className="flex items-center gap-2">
            <span className="hidden text-xs text-muted-foreground sm:inline">Fictional data</span>
            <Button variant="outline" onClick={resetDemo}><RefreshCcw className="size-4" />Reset demo</Button>
          </div>
        </nav>
      </header>

      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-5 border-b border-border pb-6 md:flex-row md:items-end">
          <div>
            <p className="text-xs font-semibold uppercase text-primary">Try Klasora</p>
            <h1 className="mt-2 font-display text-3xl font-bold">Demonstration School</h1>
            <p className="mt-2 text-sm text-muted-foreground">Explore the real workflows using fictional learners and finances.</p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            {roles.map((item) => {
              const Icon = item.icon;
              const active = role === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setRole(item.id)}
                  className="flex min-h-10 items-center justify-center gap-2 rounded-md border px-3 text-sm font-medium transition-colors"
                  style={active ? { backgroundColor: item.color, borderColor: item.color, color: "white" } : undefined}
                >
                  <Icon className="size-4" />{item.label}
                </button>
              );
            })}
          </div>
        </div>

        <p role="status" className="mt-5 rounded-md border border-border bg-muted/25 px-4 py-3 text-sm">{notice}</p>

        <section className="mt-5 grid gap-4 md:grid-cols-3">
          <article className="rounded-lg border border-border p-5"><UsersRound className="size-5 text-primary" /><p className="mt-4 text-xs text-muted-foreground">Learners</p><p className="mt-1 text-2xl font-bold">{students.length}</p></article>
          <article className="rounded-lg border border-border p-5"><CalendarCheck className="size-5 text-primary" /><p className="mt-4 text-xs text-muted-foreground">Attendance today</p><p className="mt-1 text-2xl font-bold">96%</p></article>
          <article className="rounded-lg border border-border p-5"><BadgeDollarSign className="size-5 text-primary" /><p className="mt-4 text-xs text-muted-foreground">Outstanding fees</p><p className="mt-1 text-2xl font-bold">GHS {totalBalance}</p></article>
        </section>

        <section className="mt-5 grid gap-5 lg:grid-cols-[1.4fr_1fr]">
          <div className="rounded-lg border border-border">
            <div className="border-b border-border px-5 py-4"><h2 className="font-display text-lg font-bold">Learner workspace</h2></div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs text-muted-foreground"><tr><th className="px-5 py-3">Learner</th><th className="px-5 py-3">Class</th><th className="px-5 py-3">Average</th><th className="px-5 py-3">Balance</th><th className="px-5 py-3 text-right">Action</th></tr></thead>
                <tbody>
                  {students.map((student) => (
                    <tr key={student.id} className="border-b border-border last:border-0">
                      <td className="px-5 py-4"><p className="font-medium">{student.name}</p><p className="text-xs text-muted-foreground">{student.admission}</p></td>
                      <td className="px-5 py-4">{student.className}</td><td className="px-5 py-4">{student.average}%</td><td className="px-5 py-4">GHS {student.balance}</td>
                      <td className="px-5 py-4 text-right">
                        {(role === "finance" || role === "school_admin") && student.balance > 0 ? (
                          <Button size="sm" variant="outline" onClick={() => recordPayment(student.id)}>Record GHS 100</Button>
                        ) : <span className="text-xs text-muted-foreground">View only</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <aside className="space-y-4">
            {role === "school_admin" && (
              <div className="rounded-lg border border-border p-5"><h2 className="font-display font-bold">Quick school admin action</h2><div className="mt-4 flex gap-2"><input value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="Fictional learner name" className="min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm" /><Button onClick={addStudent}>Add learner</Button></div></div>
            )}
            {role === "teacher" && (
              <div className="rounded-lg border border-border p-5"><h2 className="font-display font-bold">Teacher tools</h2><p className="mt-2 text-sm text-muted-foreground">Attendance and marks are ready to explore in this demo. Try the learner list to review class progress.</p><Button className="mt-4" variant="outline" onClick={() => setNotice("Fictional attendance register opened for Basic 5.")}><CalendarCheck className="size-4" />Open attendance</Button></div>
            )}
            {role === "finance" && (
              <div className="rounded-lg border border-border p-5"><h2 className="font-display font-bold">Finance desk</h2><p className="mt-2 text-sm text-muted-foreground">Record a demonstration fee payment and watch the balance update.</p><BadgeDollarSign className="mt-4 size-5 text-primary" /></div>
            )}
            {role === "parent" && (
              <div className="rounded-lg border border-border p-5"><h2 className="font-display font-bold">Parent view</h2><p className="mt-2 text-sm text-muted-foreground">Ama Mensah: 58 attendance days, 85% average, GHS {students[0]?.balance ?? 0} outstanding.</p><BarChart3 className="mt-4 size-5 text-primary" /></div>
            )}
            <div className="rounded-lg border border-border p-5"><BookOpenCheck className="size-5 text-primary" /><p className="mt-3 text-sm"><strong>{selectedRole.label}</strong> demo session. All changes stay in this browser and reset after 30 minutes of inactivity.</p></div>
          </aside>
        </section>
      </div>
    </main>
  );
}
