// Display the selected report, daily totals, seven-day chart and tour shortcut.
import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight, CheckCircle2, ChevronRight, ClipboardList, CloudCheck,
  MapPin, Route, Send, Stethoscope, Store, UsersRound,
} from "lucide-react";
import { tours, workTypes, type Plan } from "../planning/tours";
import type { Customer, Report } from "./api";
import type { Editor } from "./report-dialog";
import { dayLabel, initials, shiftDay, timeLabel } from "./format";

type Data = { customers: Customer[]; reports: Report[] };
type Props = {
  report: Report;
  data: Data;
  onEdit: (editor: Editor) => void;
  openDay: (day: string) => void;
  openPlan: () => void;
  changeType: () => void;
  busy: boolean;
};

function counts(report: Report | undefined, doctors: Set<number>) {
  const visits = report?.visits ?? [];
  const calls = visits.filter(v => doctors.has(v.customerId)).length;
  const reached = new Set(visits.map(v => v.customerId)).size;
  return { total: visits.length, doctors: calls, chemists: visits.length - calls, reached };
}

// Reuse the same directory lookup for every day of the weekly chart.
function useDoctorIds(customers: Customer[]) {
  return useMemo(() => new Set(customers.filter(c => c.kind === "DOCTOR").map(c => c.id)), [customers]);
}

export function Metrics({ report, customers }: { report: Report; customers: Customer[] }) {
  const { total, doctors, chemists, reached } = counts(report, useDoctorIds(customers));
  const metrics = [
    { label: "Total visits", value: total, icon: ClipboardList },
    { label: "Doctor calls", value: doctors, icon: Stethoscope },
    { label: "Chemist calls", value: chemists, icon: Store },
    { label: "Customers reached", value: reached, icon: UsersRound, limit: customers.length },
  ];
  return <div className="metrics">
    {metrics.map(({ label, value, icon: Icon, limit }) => (
      <div key={label}>
        <span><Icon size={21} /></span>
        <div><small>{label}</small><b>{value}</b>{limit !== undefined && <em> / {limit}</em>}</div>
      </div>
    ))}
  </div>;
}

export function ReportView({ report, data, onEdit, openDay, openPlan, changeType, busy }: Props) {
  const [filter, setFilter] = useState("All");
  const directory = new Map(data.customers.map(customer => [customer.id, customer]));
  // Keep each visit’s original index while sorting the screen by most recent time.
  const visits = report.visits.map((visit, index) => ({
    visit, index, customer: directory.get(visit.customerId),
  })).sort((a, b) => b.visit.visitTime.localeCompare(a.visit.visitTime));
  const visible = visits.filter(({ customer }) =>
    filter === "All" || customer?.kind === (filter === "Doctors" ? "DOCTOR" : "CHEMIST"));
  const submitted = Boolean(report.submittedAt);

  return (
    <div className="day-grid">
      <section className="panel log">
        <div className="panel-head">
          <h2>{report.workType === "OFFICE" ? "Office day" : "Visit log"} <span className="count">{visits.length}</span></h2>
          <span className={submitted ? "status done" : "status"} role="status">
            {submitted ? <><CheckCircle2 size={14} /> Submitted</> : report.version ? "Draft" : "Not started"}
          </span>
        </div>
        {report.workType === "FIELD" && <div className="tabs" role="group" aria-label="Filter visits">
          {["All", "Doctors", "Chemists"].map(label => (
            <button key={label} aria-pressed={label === filter} onClick={() => setFilter(label)}>{label}</button>
          ))}
        </div>}
        {visible.map(({ visit, index, customer }) => (
          <button key={index} className="visit-row" onClick={() => onEdit({ kind: "visit", index })}>
            <span className={`avatar ${customer?.kind}`}>{initials(customer?.name ?? "?")}</span>
            <span className="grow min-w-0">
              <strong>{customer?.name ?? "Unknown customer"}</strong>
              <small>{customer?.locality}{visit.followUpOn && " · Follow-up " +
                dayLabel(visit.followUpOn, { month: "short", day: "numeric" })}</small>
            </span>
            <span className={`kind ${customer?.kind}`}>{customer?.kind === "DOCTOR" ? "Doctor" : "Chemist"}</span>
            <time>{timeLabel(visit.visitTime)}</time>
            <ChevronRight size={16} className="muted" />
          </button>
        ))}
        {!visible.length && <p className="empty">{report.workType === "OFFICE" ? "Non-field work. No customer visits required." :
          visits.length ? "No visits match this filter." : "Log the first visit to start this report."}</p>}
        <footer className="report-footer">
          <span className="flex items-center gap-2 muted">
            <CloudCheck size={17} />
            {submitted ? "Submitted reports are read-only." : report.version ? "Draft saved" : "No visits saved"}
          </span>
          {!submitted && !visits.length && <button className="link" disabled={busy} onClick={changeType}>
            {report.workType === "OFFICE" ? "Switch to field work" : "Record office day"}</button>}
          {!submitted && <button className="secondary" disabled={busy || (!visits.length && report.workType !== "OFFICE")} onClick={() => onEdit({ kind: "submit" })}>
            <Send size={15} /> Submit report
          </button>}
        </footer>
      </section>
      <aside>
        <section className="panel">
          <WeekChart {...data} day={report.day} openDay={openDay} />
        </section>
        <TourSummary day={report.day} openPlan={openPlan} />
      </aside>
    </div>
  );
}

