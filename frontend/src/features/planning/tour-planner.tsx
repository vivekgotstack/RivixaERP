// Plan a month of field work and let managers review submissions.
import { useEffect, useState, type FormEvent } from "react";
import { ArrowUpRight, Check, ChevronLeft, ChevronRight, RefreshCw, Send, Trash2 } from "lucide-react";
import { failureMessage, type Customer, type Session } from "../field/api";
import { dayLabel, shiftDay } from "../field/format";
import { states, tours, workTypes, type Plan, type TourDay } from "./tours";
import "./planning.css";

const monthName = (month: string) => dayLabel(month + "-01", { month: "long", year: "numeric" });

export function TourPlanner({ session, selected, openDay, customers }: {
  session: Session; customers: Customer[]; selected: string; openDay: (date: string) => void;
}) {
  const [date, setDate] = useState(selected);
  const [plan, setPlan] = useState<Plan>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const month = date.slice(0, 7);
  const first = month + "-01";
  const nextMonth = shiftDay(first, 31).slice(0, 7) + "-01";
  const days = Number(shiftDay(nextMonth, -1).slice(-2));
  // Convert Sunday-first JS weekdays to the Monday-first calendar grid.
  const offset = (new Date(first).getUTCDay() + 6) % 7;

  useEffect(() => {
    const controller = new AbortController();
    tours.get(month, controller.signal).then(item => {
      if (!controller.signal.aborted) setPlan(item);
    }).catch(cause => {
      if (!controller.signal.aborted) setError(failureMessage(cause));
    });
    return () => controller.abort();
  }, [month, refresh]);

  // Ask before abandoning an unsaved day. Keep the current plan when moving inside its month.
  function select(value: string) {
    if (dirty && value !== date && !window.confirm("Discard unsaved changes to this day?")) return;
    if (value !== date) setDirty(false);
    setError("");
    setConfirming(false);
    if (!value.startsWith(month)) setPlan(undefined);
    setDate(value);
  }

  // Saving one day sends the complete month and its current version to Spring.
  async function save(changes: TourDay[], submit = false) {
    if (!plan || busy) return;
    setBusy(true);
    setError("");
    try {
      setPlan(await tours.save(session.csrf, plan, changes, submit));
      setDirty(false);
      setConfirming(false);
    } catch (cause) {
      setError(failureMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  const day = plan?.days.find(item => item.date === date);
  const editable = plan?.status === "DRAFT" || plan?.status === "RETURNED";
  return (
    <>
      <section className="panel">
        <div className="panel-head">
          <div className="date-switch">
            <button aria-label="Previous month" disabled={busy} onClick={() => select(shiftDay(first, -1).slice(0, 7) + "-01")}>
              <ChevronLeft size={17} />
            </button>
            <strong>{monthName(month)}</strong>
            <button aria-label="Next month" disabled={busy} onClick={() => select(nextMonth)}><ChevronRight size={17} /></button>
          </div>
          {plan && <span className={`status ${plan.status === "APPROVED" ? "done" : ""}`}>{states[plan.status]}</span>}
        </div>
        {!plan && !error && <p className="empty" role="status">Loading plan…</p>}
        {plan && <>
          {plan.feedback && <p className="review-note"><strong>Manager feedback</strong> {plan.feedback}</p>}
          <div className="tour-layout" data-dirty={dirty || busy || undefined}>
            <div className="month-grid">
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(label => <span key={label}>{label}</span>)}
              {Array.from({ length: days }, (_, i) => {
                const value = shiftDay(first, i);
                const entry = plan.days.find(row => row.date === value);
                return (
                  <button key={value} aria-pressed={value === date} aria-current={value === session.today ? "date" : undefined}
                    aria-label={dayLabel(value, { dateStyle: "full" }) + (entry ? ", " + workTypes[entry.workType] : "")}
                    style={i ? undefined : { gridColumnStart: offset + 1 }} disabled={busy} onClick={() => select(value)}>
                    {i + 1}
                    {entry && <span data-work={entry.workType}>{workTypes[entry.workType]}</span>}
                  </button>
                );
              })}
            </div>
            <div className="tour-day">
              <h2>{dayLabel(date, { weekday: "short", month: "long", day: "numeric" })}</h2>
              {editable ? <DayForm customers={customers} changed={() => setDirty(true)} key={date + plan.version} day={day} date={date} busy={busy || confirming} save={change => {
                const remaining = plan.days.filter(row => row.date !== date);
                void save(change ? [...remaining, change] : remaining);
              }} /> : <p>{day ? describe(day) : "No activity planned."}</p>}
              {date <= session.today && <button className="open-day" disabled={busy || dirty} onClick={() => openDay(date)}>
                Open daily report <ArrowUpRight size={16} />
              </button>}
            </div>
          </div>
          <footer className="report-footer">
            <span className="muted" role="status">
              {dirty ? "Save this day before submitting the month." : confirming ? "Submit this month for review? Editing will be locked." :
                `${plan.days.length} of ${days} days planned · ${plan.days.filter(item => item.workType === "FIELD").length} field days`}
            </span>
            {editable && (session.user?.hasManager ? <div className="flex gap-2">
              {confirming && <button className="secondary" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>}
              <button className="primary" disabled={!plan.days.length || busy || dirty}
                onClick={() => confirming ? save(plan.days, true) : setConfirming(true)}>
                <Send size={16} />{confirming ? "Confirm submission" : "Submit plan"}
              </button>
            </div> : <span className="muted">No approving manager assigned</span>)}
          </footer>
        </>}
        {error && <div className="panel-head" role="alert">{error}
          <button className="secondary" onClick={() => {
            setPlan(undefined); setDirty(false); setConfirming(false); setError(""); setRefresh(refresh + 1);
          }}>Reload plan</button>
        </div>}
      </section>
    </>
  );
}

function DayForm({ day, date, busy, save, customers, changed }: {
  customers: Customer[]; changed: () => void;
  day?: TourDay; date: string; busy: boolean; save: (change?: TourDay) => void;
}) {
  const [type, setType] = useState<TourDay["workType"]>(day?.workType ?? "FIELD");
  function commit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    save({ date, workType: type, customerIds: fields.getAll("target").map(Number), town: String(fields.get("town") ?? "").trim(),
      jointWith: String(fields.get("joint") ?? "").trim() });
  }
  return (
    <form onSubmit={commit} onChange={changed}>
      <fieldset disabled={busy} className="grid gap-3">
        <label className="field">Work type
          <select value={type} onChange={e => setType(e.target.value as TourDay["workType"])}>
            {Object.entries(workTypes).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
          </select>
        </label>
        {type === "FIELD" && <>
          <label className="field">Town<input name="town" required pattern=".*\S.*" maxLength={100} defaultValue={day?.town} /></label>
          <label className="field">Working with (optional)<input name="joint" maxLength={100} defaultValue={day?.jointWith} /></label>
          <details className="targets">
            <summary>Planned visits</summary>
            {customers.filter(c => c.listed).map(c => <label key={c.id}>
              <input type="checkbox" name="target" value={c.id} defaultChecked={day?.customerIds.includes(c.id)} />
              {c.name} · {c.locality}
            </label>)}
            {!customers.some(c => c.listed) && <small>Add a listed customer to plan visits.</small>}
          </details>
        </>}
        <div className="flex flex-wrap gap-2">
          <button className="secondary" type="submit"><Check size={16} /> Save day</button>
          {day && <button className="danger" type="button" onClick={() => save()}><Trash2 size={15} /> Clear</button>}
        </div>
      </fieldset>
    </form>
  );
}

function describe(day: TourDay) {
  return [workTypes[day.workType], day.town, day.jointWith && "with " + day.jointWith, day.customerIds.length ? day.customerIds.length + " planned visits" : ""].filter(Boolean).join(" · ");
}

// Only submitted plans from direct reports appear in this review list.
export function Approvals({ csrf }: { csrf: string }) {
  const [items, setItems] = useState<Plan[]>();
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    tours.pending(controller.signal).then(rows => {
      if (!controller.signal.aborted) setItems(rows);
    }).catch(cause => {
      if (!controller.signal.aborted) setError(failureMessage(cause));
    });
    return () => controller.abort();
  }, [refresh]);

  async function review(event: FormEvent<HTMLFormElement>, plan: Plan) {
    event.preventDefault();
    const feedback = String(new FormData(event.currentTarget).get("feedback")).trim();
    const approve = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "approve";
    setMessage("");
    if (!approve && !feedback) {
      setError("Enter a reason before returning a plan.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      await tours.review(csrf, plan, approve, feedback);
      setItems(current => current?.filter(item => item !== plan));
      setMessage(`${monthName(plan.month)} · ${plan.repName} · ${approve ? "Approved" : "Returned for changes"}`);
    } catch (cause) {
      setError(failureMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Tour plans for review</h2>
        <button className="secondary" disabled={busy} onClick={() => {
          setError(""); setMessage(""); setItems(undefined); setRefresh(refresh + 1);
        }}><RefreshCw size={16} /> Refresh</button>
      </div>
      {error && <p role="alert" className="review-note">{error}</p>}
      {message && <p role="status" className="review-note done">{message}</p>}
      {!items && !error && <p className="empty">Loading submissions…</p>}
      {items?.length === 0 && <p className="empty">No tour plans waiting for your review.</p>}
      {items?.map(item => (
        <form className="review" key={item.owner + item.month} onSubmit={event => review(event, item)}>
          <h3>{item.repName} · {monthName(item.month)}</h3>
          {item.days.map(day => (
            <div key={day.date} className="review-row">
              <time>{dayLabel(day.date, { weekday: "short", day: "numeric", month: "short" })}</time>
              {describe(day)}
            </div>
          ))}
          <label className="field">Feedback
            <textarea name="feedback" maxLength={500} rows={2} placeholder="Required when requesting changes" />
          </label>
          <footer className="flex flex-wrap justify-end gap-2">
            <button className="secondary" disabled={busy} value="return">Request changes</button>
            <button className="primary" disabled={busy} value="approve"><Check size={17} /> Approve</button>
          </footer>
        </form>
      ))}
    </section>
  );
}
