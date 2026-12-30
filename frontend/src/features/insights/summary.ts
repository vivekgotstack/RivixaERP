// Convert one monthly team snapshot into dashboard totals, trends and report tables.
import type { Customer, Profile } from "../field/api";
import { dayLabel, shiftDay, timeLabel } from "../field/format";
import { workTypes, states } from "../planning/tours";

type Member = Pick<Profile, "username" | "displayName" | "division" | "designation" | "territory"> & { joinedOn: string };
type Owned = { ownerId: string };
type Dated = Owned & { workDate: string };
type Target = Dated & { customerId: number };
type Plan = Dated & { workType: keyof typeof workTypes; town: string; jointWith: string; status: keyof typeof states };
export type Snapshot = {
  trends: (Owned & { month: string; fieldDays: number; doctors: number; chemists: number })[];
  members: Member[];
  customers: (Owned & Customer)[];
  days: (Dated & { workType: "FIELD" | "OFFICE"; submitted: boolean })[];
  calls: (Target & { visitTime: string; notes: string })[];
  targets: Target[];
  plans: Plan[];
  claims: (Owned & { kind: "LEAVE" | "EXPENSE"; category: string; amount: number | null;
    startDate: string; endDate: string; status: keyof typeof states })[];
};

export const views = ["Dashboard", "DCR analysis", "DCR summary", "Pending DCR", "Visit summary", "Daily call visits",
  "DCR day report", "Daily activity", "Monthly expenses", "Weekly by territory", "Leave summary", "Tour plan report"] as const;
export type View = typeof views[number];
export type Cell = string | number;
export type Row = { cells: Cell[]; open?: string };
export type Table = { headers: string[]; rows: Row[] };
export const percent = (part: number, total: number) => total ? Math.round(part * 1000 / total) / 10 + "%" : "—";
const avg = (n: number, days: number) => days ? (n / days).toFixed(2) : "—";
// Each planned visit is credited once per rep, date and customer, even after repeat calls.
const key = (v: Target) => v.ownerId + "/" + v.workDate + "/" + v.customerId;
const date = (d: string) => dayLabel(d, { weekday: "short", day: "numeric", month: "short" });
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
// Sum integer paise and convert back to rupees once, avoiding accumulated rounding errors.
const amount = (values: (number | null)[]) => sum(values.map(v => Math.round((v ?? 0) * 100))) / 100;