// Load the selected day’s plan separately. A plan outage should not block visit entry.
function TourSummary({ day, openPlan }: { day: string; openPlan: () => void }) {
  const [plan, setPlan] = useState<Plan | null>();
  useEffect(() => {
    const controller = new AbortController();
    tours.get(day.slice(0, 7), controller.signal).then(setPlan).catch(() => {
      if (!controller.signal.aborted) setPlan(null);
    });
    return () => controller.abort();
  }, [day]);
  const entry = plan?.days.find(item => item.date === day);
  return (
    <button className="tour-summary" onClick={openPlan}>
      <span><Route size={18} />Tour plan<ArrowUpRight className="ml-auto" size={18} /></span>
      <strong>{entry ? workTypes[entry.workType] : plan === null ? "Plan unavailable" : plan ? "Plan this day" : "Loading…"}</strong>
      <small>{entry?.town && <><MapPin size={14} />{entry.town}</>}{entry?.jointWith && " · With " + entry.jointWith}
        {!entry?.town && dayLabel(day, { dateStyle: "long" })}</small>
    </button>
  );
}

export function WeekChart({ reports, customers, day, openDay }: Data & {
  day: string; openDay: (date: string) => void;
}) {
  const doctorIds = useDoctorIds(customers);
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = shiftDay(day, i - 6);
    return { date, ...counts(reports.find(r => r.day === date), doctorIds) };
  });
  const max = Math.max(1, ...days.map(d => d.total));
  return (
    <div className="week">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2>Visit activity</h2>
        <span className="muted">Last 7 days</span>
      </div>
      <div className="legend"><span>Doctors</span><span>Chemists</span></div>
      <div className="bars">
        {days.map(({ date, total, doctors, chemists }) => {
          const label = `${dayLabel(date, { dateStyle: "long" })}, ${doctors} doctor calls, ${chemists} chemist calls`;
          return (
            <button key={date} aria-label={label} title={label}
              aria-current={day === date ? "date" : undefined} onClick={() => openDay(date)}>
              <b>{total}</b>
              <span style={{ height: Math.max(2, total * 100 / max) }}>
                <i style={{ height: (total ? chemists / total * 100 : 0) + "%" }} />
              </span>
              {dayLabel(date, { weekday: "short" })}
            </button>
          );
        })}
      </div>
    </div>
  );
}
