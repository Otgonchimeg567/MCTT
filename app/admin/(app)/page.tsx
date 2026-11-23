import Link from "next/link";
import { requireMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getDepartments, getTeam } from "@/lib/work/queries";
import { addDays, fmtDate, fmtHours, isISODate, todayISO } from "@/lib/work/format";
import { roleLabels, taskStatusLabels, taskStatusTone, type TaskStatus } from "@/lib/work/labels";
import { AField, AInput, ASelect, Badge, Card, EmptyState, FilterBar, Notice, PageHeader, Progress, StatCard, Table, Td, Th, btn } from "@/components/admin/ui";
import { daysUntil, getExpiringDocuments } from "@/lib/hr/queries";
import { EXPIRY_WARN_DAYS } from "@/lib/hr/labels";
import { getT } from "@/lib/i18n/server";

type SP = Promise<{ from?: string; to?: string; dept?: string; emp?: string; denied?: string }>;

type LogRow = { profile_id: string; log_date: string; hours: number };
type TaskRow = { id: string; title: string; assignee_id: string | null; status: TaskStatus; due_date: string | null };

export default async function DashboardPage({ searchParams }: { searchParams: SP }) {
  const me = await requireMe();
  const t = await getT();
  const fmtH = (n: number) => fmtHours(n, t("ц"));
  const sp = await searchParams;
  const today = todayISO();
  const from = sp.from && isISODate(sp.from) ? sp.from : addDays(today, -6);
  const to = sp.to && isISODate(sp.to) ? sp.to : today;

  const [team, departments, expiring] = await Promise.all([
    getTeam(me),
    getDepartments(),
    // HR tables may not exist yet (migration not run) — the dashboard must still load.
    me.role === "admin" ? getExpiringDocuments(8).catch(() => []) : Promise.resolve([]),
  ]);
  const scoped = team.filter((p) => (!sp.dept || p.departmentId === sp.dept) && (!sp.emp || p.id === sp.emp));
  const ids = scoped.map((p) => p.id);

  const supabase = await createClient();
  const [logsRes, todayRes, tasksRes] = await Promise.all([
    ids.length
      ? supabase.from("work_logs").select("profile_id, log_date, hours").in("profile_id", ids).gte("log_date", from).lte("log_date", to).returns<LogRow[]>()
      : Promise.resolve({ data: [] as LogRow[], error: null }),
    ids.length
      ? supabase.from("work_logs").select("id", { count: "exact", head: true }).in("profile_id", ids).eq("log_date", today)
      : Promise.resolve({ count: 0, error: null }),
    ids.length
      ? supabase.from("tasks").select("id, title, assignee_id, status, due_date").in("assignee_id", ids).returns<TaskRow[]>()
      : Promise.resolve({ data: [] as TaskRow[], error: null }),
  ]);
  if (logsRes.error || tasksRes.error || todayRes.error) throw logsRes.error ?? tasksRes.error ?? todayRes.error;

  const logs = logsRes.data ?? [];
  const tasks = tasksRes.data ?? [];
  const isOverdue = (task: TaskRow) => !!task.due_date && task.due_date < today && task.status !== "done";
  const inProgress = tasks.filter((task) => task.status === "in_progress").length;
  const overdue = tasks.filter(isOverdue);
  const totalHours = logs.reduce((s, l) => s + Number(l.hours), 0);

  const perPerson = scoped.map((p) => {
    const mine = tasks.filter((task) => task.assignee_id === p.id);
    const done = mine.filter((task) => task.status === "done").length;
    return {
      person: p,
      hours: logs.filter((l) => l.profile_id === p.id).reduce((s, l) => s + Number(l.hours), 0),
      logCount: logs.filter((l) => l.profile_id === p.id).length,
      total: mine.length,
      done,
      overdue: mine.filter(isOverdue).length,
      progress: mine.length ? (done / mine.length) * 100 : 0,
    };
  });

  const perDept =
    me.role === "admin"
      ? departments
          .map((d) => {
            const rows = perPerson.filter((r) => r.person.departmentId === d.id);
            const total = rows.reduce((s, r) => s + r.total, 0);
            const done = rows.reduce((s, r) => s + r.done, 0);
            return { name: d.name, people: rows.length, hours: rows.reduce((s, r) => s + r.hours, 0), total, done, progress: total ? (done / total) * 100 : 0 };
          })
          .filter((d) => d.people > 0)
      : [];

  const scopeLabel = me.role === "admin" ? "Байгууллага" : me.role === "manager" ? "Миний баг" : "Миний ажил";

  return (
    <>
      <PageHeader
        title={t("Сайн байна уу, {name}", { name: me.fullName.split(" ")[0] })}
        description={`${t(scopeLabel)} · ${t(roleLabels[me.role])} · ${fmtDate(from)} – ${fmtDate(to)}`}
        actions={
          <>
            <Link href="/admin/work-logs" className={btn.primary}>
              + {t("Ажлын бүртгэл")}
            </Link>
            {me.role !== "employee" && (
              <Link href="/admin/tasks" className={btn.outline}>
                + {t("Даалгавар")}
              </Link>
            )}
          </>
        }
      />

      {sp.denied && (
        <div className="pb-5">
          <Notice tone="amber">Танд тэр хуудсыг үзэх эрх байхгүй байна.</Notice>
        </div>
      )}

      <FilterBar resetHref="/admin">
        <AField label="Эхлэх огноо">
          <AInput type="date" name="from" defaultValue={from} />
        </AField>
        <AField label="Дуусах огноо">
          <AInput type="date" name="to" defaultValue={to} />
        </AField>
        {me.role === "admin" && (
          <AField label="Хэлтэс">
            <ASelect name="dept" defaultValue={sp.dept ?? ""}>
              <option value="">{t("Бүх хэлтэс")}</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </ASelect>
          </AField>
        )}
        {me.role !== "employee" && (
          <AField label="Ажилтан">
            <ASelect name="emp" defaultValue={sp.emp ?? ""}>
              <option value="">{t("Бүх ажилтан")}</option>
              {team.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName}
                </option>
              ))}
            </ASelect>
          </AField>
        )}
      </FilterBar>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Өнөөдрийн бүртгэл" value={todayRes.count ?? 0} hint={fmtDate(today)} />
        <StatCard label="Хийгдэж буй даалгавар" value={inProgress} tone="amber" />
        <StatCard label="Хугацаа хэтэрсэн" value={overdue.length} tone={overdue.length ? "red" : "green"} />
        <StatCard label="Зарцуулсан цаг" value={fmtH(totalHours)} hint="Сонгосон хугацаанд" tone="green" />
      </div>

      <div className="grid gap-6 pt-6 xl:grid-cols-[1.6fr_1fr]">
        <Card title={me.role === "employee" ? "Миний явц" : "Ажилтны явц"}>
          {perPerson.length === 0 ? (
            <EmptyState title="Ажилтан олдсонгүй" description="Шүүлтүүрээ өөрчилж үзнэ үү." />
          ) : (
            <Table minWidth={640}>
              <thead>
                <tr>
                  <Th>Ажилтан</Th>
                  <Th>Бүртгэл</Th>
                  <Th>Цаг</Th>
                  <Th>Даалгавар</Th>
                  <Th className="w-[200px]">Гүйцэтгэл</Th>
                </tr>
              </thead>
              <tbody>
                {perPerson.map((r) => (
                  <tr key={r.person.id}>
                    <Td>
                      <p className="font-semibold text-ink">{r.person.fullName}</p>
                      <p className="text-xs text-muted">{r.person.departmentName ?? t("Хэлтэсгүй")}</p>
                    </Td>
                    <Td>{r.logCount}</Td>
                    <Td>{fmtH(r.hours)}</Td>
                    <Td>
                      {r.done}/{r.total}
                      {r.overdue > 0 && (
                        <span className="ml-2">
                          <Badge tone="red">{t("{n} хэтэрсэн", { n: r.overdue })}</Badge>
                        </span>
                      )}
                    </Td>
                    <Td>
                      <Progress value={r.progress} />
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>

        <Card title="Хугацаа хэтэрсэн даалгавар" actions={<Link href="/admin/tasks?overdue=1" className={btn.link}>{t("Бүгд")}</Link>}>
          {overdue.length === 0 ? (
            <EmptyState title="Хугацаа хэтэрсэн даалгавар алга" description="Бүх ажил хугацаандаа явж байна." />
          ) : (
            <ul className="flex flex-col divide-y divide-line-soft">
              {overdue.slice(0, 8).map((task) => (
                <li key={task.id} className="flex items-center justify-between gap-3 py-2.5">
                  <Link href={`/admin/tasks/${task.id}`} className="min-w-0 truncate text-sm font-semibold text-ink hover:text-brand">
                    {task.title}
                  </Link>
                  <span className="flex shrink-0 items-center gap-2">
                    <Badge tone={taskStatusTone[task.status]}>{taskStatusLabels[task.status]}</Badge>
                    <span className="text-xs font-semibold text-red-600">{fmtDate(task.due_date)}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {expiring.length > 0 && (
        <div className="pt-6">
          <Card title={t("Дуусах гэрээ, гэрчилгээ ({n} хоногт)", { n: EXPIRY_WARN_DAYS })} actions={<Link href="/admin/employees?alert=1" className={btn.link}>{t("Бүгд")}</Link>}>
            <ul className="flex flex-col divide-y divide-line-soft">
              {expiring.map((d) => {
                const days = daysUntil(d.validUntil!);
                return (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                    <Link href={`/admin/employees/${d.employeeId}?tab=docs`} className="min-w-0 text-sm hover:text-brand">
                      <span className="font-semibold text-ink">{d.employeeName}</span> <span className="text-muted">— {d.title}</span>
                    </Link>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="text-xs text-muted">{fmtDate(d.validUntil)}</span>
                      <Badge tone={days < 0 ? "red" : "amber"}>{days < 0 ? t("Дууссан") : t("{n} хоног", { n: days })}</Badge>
                    </span>
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>
      )}

      {perDept.length > 0 && (
        <div className="pt-6">
          <Card title="Хэлтсийн явц">
            <Table minWidth={560}>
              <thead>
                <tr>
                  <Th>Хэлтэс</Th>
                  <Th>Ажилтан</Th>
                  <Th>Цаг</Th>
                  <Th>Даалгавар</Th>
                  <Th className="w-[200px]">Гүйцэтгэл</Th>
                </tr>
              </thead>
              <tbody>
                {perDept.map((d) => (
                  <tr key={d.name}>
                    <Td className="font-semibold text-ink">{d.name}</Td>
                    <Td>{d.people}</Td>
                    <Td>{fmtH(d.hours)}</Td>
                    <Td>
                      {d.done}/{d.total}
                    </Td>
                    <Td>
                      <Progress value={d.progress} />
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
        </div>
      )}
    </>
  );
}
