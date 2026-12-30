// Connect navigation, the selected report date and the field data shared by multiple screens.
import { useEffect, useRef, useState } from "react";
import {
  CalendarDays, CalendarClock, CalendarOff, ChartColumn, ChevronLeft, ChevronRight, ClipboardList, ContactRound,
  Headphones, Images, LayoutGrid, ListChecks, LogOut, MapPin, Megaphone, Menu, Plus, ReceiptText,
  RefreshCw, Route, UsersRound, X,
} from "lucide-react";
import { api, failureMessage, type Customer, type Profile, type Report, type Session, type Visit } from "./api";
import { Brand } from "./brand";
import { dayLabel, initials, shiftDay } from "./format";
import { ReportView, Metrics } from "./report-view";
import { ReportDialog, type Editor } from "./report-dialog";
import { Employees, PasswordForm } from "../identity/accounts";
import { Directory } from "./directory";
import { Modal, useAction } from "./shared";
import { TourPlanner } from "../planning/tour-planner";
import { Inbox, Requests } from "../requests/requests";
import { HomeSummary, Team } from "../team/team";
import dynamic from "next/dynamic";
import { FollowUps } from "../followup/follow-ups";
import "../followup/follow-ups.css";
import "./workspace.css";

// Keep analytics code out of the initial field screen. Load it on first use.
const Insights = dynamic(() => import("../insights/insights").then(module => module.Insights), {
  loading: () => <p className="empty" role="status">Opening reports…</p>,
});

// Each row supplies a menu label, icon and page description for both mobile and desktop.
const sections = [
  ["My day", LayoutGrid, "Daily call report"],
  ["Follow-ups", CalendarClock, "Next steps from your submitted visits"],
  ["Dashboard", ChartColumn, "Territory performance and customer coverage"],
  ["Customers", ContactRound, "Listed doctors, unlisted doctors and chemists"],
  ["Tour plan", Route, "Schedule visits, office days and holidays"],
  ["Reports", ClipboardList, "Call reports, territory summaries and exports"],
  ["Expenses", ReceiptText, "Record expenses and track reimbursements"],
  ["Leave", CalendarOff, "Apply for time off and track decisions"],
  ["Approvals", ListChecks, "Review your team’s submissions"],
  ["Bulletins", Megaphone, "Announcements for your team"],
  ["Visual aids", Images, "Presentation library for field visits"],
  ["Employees", UsersRound, "Employee access and reporting structure"],
  ["Support", Headphones, "Request help from your manager"],
] as const;
type Section = typeof sections[number][0];
type Data = { reports: Report[]; customers: Customer[] };

