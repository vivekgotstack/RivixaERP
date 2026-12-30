// Search the customer directory, add contacts and open visits or customer history.
import { useState, type FormEvent } from "react";
import { VisitHistory } from "../followup/history";
import { History, Plus, Search, Stethoscope, Store, UserPlus } from "lucide-react";
import { send, type Customer } from "./api";
import { dayLabel } from "./format";
import { Modal, Tabs, useAction } from "./shared";

const categories = ["All", "Listed doctors", "Unlisted doctors", "Chemists"] as const;
const typeOf = (c: Customer) => c.kind === "CHEMIST" ? "Chemists" : c.listed ? "Listed doctors" : "Unlisted doctors";

export function Directory({ customers, csrf, day, onAdd, onVisit, openDay }: {
  openDay: (day: string) => void;
  customers: Customer[]; csrf: string; day: string; onAdd: (c: Customer) => void; onVisit?: (id: number) => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<typeof categories[number]>("All");
  const [history, setHistory] = useState<Customer>();
  const [adding, setAdding] = useState(false);
  const action = useAction();
  // Use the directory already loaded by the workspace so typing never sends a network request.
  const filtered = customers.filter(c => (filter === "All" || typeOf(c) === filter) &&
    [c.name, c.locality, c.kind, c.segment].join(" ").toLowerCase().includes(query.trim().toLowerCase()));

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const type = form.get("type");
    void action.run(async () => {
      const created = await send<Customer>("customers", csrf, {
        name: form.get("name"), locality: form.get("locality"), segment: form.get("segment"),
        listed: type !== "Unlisted doctors", kind: type === "Chemists" ? "CHEMIST" : "DOCTOR",
      });
      // Update the shared list and keep the newly added customer in view.
      onAdd(created);
      setAdding(false);
      setQuery(created.name);
      setFilter("All");
    });
  }

  return <section className="panel">
    <div className="panel-head">
      <label className="input-icon"><Search size={17} />
        <input type="search" placeholder="Name or locality" aria-label="Search customers"
          value={query} onChange={event => setQuery(event.target.value)} />
      </label>
      <button className="primary" onClick={() => { action.clear(); setAdding(true); }}>
        <UserPlus size={16} />Add customer
      </button>
    </div>
    <div className="tools">
      <Tabs items={categories} current={filter} change={setFilter} label="Customer type" />
      <small>{filtered.length} results · {dayLabel(day, { day: "numeric", month: "short" })} · {onVisit ? "Open for visits" : "Visits locked"}</small>
    </div>
    {!filtered.length && <p className="empty">No matching customers.</p>}
    {filtered.map(customer => (
      <div className="customer-row" key={customer.id}>
        <div className={`avatar ${customer.kind}`}>
          {customer.kind === "DOCTOR" ? <Stethoscope size={19} /> : <Store size={19} />}
        </div>
        <div className="grow min-w-0"><strong>{customer.name}</strong>
          <small>{typeOf(customer).slice(0, -1)} · {customer.locality} · {customer.segment}</small>
        </div>
        <button className="icon-btn" onClick={() => setHistory(customer)} title="Visit history"
          aria-label={"Visit history for " + customer.name}><History size={17} /></button>
        {onVisit && <button className="secondary" onClick={() => onVisit(customer.id)}><Plus size={16} />Log visit</button>}
      </div>
    ))}
    {history && <VisitHistory customer={history} openDay={openDay} close={() => setHistory(undefined)} />}
    {adding && <Modal title="Add customer" close={() => setAdding(false)} busy={action.busy}>
      <form onSubmit={add}>
        <label className="field">Customer type<select name="type" defaultValue={filter === "All" ? "Listed doctors" : filter}>
          {categories.slice(1).map(t => <option key={t} value={t}>{t.slice(0, -1)}</option>)}
        </select></label>
        <label className="field">Name<input name="name" required maxLength={100} /></label>
        <label className="field">Town or locality<input name="locality" required maxLength={100} /></label>
        <label className="field">Segment<select name="segment">
          {["NOP", "A", "B", "C", "D"].map(s => <option key={s}>{s}</option>)}
        </select></label>
        {action.error && <p role="alert">{action.error}</p>}
        <button className="primary" disabled={action.busy}>Save customer</button>
      </form>
    </Modal>}
  </section>;
}
