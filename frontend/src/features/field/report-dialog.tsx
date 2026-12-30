// Handle logging, editing, removing and submitting visits in one dialog.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { CalendarClock, Trash2, X } from "lucide-react";
import { ApiError, failureMessage, type Customer, type Report, type Visit } from "./api";
import { dayLabel, shiftDay } from "./format";

export type Editor = { kind: "visit"; index?: number; customerId?: number } | { kind: "submit" };

type Props = {
  editor: Editor;
  customers: Customer[];
  report: Report;
  today: string;
  close: () => void;
  save: (visits: Visit[], submit: boolean) => Promise<void>;
};

export function ReportDialog({ editor, customers, report, today, close, save }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(false);
  const [removing, setRemoving] = useState(false);
  const submit = editor.kind === "submit";
  const index = submit ? undefined : editor.index;
  // Use the original list index because the visible rows may be sorted or filtered.
  const original = index === undefined ? undefined : report.visits[index];
  const [due, setDue] = useState(original?.followUpOn ?? "");
  const scheduled = report.visits.filter(v => v.followUpOn).length;
  const readOnly = Boolean(report.submittedAt);
  const date = dayLabel(report.day, { dateStyle: "medium" });
  const title = submit ? "Submit daily report?" : removing ? "Remove visit?" :
    readOnly ? "Visit details" : original ? "Edit visit" : "Log visit";

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (readOnly || busy || reload) return;
    // Edit a copy so cancelling a dialog or losing a request never changes the saved view.
    let visits = [...report.visits];
    if (removing) {
      visits = visits.filter((_, i) => i !== index);
    } else if (!submit) {
      const form = new FormData(event.currentTarget);
      const visit = {
        customerId: Number(form.get("customer")),
        visitTime: String(form.get("time")),
        notes: String(form.get("notes")).trim(),
        followUpOn: due || null,
      };
      if (due && !visit.notes) {
        setError("Add a note about what to follow up on.");
        return;
      }
      if (visits.some((v, i) => i !== index && v.customerId === visit.customerId && v.visitTime === visit.visitTime)) {
        setError("This customer already has a visit at that time.");
        return;
      }
      visits[index ?? visits.length] = visit;
    }

    setBusy(true);
    setError("");
    try {
      await save(visits, submit);
    } catch (cause) {
      setError(failureMessage(cause));
      // A stale report or session must be reloaded before trying another write.
      setReload(cause instanceof ApiError && [401, 403, 409].includes(cause.status));
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="dialog-title" onCancel={event => {
      event.preventDefault();
      if (!busy) close();
    }}>
      <form onSubmit={confirm}>
        <header className="flex items-center justify-between">
          <h2 id="dialog-title">{title}</h2>
          <button type="button" className="icon-btn" disabled={busy} onClick={close} aria-label="Close"><X size={20} /></button>
        </header>
        {removing && <p>This visit will be removed from your draft for {date}.</p>}
        {submit ? <p>{report.workType === "OFFICE" ? "Office day" : report.visits.length + " visits"} on {date}.
          {scheduled > 0 && " Submitting will schedule " + scheduled + (scheduled === 1 ? " follow-up." : " follow-ups.")}
          {" "}Once submitted, this report can no longer be edited.</p>
          : <fieldset className={removing ? "hidden" : "grid gap-4"} disabled={busy || readOnly || removing}>
            <label className="field">Customer
              <select name="customer" required defaultValue={original?.customerId ?? editor.customerId ?? ""}>
                <option value="" disabled>Select doctor or chemist</option>
                {customers.map(c => <option key={c.id} value={c.id}>{c.name} · {c.locality}{!c.listed && " (unlisted)"}</option>)}
              </select>
            </label>
            <label className="field">Visit time · {date} (IST)
              <input type="time" name="time" required defaultValue={original?.visitTime ?? new Date().toLocaleTimeString(
                "en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })} />
            </label>
            <label className="field">{due ? "Notes and next steps" : "Notes (optional)"}
              <textarea rows={3} name="notes" required={Boolean(due)} maxLength={500} defaultValue={original?.notes} placeholder="Topics covered or next steps" />
            </label>
            {due ? <div className="grid gap-2">
              <label className="field">{readOnly ? "Original follow-up date" : "Follow up on"}
                <input type="date" min={report.day} max="9999-12-31" value={due}
                  onChange={e => setDue(e.target.value)} />
              </label>
              {!readOnly && <>
                <div className="flex flex-wrap gap-3">
                  <button type="button" className="link" onClick={() => setDue(shiftDay(today, 1))}>Tomorrow</button>
                  <button type="button" className="link" onClick={() => setDue(shiftDay(today, 7))}>In a week</button>
                  <button type="button" className="link ml-auto" onClick={() => setDue("")}>Remove date</button>
                </div>
                <small>Your notes appear in Follow-ups when you submit the report.</small>
              </>}
            </div> : !readOnly && <button type="button" className="link" onClick={() => setDue(shiftDay(today, 1))}>
              <CalendarClock size={16} />Add follow-up
            </button>}
          </fieldset>}
        {error && <p role="alert">{error}</p>}
        {!readOnly && <footer className="flex flex-wrap items-center justify-end gap-2">
          {original && !removing && !reload && (
            <button type="button" className="danger mr-auto" disabled={busy}
              onClick={() => { setRemoving(true); setError(""); }}><Trash2 size={16} /> Remove</button>
          )}
          <button className="secondary" type="button" onClick={() => removing ? setRemoving(false) : close()} disabled={busy}>Cancel</button>
          {reload ? <button className="primary" type="button" onClick={() => location.reload()}>Reload</button> :
            <button className={removing ? "primary destructive" : "primary"} disabled={busy} type="submit">
              {busy ? "Saving…" : removing ? "Remove visit" : submit ? "Submit report" : "Save visit"}
            </button>}
        </footer>}
      </form>
    </dialog>
  );
}
