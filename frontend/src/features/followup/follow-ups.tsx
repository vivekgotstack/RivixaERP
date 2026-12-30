// Help reps work through the next steps promised in their submitted visits.
import { useState, type FormEvent } from "react";
import {
  CalendarCheck2, CalendarClock, CalendarDays, Check, ChevronLeft, ChevronRight,
  CircleCheck, Clock3, History, ListTodo, RotateCcw,
} from "lucide-react";
import { send, type Session } from "../field/api";
import { dayLabel, shiftDay } from "../field/format";
import { Modal, useAction, useRemote } from "../field/shared";
import { VisitHistory } from "./history";

type Task = {
  id: number; version: number; customerId: number; name: string; kind: "DOCTOR" | "CHEMIST";
  locality: string; workDate: string; dueOn: string; notes: string;
};
type Queue = {
  counts: { overdue: number; today: number; upcoming: number; done: number };
  tasks: Task[]; page: number; pages: number; today: string;
};
const buckets = [
  ["OPEN", "All open", ListTodo], ["OVERDUE", "Overdue", Clock3], ["TODAY", "Today", CalendarCheck2],
  ["UPCOMING", "Upcoming", CalendarDays], ["DONE", "Completed", CircleCheck],
] as const;
type Bucket = typeof buckets[number][0];
type Change = "COMPLETE" | "RESCHEDULE" | "REOPEN";
const shortDate = (s: string) => dayLabel(s, { day: "numeric", month: "short", year: "numeric" });

export function FollowUps({ session, openDay }: { session: Session; openDay: (day: string) => void }) {
  const [bucket, setBucket] = useState<Bucket>("OPEN");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Task>();
  const [history, setHistory] = useState<Task>();
  const [notice, setNotice] = useState("");
  const action = useAction();
  const { data, fallback, reload } = useRemote<Queue>("follow-ups?bucket=" + bucket + "&page=" + page);

  // Send the version we saw so another tab's changes cannot be silently overwritten.
  function update(task: Task, change: Change, dueOn?: string) {
    setNotice("");
    void action.run(async () => {
      await send("follow-ups/" + task.id, session.csrf, { version: task.version, action: change, dueOn }, "PATCH");
      setEditing(undefined);
      const result = dueOn ? "rescheduled for " + shortDate(dueOn) : change === "COMPLETE" ? "completed" : "reopened";
      setNotice(task.name + " · Follow-up " + result);
      reload();
    });
  }

  function reschedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (editing) update(editing, "RESCHEDULE", String(new FormData(event.currentTarget).get("due")));
  }

  if (!data) return fallback;
  const { counts, today } = data;
  const totals = { OPEN: counts.overdue + counts.today + counts.upcoming, OVERDUE: counts.overdue,
    TODAY: counts.today, UPCOMING: counts.upcoming, DONE: counts.done };
  const closed = bucket === "DONE";
  return <div className="stack">
    <div className="queue-filters" role="group" aria-label="Filter follow-ups">
      {buckets.map(([key, label, Icon]) =>
        <button key={key} className="panel" aria-pressed={bucket === key} disabled={action.busy}
          onClick={() => { setBucket(key); setPage(1); action.clear(); setNotice(""); }}>
          <span><Icon size={16} />{label}</span><strong>{totals[key]}</strong>
        </button>)}
    </div>
    {notice && <div role="status" className="task-notice"><CircleCheck size={16} />{notice}</div>}
    {action.error && !editing && <div role="alert" className="bar">{action.error}
      <button className="link" onClick={() => { action.clear(); reload(); }}>Refresh queue</button></div>}
    <section className="panel">
      <div className="panel-head">
        <h2>{closed ? "Completed follow-ups" : "Next steps"}</h2>
        <small>{closed ? "Most recently completed first" : "Earliest due first"} · {shortDate(today)}</small>
      </div>
      {!data.tasks.length && <div className="empty">
        {bucket === "OPEN" ? "No open follow-ups. Add a date and notes to a visit, then submit the daily report." :
          "No follow-ups in this view."}
      </div>}
      {data.tasks.map(task => {
        // Both dates use the server's business timezone and sortable YYYY-MM-DD format.
        const due = closed ? "Done" : task.dueOn < today ? "Overdue" : task.dueOn === today ? "Today" : "Upcoming";
        return <article className="task-row" key={task.id}>
          <div className="task-date">
            <span className="due-tag" data-due={due}>{due}</span>
            <time dateTime={task.dueOn}>{shortDate(task.dueOn)}</time>
          </div>
          <div className="task-detail">
            <button className="task-name" onClick={() => setHistory(task)} title="View visit history">
              {task.name}<History size={15} />
            </button>
            <small>{task.kind === "DOCTOR" ? "Doctor" : "Chemist"} · {task.locality}</small>
            <p>{task.notes}</p>
            <button className="link" onClick={() => openDay(task.workDate)}>
              Visit on {shortDate(task.workDate)}<ChevronRight size={14} />
            </button>
          </div>
          <div className="task-buttons">
            {closed ? <button className="secondary" disabled={action.busy}
              onClick={() => update(task, "REOPEN")}><RotateCcw size={15} />Reopen</button> : <>
              <button className="secondary" disabled={action.busy} onClick={() => { action.clear(); setEditing(task); }}>
                <CalendarClock size={15} />Reschedule</button>
              <button className="primary" disabled={action.busy} onClick={() => update(task, "COMPLETE")}>
                <Check size={16} />Complete</button>
            </>}
          </div>
        </article>;
      })}
      {data.pages > 1 && <div className="report-footer">
        <button className="secondary" disabled={action.busy || data.page <= 1} onClick={() => setPage(data.page - 1)}>
          <ChevronLeft size={15} />Previous</button>
        <small>Page {data.page} of {data.pages}</small>
        <button className="secondary" disabled={action.busy || data.page >= data.pages} onClick={() => setPage(data.page + 1)}>
          Next<ChevronRight size={15} /></button>
      </div>}
    </section>
    {editing && <Modal title="Reschedule follow-up" busy={action.busy}
      close={() => { setEditing(undefined); action.clear(); }}>
      <form onSubmit={reschedule}>
        <div><strong>{editing.name}</strong><small>Currently due {shortDate(editing.dueOn)}</small></div>
        <label className="field">New due date<input name="due" type="date" min={today}
          defaultValue={shiftDay(editing.dueOn > today ? editing.dueOn : today, 1)} required /></label>
        {action.error && <p role="alert">{action.error}</p>}
        <button className="primary" disabled={action.busy}>Save date</button>
      </form>
    </Modal>}
    {history && <VisitHistory customer={{ id: history.customerId, name: history.name }}
      openDay={openDay} close={() => setHistory(undefined)} />}
  </div>;
}