export function summarize(source: Snapshot, members: Member[], month: string, today: string, self: string) {
  const first = month + "-01";
  const next = shiftDay(first, 31).slice(0, 7) + "-01";
  const dates = Array.from({ length: Number(shiftDay(next, -1).slice(-2)) }, (_, i) => shiftDay(first, i));
  const staff = new Map(members.map(m => [m.username, m]));
  const allowed = (item: Owned) => staff.has(item.ownerId);
  const customers = source.customers.filter(allowed);
  const directory = new Map(customers.map(c => [c.ownerId + "/" + c.id, c]));
  const calls = source.calls.filter(allowed).map(call => ({
    ...call, customer: directory.get(call.ownerId + "/" + call.customerId)!,
  }));
  const targets = source.targets.filter(allowed);
  const planned = new Set(targets.map(key));
  const actual = new Set(calls.map(key));
  const plans = source.plans.filter(allowed);
  const claims = source.claims.filter(allowed);
  const expenses = claims.filter(c => c.kind === "EXPENSE");
  const leave = claims.filter(c => c.kind === "LEAVE");
  const reportMap = new Map(source.days.map(d => [d.ownerId + "/" + d.workDate, d]));
  const planMap = new Map(plans.map(d => [d.ownerId + "/" + d.workDate, d]));
  // The calendar looks up visits by day. Coverage uses the same calls grouped by customer.
  const byDay = new Map<string, typeof calls>();
  const byCustomer = new Map<string, typeof calls>();
  for (const call of calls) {
    for (const [map, id] of [[byDay, call.workDate], [byCustomer, call.customerId]] as const) {
      const k = call.ownerId + "/" + id;
      const group = map.get(k) ?? [];
      group.push(call);
      map.set(k, group);
    }
  }

  // Index once per snapshot. Scanning every claim and target for every rep-day scales poorly.
  const paise = new Map<string, number>();
  for (const claim of expenses) {
    const id = claim.ownerId + "/" + claim.startDate;
    paise.set(id, (paise.get(id) ?? 0) + Math.round((claim.amount ?? 0) * 100));
  }
  const daysOff = new Set<string>();
  for (const claim of leave) {
    if (claim.status !== "APPROVED") continue;
    for (const day of dates) {
      if (claim.startDate <= day && day <= claim.endDate) daysOff.add(claim.ownerId + "/" + day);
    }
  }
  const targetNames = new Map<string, (string | undefined)[]>();
  const missedDays = new Set<string>();
  for (const target of targets) {
    const id = target.ownerId + "/" + target.workDate;
    const names = targetNames.get(id) ?? [];
    names.push(directory.get(target.ownerId + "/" + target.customerId)?.name);
    targetNames.set(id, names);
    if (!actual.has(key(target))) missedDays.add(id);
  }

  // A report can exist on a normally unscheduled Sunday. Keep it in the denominator.
  const calendar = dates.flatMap(day => members.flatMap(member => {
    const id = member.username + "/" + day;
    const plan = planMap.get(id);
    const report = reportMap.get(id);
    if (day < member.joinedOn && !plan && !report) return [];
    const visits = byDay.get(id) ?? [];
    const doctors = visits.filter(c => c.customer.kind === "DOCTOR").length;
    const away = daysOff.has(id);
    const holiday = plan?.workType === "HOLIDAY" || (!plan && new Date(day).getUTCDay() === 0);
    const due = day <= today && !away && (!holiday || !!report);
    const status = report ? report.submitted ? "Submitted" : "Draft" : away ? "Leave" :
      holiday ? "Holiday" : due ? "Missing" : "Upcoming";
    return [{ day, member, plan, report, due, status, doctors, chemists: visits.length - doctors, visits,
      expense: (paise.get(id) ?? 0) / 100 }];
  }));
  const trendRows = source.trends.filter(allowed);
  const trends = Array.from({ length: 12 }, (_, i) => {
    const cursor = new Date(first);
    cursor.setUTCMonth(cursor.getUTCMonth() - (11 - i));
    const period = cursor.toISOString().slice(0, 7);
    const rows = trendRows.filter(t => t.month === period);
    const days = sum(rows.map(t => t.fieldDays));
    return { period, days, doctors: sum(rows.map(t => t.doctors)), chemists: sum(rows.map(t => t.chemists)) };
  });
  const pending = calendar.filter(d => d.due && !d.report?.submitted);
  const fields = calendar.filter(d => d.report?.workType === "FIELD").length;
  const offices = calendar.filter(d => d.report?.workType === "OFFICE").length;
  const working = calendar.filter(d => d.due).length;
  const history = customers.map(c => ({ ...c, visits: byCustomer.get(c.ownerId + "/" + c.id) ?? [] }));
  const listed = history.filter(c => c.listed && c.kind === "DOCTOR");
  const chemists = history.filter(c => c.kind === "CHEMIST");
  const met = listed.filter(c => c.visits.length);
  const doctorCalls = calls.filter(c => c.customer.kind === "DOCTOR").length;
  const listedCalls = calls.filter(c => c.customer.kind === "DOCTOR" && c.customer.listed);
  const plannedDoctors = targets.filter(t => directory.get(t.ownerId + "/" + t.customerId)?.kind === "DOCTOR");
  const fulfilled = plannedDoctors.filter(t => actual.has(key(t))).length;
  const expenseTotal = amount(expenses.map(c => c.amount));
  const approved = amount(expenses.filter(c => c.status === "APPROVED").map(c => c.amount));
  const deviations = calendar.filter(d => d.plan && d.report && (d.plan.workType !== d.report.workType ||
    missedDays.has(d.member.username + "/" + d.day))).length;
  const daily = dates.map(day => {
    const rows = calendar.filter(d => d.day === day);
    return { day, doctors: sum(rows.map(d => d.doctors)), chemists: sum(rows.map(d => d.chemists)) };
  });
  const metrics: [string, Cell][] = [
    ["Working days to date", working], ["Field work days", fields], ["Non-field work days", offices],
    ["Approved leave days", calendar.filter(d => d.status === "Leave").length],
    ["Working days reported", percent(fields + offices, working)], ["Pending DCRs", pending.length],
    ["Listed doctors", listed.length], ["Listed doctors missed", listed.length - met.length],
    ["Listed doctor coverage", percent(met.length, listed.length)], ["Listed doctors met", met.length],
    ["Listed doctors met once", met.filter(c => c.visits.length === 1).length],
    ["Listed doctors met twice", met.filter(c => c.visits.length === 2).length],
    ["Listed doctors met three or more times", met.filter(c => c.visits.length >= 3).length],
    ["Unlisted doctors met", history.filter(c => !c.listed && c.visits.length).length],
    ["Total doctors met", history.filter(c => c.kind === "DOCTOR" && c.visits.length).length],
    ["Planned listed doctor visits", plannedDoctors.length], ["Planned visits completed", fulfilled],
    ["Plan fulfilment", percent(fulfilled, plannedDoctors.length)], ["Repeat doctors", met.filter(c => c.visits.length > 1).length],
    ["Extra listed doctor visits", listedCalls.length - fulfilled], ["Listed doctor visits", listedCalls.length],
    ["Listed doctor calls per field day", avg(listedCalls.length, fields)], ["Doctor visits", doctorCalls],
    ["Total calls per field day", avg(calls.length, fields)],
    ["Towns listed", new Set(customers.filter(c => c.listed).map(c => c.locality)).size],
    ["Towns covered", new Set(calls.map(c => c.customer.locality)).size],
    ["Chemists", chemists.length], ["Chemists missed", chemists.filter(c => !c.visits.length).length],
    ["Chemist visits", calls.length - doctorCalls], ["Chemist calls per field day", avg(calls.length - doctorCalls, fields)],
    ["Chemists met", chemists.filter(c => c.visits.length).length], ["Unlisted doctor visits", doctorCalls - listedCalls.length],
    ["Listed customers met", history.filter(c => c.listed && c.visits.length).length],
    ["Expenses (INR)", expenseTotal], ["Approved expenses (INR)", approved], ["Tour deviations", deviations],
  ];
  const name = (item: Owned) => staff.get(item.ownerId)!.displayName;
  const open = (id: string, day: string) => id === self && day <= today ? day : undefined;

  // Exports and on-screen rows use the same table builder, including the active filters.
  function table(view: View, selected: string): Table {
    switch (view) {
      case "Dashboard":
      case "DCR analysis":
        return { headers: ["Metric", "Value"], rows: metrics.map(cells => ({ cells })) };
      case "Visit summary":
        return { headers: ["Employee", "Customer", "Type", "Town", "Segment", "Visits", "Last visit"],
          rows: history.map(c => ({ cells: [name(c), c.name, c.kind === "CHEMIST" ? "Chemist" : c.listed ? "Listed doctor" : "Unlisted doctor",
            c.locality, c.segment, c.visits.length, c.visits.at(-1)?.workDate ?? "—"] })) };
      case "Daily call visits":
      case "DCR day report":
        return { headers: ["Date", "Employee", "Time", "Customer", "Town", "Plan", "Notes"],
          rows: calls.filter(c => view !== "DCR day report" || c.workDate === selected).map(c => ({
            cells: [c.workDate, name(c), timeLabel(c.visitTime), c.customer.name, c.customer.locality,
              planned.has(key(c)) ? "Planned" : "Extra", c.notes || "—"], open: open(c.ownerId, c.workDate),
          })) };
      case "Monthly expenses":
        return { headers: ["Employee", "Date", "Category", "Amount (INR)", "Status"],
          rows: expenses.map(c => ({ cells: [name(c), c.startDate, c.category, c.amount!, states[c.status]] })) };
      case "Leave summary":
        return { headers: ["Employee", "Type", "From", "Through", "Days in month", "Status"],
          rows: leave.map(c => ({ cells: [name(c), c.category, c.startDate, c.endDate,
            dates.filter(d => d >= c.startDate && d <= c.endDate).length, states[c.status]] })) };
      case "Tour plan report":
        return { headers: ["Date", "Employee", "Work type", "Town", "Joint work", "Planned customers", "Status"],
          rows: plans.map(p => ({ cells: [p.workDate, name(p), workTypes[p.workType], p.town || "—", p.jointWith || "—",
            targetNames.get(p.ownerId + "/" + p.workDate)?.join(", ") || "—", states[p.status]] })) };
      case "Weekly by territory": {
        const rows: Row[] = [];
        for (const hq of new Set(members.map(m => m.territory))) {
          for (let i = 0; i < dates.length;) {
            const firstDay = dates[i];
            const count = 7 - (new Date(firstDay).getUTCDay() + 6) % 7;
            const last = dates[Math.min(dates.length - 1, i + count - 1)];
            const week = calendar.filter(d => d.member.territory === hq && d.day >= firstDay && d.day <= last);
            rows.push({ cells: [hq, firstDay, last, week.filter(d => d.report?.submitted).length,
              sum(week.map(d => d.doctors)), sum(week.map(d => d.chemists)), amount(week.map(d => d.expense))] });
            i += count;
          }
        }
        return { headers: ["Territory", "From", "Through", "Submitted DCRs", "Doctors", "Chemists", "Expenses (INR)"], rows };
      }
      default:
        return { headers: ["Day", "Employee", "Activity", "Doctors", "Chemists", "Expenses (INR)", "DCR"],
          rows: (view === "Pending DCR" ? pending : calendar).filter(d => view !== "Daily activity" || d.day <= today)
            .map(d => ({ cells: [date(d.day), d.member.displayName, d.report ? workTypes[d.report.workType] :
              d.plan ? workTypes[d.plan.workType] : "—", d.doctors, d.chemists, d.expense, d.status],
              open: d.status === "Leave" ? undefined : open(d.member.username, d.day) })) };
    }
  }
  return { trends, daily, metrics, dates, doctorCalls, chemistCalls: calls.length - doctorCalls, fields, working, offices,
    pending: pending.length, total: calls.length, average: avg(calls.length, fields), customers, met: met.length,
    listed: listed.length, expenseTotal, approved, table, calendar };
}
