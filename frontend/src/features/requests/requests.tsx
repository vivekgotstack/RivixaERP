// Manage expense and leave drafts, submission and the manager’s review inbox.
import { useState, type FormEvent } from "react";
import { CalendarDays, Check, Plus, ReceiptText, RefreshCw, Send, Trash2 } from "lucide-react";
import { send, type Session } from "../field/api";
import { dayLabel } from "../field/format";
import { Modal, money, Tabs, useAction, useRemote } from "../field/shared";
import { states } from "../planning/tours";
import { Approvals } from "../planning/tour-planner";

const types = {
  LEAVE: ["Casual", "Sick", "Earned", "Unpaid"],
  EXPENSE: ["Travel", "Meals", "Lodging", "Daily allowance", "Other"],
};
type Kind = keyof typeof types;
type Item = {
  id: number; version: number; repName: string; kind: Kind; category: string; startDate: string; endDate: string;
  amount: number | null; remarks: string; status: keyof typeof states; feedback: string;
};
const date = (day: string) => dayLabel(day, { dateStyle: "medium" });
const range = (row: Item) => date(row.startDate) + (row.startDate === row.endDate ? "" : " to " + date(row.endDate));

export function Requests({ session, kind }: { session: Session; kind: Kind }) {
  const { data, reload, fallback } = useRemote<Item[]>("requests");
  const [edit, setEdit] = useState<Item | "new">();
  const [filter, setFilter] = useState("All");
  const action = useAction();
  const [month, setMonth] = useState(session.today.slice(0, 7));
  const [confirmBatch, setConfirmBatch] = useState(false);
  const [submitted, setSubmitted] = useState("");
  const leave = kind === "LEAVE";
  const title = leave ? "Apply for leave" : "Add expense";
  const entries = data?.filter(i => i.kind === kind && (leave || i.startDate.startsWith(month))) ?? [];
  // Monthly submission includes all drafts in that month, independent of the display filter.
  const drafts = entries.filter(i => i.status === "DRAFT");
  const total = (items: Item[]) => money(items.reduce((n, i) => n + Math.round((i.amount ?? 0) * 100), 0) / 100);
  const visible = entries.filter(i => filter === "All" || states[i.status] === filter);
  const current = edit === "new" ? undefined : edit;

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    // The button used to submit the form decides between saving a draft and sending for review.
    const submit = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "submit";
    void action.run(async () => {
      await send("requests", session.csrf, {
        id: current?.id ?? null, version: current?.version ?? 0, kind, category: form.get("category"),
        startDate: form.get("startDate"), endDate: form.get(leave ? "endDate" : "startDate"),
        remarks: form.get("remarks"), amount: leave ? null : String(form.get("amount")), submit,
      });
      if (!leave) setMonth(String(form.get("startDate")).slice(0, 7));
      setSubmitted("");
      setEdit(undefined);
      setFilter("All");
      reload();
    });
  }

  // Send the versions from the confirmation screen so stale claims fail together.
  function submitBatch() {
    void action.run(async () => {
      await send("requests/submit-expenses", session.csrf, { month, drafts: drafts.map(({ id, version }) => ({ id, version })) });
      setSubmitted(drafts.length + " expenses submitted for review · " + total(drafts));
      setConfirmBatch(false);
      setFilter("All");
      reload();
    });
  }

  function discard(row: Item) {
    if (!window.confirm("Delete this draft?")) return;
    void action.run(async () => {
      await send("requests/" + row.id + "?version=" + row.version, session.csrf, undefined, "DELETE");
      reload();
    });
  }

  return <section className="panel">
    <div className="panel-head">
      <h2>{leave ? "Leave requests" : "Expense claims"} <span className="count">{entries.length}</span></h2>
      <button className="primary" onClick={() => { action.clear(); setEdit("new"); }}><Plus size={17} />{title}</button>
    </div>
    {!leave && <div className="tools">
      <label className="field">Claim month
        <input type="month" value={month} max={session.today.slice(0, 7)} onChange={event => {
          if (event.target.value) { setMonth(event.target.value); setSubmitted(""); }
        }} />
      </label>
      <div><small>Recorded this month</small><strong>{total(entries)}</strong></div>
      <div><small>Approved</small><strong>{total(entries.filter(i => i.status === "APPROVED"))}</strong></div>
      {!!drafts.length && session.user?.hasManager && <button className="secondary" disabled={action.busy}
        onClick={() => { action.clear(); setConfirmBatch(true); }}><Send size={15} />Submit drafts ({drafts.length})</button>}
    </div>}
    {submitted && <p role="status" className="review-note done">{submitted}</p>}
    {confirmBatch && <Modal title="Submit monthly drafts?" close={() => setConfirmBatch(false)} busy={action.busy}>
      <div className="grid gap-3 p-5">
        <p>{dayLabel(month + "-01", { month: "long", year: "numeric" })} · {drafts.length} drafts · {total(drafts)}</p>
        <div className="max-h-60 overflow-auto">{drafts.map(i => <div key={i.id} className="py-2 border-b border-slate-100">
          {date(i.startDate)} · {i.category} · {money(i.amount ?? 0)}<small>{i.remarks}</small>
        </div>)}</div>
        <small>All listed drafts will be locked until reviewed by {session.user?.managerName}.</small>
        {action.error && <p role="alert">{action.error}</p>}
        <button className="primary" disabled={action.busy} onClick={submitBatch}>Confirm submission</button>
      </div>
    </Modal>}
    <div className="tools">
      <Tabs items={["All", ...Object.values(states)]} current={filter} change={setFilter} label="Filter by status" />
      <button className="icon-btn" onClick={reload} aria-label="Refresh requests"><RefreshCw size={16} /></button>
    </div>
    {!data && fallback}
    {action.error && !edit && !confirmBatch && <p role="alert">{action.error}</p>}
    {data && !visible.length && <p className="empty">No {leave ? "leave requests" : "expenses"} in this view.</p>}
    {visible.map(row => <article className="item" key={row.id}>
      <div className="avatar">{leave ? <CalendarDays size={18} /> : <ReceiptText size={18} />}</div>
      <div className="grow min-w-0">
        <strong>{row.category}{row.amount != null && " · " + money(row.amount)}</strong>
        <small>{range(row)}</small>
        <p>{row.remarks}</p>
        {row.feedback && <p className="feedback">Manager feedback · {row.feedback}</p>}
      </div>
      <div className="item-actions">
        <span className={row.status === "APPROVED" ? "status done" : "status"}>{states[row.status]}</span>
        {(row.status === "DRAFT" || row.status === "RETURNED") &&
          <button className="link" onClick={() => { action.clear(); setEdit(row); }}>Edit &amp; submit</button>}
        {row.status === "DRAFT" && <button className="danger" disabled={action.busy} onClick={() => discard(row)}>
          <Trash2 size={14} />Discard
        </button>}
      </div>
    </article>)}
    {edit && <Modal title={current ? "Edit request" : title} busy={action.busy} close={() => setEdit(undefined)}>
      <form onSubmit={save}>
        <label className="field">{leave ? "Leave type" : "Expense category"}
          <select name="category" defaultValue={current?.category}>{types[kind].map(t => <option key={t}>{t}</option>)}</select>
        </label>
        <label className="field">{leave ? "From date" : "Expense date"}
          <input type="date" name="startDate" required max={leave ? undefined : session.today} defaultValue={current?.startDate ?? session.today} />
        </label>
        {leave ? <label className="field">Through date
          <input type="date" name="endDate" required defaultValue={current?.endDate ?? session.today} />
        </label> : <label className="field">Amount (INR)
          <input type="number" name="amount" inputMode="decimal" required min="0.01" max="9999999999.99" step="0.01" defaultValue={current?.amount ?? ""} />
        </label>}
        <label className="field">Remarks<textarea name="remarks" rows={3} required maxLength={500} defaultValue={current?.remarks} /></label>
        <small>{session.user?.managerName ? "Reviewed by " + session.user.managerName : "No manager assigned. You can save a draft."}</small>
        {action.error && <p role="alert">{action.error}</p>}
        <footer className="flex flex-wrap gap-2 justify-end">
          <button className="secondary" disabled={action.busy} value="draft">Save draft</button>
          <button className="primary" value="submit" disabled={!session.user?.hasManager || action.busy}><Send size={16} />Submit</button>
        </footer>
      </form>
    </Modal>}
  </section>;
}

