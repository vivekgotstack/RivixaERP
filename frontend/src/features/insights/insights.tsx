// Display monthly analytics and export the filtered rows shown in the report.
import { useMemo, useState } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight, Download, RefreshCw, Search } from "lucide-react";
import { dayLabel, shiftDay } from "../field/format";
import { money, useRemote } from "../field/shared";
import type { Session } from "../field/api";
import { percent, summarize, views, type Snapshot, type Table, type View } from "./summary";

function download(table: Table, name: string) {
  function quote(value: string | number) {
    const raw = String(value);
    // Prevent spreadsheet software from interpreting user-entered values as formulas.
    const safe = /^[\s]*[=+@-]/.test(raw) ? "'" + raw : raw;
    return '"' + safe.replaceAll('"', '""') + '"';
  }
  const csv = [table.headers, ...table.rows.map(r => r.cells)].map(row => row.map(quote).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "Rivixa-" + name + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type Stats = ReturnType<typeof summarize>;
type Props = { session: Session; initial: View; day: string; openDay: (day: string) => void };

export function Insights({ session, initial, day, openDay }: Props) {
  const [month, setMonth] = useState(day.slice(0, 7));
  const [view, setView] = useState<View>(initial);
  const { data, reload, fallback } = useRemote<Snapshot>("insights/" + month);
  const first = month + "-01";
  const change = (date: string) => { if (date && date.length === 7 && !date.startsWith("0000")) setMonth(date); };
  return <div className="stack">
    <div className="bar">
      <select className="report-picker" aria-label="Report" value={view} onChange={e => setView(e.target.value as View)}>
        {views.map(item => <option key={item}>{item}</option>)}
      </select>
      <div className="flex items-center gap-2">
        <div className="date-switch">
          <button aria-label="Previous month" onClick={() => change(shiftDay(first, -1).slice(0, 7))}><ChevronLeft size={17} /></button>
          <label>{dayLabel(first, { month: "long", year: "numeric" })}
            <input type="month" value={month} aria-label="Report month" onChange={event => change(event.target.value)} />
          </label>
          <button aria-label="Next month" onClick={() => change(shiftDay(first, 31).slice(0, 7))}><ChevronRight size={17} /></button>
        </div>
        <button className="icon-btn" aria-label="Refresh report" onClick={reload}><RefreshCw size={16} /></button>
      </div>
    </div>
    {data ? <ReportContent data={data} changeMonth={change} month={month} day={day} session={session} view={view} openDay={openDay} setView={setView} /> : fallback}
  </div>;
}

function ReportContent({ data, month, day, session, view, openDay, setView, changeMonth }: Omit<Props, "initial"> & {
  data: Snapshot; month: string; changeMonth: (value: string) => void; view: View; setView: (v: View) => void;
}) {
  const [division, setDivision] = useState("");
  const [level, setLevel] = useState("");
  const [person, setPerson] = useState("");
  const [selected, setSelected] = useState(day.startsWith(month) ? day : month + "-01");
  const divisionMembers = data.members.filter(m => !division || m.division === division);
  const candidates = divisionMembers.filter(m => !level || m.designation === level);
  // Reuse the monthly calculation across report views until the data or team filters change.
  const stats = useMemo(() => summarize(data, data.members.filter(m =>
    (!division || m.division === division) && (!level || m.designation === level) && (!person || m.username === person)
  ), month, session.today, session.user!.username), [data, division, level, person, month, session]);
  const table = stats.table(view, selected);
  const { dates } = stats;
  return <>
    {data.members.length > 1 && <div className="filters">
      <label className="field">Division<select value={division} onChange={e => { setDivision(e.target.value); setLevel(""); setPerson(""); }}>
        <option value="">All divisions</option>
        {Array.from(new Set(data.members.map(m => m.division))).map(item => <option key={item}>{item}</option>)}
      </select></label>
      <label className="field">Level<select value={level} onChange={e => { setLevel(e.target.value); setPerson(""); }}>
        <option value="">All levels</option>
        {Array.from(new Set(divisionMembers.map(m => m.designation))).map(item => <option key={item}>{item}</option>)}
      </select></label>
      <label className="field">Employee<select value={person} onChange={e => setPerson(e.target.value)}>
        <option value="">All employees ({candidates.length})</option>
        {candidates.map(m => <option key={m.username} value={m.username}>{m.displayName} · {m.territory}</option>)}
      </select></label>
    </div>}
    {view === "Dashboard" ? <Dashboard stats={stats} setView={setView} changeMonth={changeMonth} /> : <>
      {view === "DCR day report" && <div className="bar">
        <label className="field">Report date
          <select value={selected} onChange={e => setSelected(e.target.value)}>
            {dates.map(d => <option key={d} value={d}>{dayLabel(d, { dateStyle: "full" })}</option>)}
          </select>
        </label>
        <div>{stats.calendar.filter(r => r.day === selected).map(r => <small key={r.member.username}>
          {r.member.displayName} · {r.report?.workType === "OFFICE" ? "Office · " : ""}{r.status} · {r.visits.length} visits
        </small>)}</div>
      </div>}
      {view === "Monthly expenses" && <div className="bar"><strong>Recorded {money(stats.expenseTotal)}</strong>
        <strong>Approved {money(stats.approved)}</strong></div>}
      {view === "Pending DCR" && <p className="muted">Drafts and missing reports through today. Approved leave, holidays and unplanned Sundays are excluded.</p>}
      <ResultTable key={view + selected} title={view} month={month} table={table} openDay={openDay} />
    </>}
    <small>Activity includes saved drafts. Averages use field work days. A planned call counts once per customer and date. Team totals count each employee’s days separately.</small>
  </>;
}

function Dashboard({ stats: s, setView, changeMonth }: { stats: Stats; setView: (view: View) => void; changeMonth: (month: string) => void }) {
  const [focus, setFocus] = useState<string>();
  const max = Math.max(1, ...s.daily.map(day => day.doctors + day.chemists));
  const highestAverage = Math.max(1, ...s.trends.map(t => (t.doctors + t.chemists) / (t.days || 1)));
  const selected = s.daily.find(d => d.day === focus);
  const segments = ["A", "B", "C", "D", "NOP"].map(label => ({
    label, count: s.customers.filter(c => c.segment === label).length,
  }));
  return <>
    <div className="kpis">
      {([
        ["Total visits", s.total, "Daily call visits"], ["Calls per field day", s.average, "DCR analysis"],
        ["Doctor coverage", percent(s.met, s.listed), "Visit summary"], ["Pending DCRs", s.pending, "Pending DCR"],
      ] as const).map(([label, value, target]) => <button key={label} className="panel" onClick={() => setView(target)}>
        <span>{label}<ArrowUpRight size={16} /></span><b>{value}</b>
      </button>)}
    </div>
    <div className="report-grid">
      <section className="panel trend">
        <h2>Daily visits</h2>
        <div className="legend"><span>Doctors {s.doctorCalls}</span><span>Chemists {s.chemistCalls}</span></div>
        <div className="bars" aria-label="Visits by day of month">
          {s.daily.map(({ day, doctors, chemists }, i) => {
            const total = doctors + chemists;
            return <button key={day} aria-label={day + ", doctors " + doctors + ", chemists " + chemists}
              onFocus={() => setFocus(day)} onMouseEnter={() => setFocus(day)} onClick={() => setFocus(day)}>
              <span style={{ height: Math.max(2, total * 116 / max) }}>
                <i style={{ height: total ? chemists * 100 / total + "%" : 0 }} />
              </span>
              {i % 5 === 0 ? i + 1 : " "}
            </button>;
          })}
        </div>
        <small aria-live="polite">{selected ? dayLabel(selected.day, { dateStyle: "medium" }) +
          " · " + selected.doctors + " doctor calls · " + selected.chemists + " chemist calls" : "Select a bar for the daily breakdown."}</small>
      </section>
      <section className="panel breakdown">
        <h2>Customer mix <span className="count">{s.customers.length}</span></h2>
        {segments.map(({ label, count }) => <div key={label}>
          <strong>{label}</strong><progress max={s.customers.length || 1} value={count} /><span>{count} · {percent(count, s.customers.length)}</span>
        </div>)}
      </section>
    </div>
    <section className="panel trend">
      <div className="bar"><h2>Calls per field day</h2><small>Last 12 months · Select a month to open it</small></div>
      <div className="bars months" aria-label="Monthly calls per field day">
        {s.trends.map(t => {
          const visits = t.doctors + t.chemists;
          const value = visits / (t.days || 1);
          const title = dayLabel(t.period + "-01", { month: "long", year: "numeric" }) +
            " · " + t.days + " field days · " + t.doctors + " doctors · " + t.chemists + " chemists";
          return <button key={t.period} title={title} aria-label={title} onClick={() => changeMonth(t.period)}>
            <b>{t.days ? value.toFixed(1) : "–"}</b>
            <span style={{ height: Math.max(2, value * 100 / highestAverage) }}>
              <i style={{ height: (visits ? t.chemists * 100 / visits : 0) + "%" }} />
            </span>
            {dayLabel(t.period + "-01", { month: "short" })}
          </button>;
        })}
      </div>
    </section>
    <div className="report-grid">
      <section className="panel breakdown">
        <h2>Working days</h2>
        <p>{s.fields} field · {s.offices} office · {s.working} expected to date</p>
        <button className="link" onClick={() => setView("DCR analysis")}>View full DCR analysis <ArrowUpRight size={15} /></button>
      </section>
      <section className="panel breakdown">
        <h2>Expenses</h2><p>{money(s.expenseTotal)} recorded · {money(s.approved)} approved</p>
        <button className="link" onClick={() => setView("Monthly expenses")}>Review expenses <ArrowUpRight size={15} /></button>
      </section>
    </div>
  </>;
}

// Apply the text filter before downloading so the CSV matches the visible rows.
function ResultTable({ title, table, month, openDay }: { title: View; table: Table; month: string; openDay: Props["openDay"] }) {
  const [search, setSearch] = useState("");
  const rows = table.rows.filter(r => r.cells.join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  return <section className="panel">
    <div className="panel-head">
      <h2>{title} <span className="count">{rows.length}</span></h2>
      <div className="flex gap-2 flex-wrap">
        <label className="input-icon"><Search size={16} />
          <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search report" aria-label="Search report" />
        </label>
        <button className="secondary" disabled={!rows.length} onClick={() => download({ ...table, rows }, title + "-" + month)}>
          <Download size={16} />CSV
        </button>
      </div>
    </div>
    <div className="table-wrap">
      <table aria-label={title}>
        <thead><tr>{table.headers.map(h => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map(({ cells, open }, i) => <tr key={i}>{cells.map((cell, j) =>
          <td key={j}>{!j && open ? <button className="link" onClick={() => openDay(open)}>{cell}<ArrowUpRight size={14} /></button> : cell}</td>
        )}</tr>)}</tbody>
      </table>
    </div>
    {!rows.length && <p className="empty">No records match this view.</p>}
  </section>;
}
