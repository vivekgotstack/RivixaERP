// Show submitted visits and current follow-up status for one doctor or chemist.
import { useState } from "react";
import { CheckCircle2, ChevronLeft, ChevronRight, CalendarClock } from "lucide-react";
import { dayLabel, timeLabel } from "../field/format";
import { Modal, useRemote } from "../field/shared";

type Contact = { day: string; time: string; notes: string; dueOn: string | null; completed: boolean };
type History = { visits: Contact[]; next: string | null };
const date = (day: string) => dayLabel(day, { dateStyle: "medium" });

export function VisitHistory({ customer, close, openDay }: {
  customer: { id: number; name: string }; close: () => void; openDay: (day: string) => void;
}) {
  // Store page boundaries only. Going back fetches the latest task status.
  const [pages, setPages] = useState<string[]>([]);
  const before = pages.at(-1);
  const path = "customers/" + customer.id + "/history" + (before ? "?before=" + encodeURIComponent(before) : "");
  const { data, fallback } = useRemote<History>(path);
  const next = data?.next;
  return <Modal title="Visit history" close={close}>
    <div className="contact-head"><strong>{customer.name}</strong><small>Submitted reports only</small></div>
    {!data ? fallback : <div className="contact-list" key={before}>
      {!data.visits.length && <p className="empty">No submitted visits for this customer yet.</p>}
      {data.visits.map(v => <article key={v.day + v.time}>
        <button className="link" onClick={() => { close(); openDay(v.day); }}>
          {date(v.day)} · {timeLabel(v.time)}<ChevronRight size={15} />
        </button>
        <p>{v.notes || "No notes recorded"}</p>
        {v.dueOn && <small className="flex items-center gap-1">
          {v.completed ? <><CheckCircle2 size={14} />Follow-up complete</> :
            <><CalendarClock size={14} />Follow up by {date(v.dueOn)}</>}
        </small>}
      </article>)}
    </div>}
    {(pages.length > 0 || next) && <div className="panel-head">
      <button className="secondary" disabled={!pages.length} onClick={() => setPages(pages.slice(0, -1))}>
        <ChevronLeft size={15} />Newer</button>
      <button className="secondary" disabled={!next} onClick={() => next && setPages([...pages, next])}>
        Older<ChevronRight size={15} /></button>
    </div>}
  </Modal>;
}