const queues = ["Tour plans", "Leave", "Expenses"] as const;
// Route tour plan reviews to their calendar and show the other two queues here.
export function Inbox({ csrf }: { csrf: string }) {
  const [queue, setQueue] = useState<typeof queues[number]>("Tour plans");
  const { data, reload, fallback } = useRemote<Item[]>("requests?inbox=true");
  const action = useAction();
  const [notice, setNotice] = useState("");
  const items = data?.filter(i => i.kind === (queue === "Leave" ? "LEAVE" : "EXPENSE"));

  function review(event: FormEvent<HTMLFormElement>, row: Item) {
    event.preventDefault();
    const approve = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "approve";
    const feedback = String(new FormData(event.currentTarget).get("feedback")).trim();
    setNotice("");
    void action.run(async () => {
      await send("requests/" + row.id + "/review", csrf, { version: row.version, approve, feedback });
      setNotice(row.repName + " · " + (approve ? "Approved" : "Returned for changes"));
      reload();
    });
  }

  return <div className="stack">
    <div className="flex flex-wrap gap-3 items-center">
      <Tabs label="Approval inbox" items={queues} current={queue} change={value => { setQueue(value); setNotice(""); action.clear(); }} />
      {data && <small>{data.filter(i => i.kind === "LEAVE").length} leave · {data.filter(i => i.kind === "EXPENSE").length} expenses pending</small>}
    </div>
    {queue === "Tour plans" ? <Approvals csrf={csrf} /> : <section className="panel">
      <div className="panel-head"><h2>{queue} for review</h2>
        <button className="secondary" onClick={reload} disabled={action.busy}><RefreshCw size={16} />Refresh</button>
      </div>
      {action.error && <p role="alert">{action.error}</p>}
      {notice && <p className="review-note done" role="status">{notice}</p>}
      {!data && fallback}
      {items?.length === 0 && <p className="empty">No requests waiting for your review.</p>}
      {items?.map(row => <form key={row.id} className="review" onSubmit={event => review(event, row)}>
        <h3>{row.repName} · {row.category}{row.amount != null && " · " + money(row.amount)}</h3>
        <small>{range(row)}</small><p>{row.remarks}</p>
        <label className="field">Feedback<textarea name="feedback" maxLength={500} rows={2} placeholder="Required for changes" /></label>
        <footer className="flex flex-wrap gap-2 justify-end">
          <button className="secondary" value="return" disabled={action.busy}>Request changes</button>
          <button className="primary" value="approve" disabled={action.busy}><Check size={16} />Approve</button>
        </footer>
      </form>)}
    </section>}
  </div>;
}