export function Workspace({ session, user }: { session: Session; user: Profile }) {
  const [section, setSection] = useState<Section>(user.managesTeam ? "Approvals" : "My day");
  const [day, setDay] = useState(session.today);
  const [planDay, setPlanDay] = useState(day);
  const directory = useRef<Customer[] | null>(null);
  const [data, setData] = useState<Data>();
  const [error, setError] = useState("");
  const [editor, setEditor] = useState<Editor>();
  const [refresh, setRefresh] = useState(0);
  const [password, setPassword] = useState(false);
  const [menu, setMenu] = useState(false);
  const [synced, setSynced] = useState("");
  const action = useAction();
  const dated = section === "My day" || section === "Customers";
  // Hide tools a rep cannot use. The API independently enforces the same access rules.
  const options = sections.filter(([name]) => (name !== "Approvals" || user.managesTeam) &&
    (name !== "Employees" || user.administrator));
  const report: Report = data?.reports.find(item => item.day === day)
    ?? { day, version: 0, submittedAt: null, visits: [], workType: "FIELD" };
  const writable = !report.submittedAt && report.workType === "FIELD";

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    // Changing dates only needs another week of reports. Sync clears the customer cache too.
    Promise.all([directory.current ?? api.customers(signal), api.reports(day, signal)]).then(([customers, reports]) => {
      if (signal.aborted) return;
      directory.current = customers;
      setData({ customers, reports });
      setSynced(new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }));
    }).catch(cause => {
      if (!signal.aborted) setError(failureMessage(cause));
    });
    return () => controller.abort();
  }, [day, refresh]);

  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setMenu(false); };
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (document.querySelector("[data-dirty]")) event.preventDefault();
    };
    window.addEventListener("keydown", escape);
    window.addEventListener("beforeunload", beforeUnload);
    return () => { window.removeEventListener("keydown", escape); window.removeEventListener("beforeunload", beforeUnload); };
  }, []);

  // Tour days can have unsaved edits even when a dialog is closed.
  function safeToLeave() {
    return !document.querySelector("[data-dirty]") || window.confirm("Discard unsaved changes to the tour day?");
  }

  function navigate(next: Section, date = day) {
    setMenu(false);
    if (next === section || !safeToLeave()) return;
    if (next === "Tour plan") setPlanDay(date);
    action.clear();
    setSection(next);
    window.scrollTo(0, 0);
  }

  function selectDay(value: string) {
    if (!value || value > session.today || value === day || value.length !== 10) return;
    setData(undefined);
    action.clear();
    setError("");
    setDay(value);
  }

  function openDay(value: string) {
    selectDay(value);
    navigate("My day");
  }

  function sync() {
    if (!safeToLeave()) return;
    setError("");
    action.clear();
    directory.current = null;
    setSynced("");
    setData(undefined);
    setRefresh(value => value + 1);
  }

  // Keep the returned version for the next save and preserve the other six days in the chart.
  async function save(visits: Visit[], submit: boolean, workType = report.workType) {
    if (!data) return;
    const saved = await api.save(session.csrf, { ...report, visits, workType }, submit);
    setData({ ...data, reports: [...data.reports.filter(item => item.day !== day), saved] });
    setEditor(undefined);
  }

  function navButton([name, Icon]: typeof sections[number]) {
    return <button key={name} aria-current={name === section ? "page" : undefined} onClick={() => navigate(name)}>
      <Icon size={18} />{name}
    </button>;
  }

  const dateTitle = dayLabel(day, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  const main = options.filter(([name]) => ["My day", "Customers", "Tour plan", user.managesTeam ? "Approvals" : "Reports"].includes(name));
  const more = options.filter(option => !main.includes(option));

  return (
    <div className="shell">
      <aside className="sidebar">
        <Brand />
        <p className="eyebrow">Workspace</p>
        <nav aria-label="Workspace">{options.map(navButton)}</nav>
        <div className="account">
          <button className="avatar" onClick={() => setPassword(true)} title="Change password" aria-label="Change password">
            {initials(user.displayName)}
          </button>
          <div><strong>{user.displayName}</strong><small>{user.designation} · {user.territory}</small></div>
          <button className="icon-btn" aria-label="Sign out" title="Sign out" disabled={action.busy} onClick={() => {
            if (safeToLeave()) void action.run(async () => { await api.logout(session.csrf); location.reload(); });
          }}><LogOut size={18} /></button>
        </div>
      </aside>
      <nav className="mobile-nav" aria-label="Mobile workspace">
        {main.map(navButton)}
        <button aria-expanded={menu} aria-controls="more-nav" className={more.some(([name]) => name === section) ? "current" : ""}
          onClick={() => setMenu(!menu)}>{menu ? <X size={18} /> : <Menu size={18} />}More</button>
      </nav>
      {menu && <button className="menu-shade" aria-label="Close menu" onClick={() => setMenu(false)} />}
      <nav id="more-nav" aria-label="More tools" hidden={!menu}>{more.map(navButton)}</nav>
      <main className="content">
        <div className="topbar">
          <span className="crumb">Field operations <ChevronRight size={15} /><strong>{section}</strong></span>
          <span className="location"><MapPin size={15} />{user.territory} HQ{session.demo && <span className="demo">Demo</span>}</span>
          <button className="sync" title="Reload saved records from the server" disabled={action.busy || (!data && !error)} onClick={sync}>
            <RefreshCw size={14} />Sync {synced && <small>· {synced}</small>}
          </button>
        </div>
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="heading">
            <h1>{section}</h1>
            <p className="muted">{options.find(([name]) => name === section)?.[2]}</p>
          </div>
          {dated && <div className="actions">
            {day !== session.today && <button className="link" onClick={() => selectDay(session.today)}>Today</button>}
            <div className="date-switch">
              <button aria-label="Previous day" onClick={() => selectDay(shiftDay(day, -1))}><ChevronLeft size={17} /></button>
              <label><CalendarDays size={17} />{dateTitle}
                <input type="date" aria-label="Report date" value={day} max={session.today}
                  onChange={event => selectDay(event.target.value)} />
              </label>
              <button aria-label="Next day" disabled={day >= session.today} onClick={() => selectDay(shiftDay(day, 1))}>
                <ChevronRight size={17} />
              </button>
            </div>
            {section === "My day" && writable && <button className="primary" disabled={!data || action.busy}
              onClick={() => data?.customers.length ? setEditor({ kind: "visit" }) : navigate("Customers")}>
              <Plus size={18} />{data && !data.customers.length ? "Add customer" : "Log visit"}
            </button>}
          </div>}
        </header>
        {(error || action.error) && <div className="flex flex-wrap gap-3 items-center" role="alert">
          {error || action.error}
          <button className="secondary" onClick={sync}><RefreshCw size={16} />Retry</button>
          <button className="secondary" onClick={() => location.reload()}>Reload</button>
        </div>}
        <div key={section + refresh}>
          {!data && !error && (dated || section === "Tour plan") && <p role="status" className="muted">Loading field activity…</p>}
          {section === "Tour plan" && data && <TourPlanner session={session} selected={planDay} openDay={openDay} customers={data.customers} />}
          {section === "Follow-ups" && <FollowUps session={session} openDay={openDay} />}
          {section === "Approvals" && user.managesTeam && <Inbox csrf={session.csrf} />}
          {section === "Expenses" && <Requests session={session} kind="EXPENSE" />}
          {section === "Leave" && <Requests session={session} kind="LEAVE" />}
          {section === "Bulletins" && <Team session={session} kind="BULLETIN" />}
          {section === "Employees" && user.administrator && <Employees session={session} />}
          {section === "Support" && <Team session={session} kind="SUPPORT" />}
          {section === "Visual aids" && <Team session={session} kind="AID" />}
          {data && section === "Customers" && <Directory openDay={openDay} csrf={session.csrf} customers={data.customers} day={day}
            onAdd={c => {
              const customers = [...data.customers, c].sort((a, b) => a.name.localeCompare(b.name));
              directory.current = customers;
              setData({ ...data, customers });
            }}
            onVisit={writable ? customerId => setEditor({ kind: "visit", customerId }) : undefined} />}
          {data && section === "My day" && <>
            <Metrics report={report} customers={data.customers} />
            <ReportView key={day} report={report} data={data} onEdit={setEditor} openDay={openDay}
              openPlan={() => navigate("Tour plan")} busy={action.busy}
              changeType={() => action.run(() => save([], false, report.workType === "FIELD" ? "OFFICE" : "FIELD"))} />
            <div className="report-grid highlights">
              <Team session={session} kind="BULLETIN" />
              <HomeSummary key={day + "-" + report.version} today={session.today} user={user}
                followUps={() => navigate("Follow-ups")} openMonth={value => navigate("Tour plan", value)} inbox={() => navigate("Approvals")} />
            </div>
          </>}
          {(section === "Reports" || section === "Dashboard") &&
            <Insights day={day} session={session} openDay={openDay} initial={section === "Reports" ? "DCR summary" : "Dashboard"} />}
        </div>
        {password && <Modal title="Change password" close={() => setPassword(false)}>
          <PasswordForm session={session} />
        </Modal>}
        {data && editor && <ReportDialog today={session.today} editor={editor} customers={data.customers} report={report}
          close={() => setEditor(undefined)} save={save} />}
      </main>
    </div>
  );
}
