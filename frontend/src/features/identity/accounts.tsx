// Handle password changes and admin setup of employee accounts.
import { useState, type FormEvent } from "react";
import { KeyRound, Search, UserPlus } from "lucide-react";
import { send, type Session } from "../field/api";
import { initials } from "../field/format";
import { Modal, useAction, useRemote } from "../field/shared";

type Employee = {
  username: string; displayName: string; designation: string; territory: string; division: string;
  managerId: string | null; administrator: boolean; enabled: boolean; mustChangePassword: boolean; accessVersion: number;
};

// A temporary account must replace its password before opening the workspace.
export function PasswordForm({ session }: { session: Session }) {
  const action = useAction();
  const [mismatch, setMismatch] = useState(false);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (form.get("replacement") !== form.get("confirm")) {
      setMismatch(true);
      return;
    }
    void action.run(async () => {
      await send("password", session.csrf, { current: form.get("current"), replacement: form.get("replacement") });
      location.reload();
    });
  }
  return <form onSubmit={submit} onChange={() => setMismatch(false)}>
    <input type="hidden" autoComplete="username" value={session.user?.username} />
    <label className="field">Current password<input type="password" name="current" required autoComplete="current-password" maxLength={72} /></label>
    <label className="field">New password<input type="password" name="replacement" autoComplete="new-password" required minLength={12} maxLength={72} />
      <small>Use at least 12 characters.</small>
    </label>
    <label className="field">Confirm password<input type="password" name="confirm" autoComplete="new-password" required minLength={12} maxLength={72} /></label>
    {mismatch && <p role="alert">The new passwords must match.</p>}
    {action.error && <p role="alert">{action.error}</p>}
    <button className="primary" disabled={action.busy}><KeyRound size={16} />Save password and sign out</button>
  </form>;
}

export function Employees({ session }: { session: Session }) {
  const { data, reload, fallback } = useRemote<Employee[]>("employees");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<"new" | Employee>();
  const [notice, setNotice] = useState("");
  const rows = data?.filter(e => [e.username, e.displayName, e.territory, e.designation, e.division].join(" ")
    .toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="panel">
    <div className="panel-head">
      <label className="input-icon"><Search size={17} />
        <input type="search" value={query} placeholder="Name, ID or territory" aria-label="Find employee"
          onChange={event => setQuery(event.target.value)} />
      </label>
      <button className="primary" onClick={() => setEditing("new")}><UserPlus size={16} />Add employee</button>
    </div>
    {notice && <p role="status" className="review-note done">{notice}</p>}
    {!data && fallback}
    {rows?.length === 0 && <p className="empty">No employees match this search.</p>}
    {rows?.map(e => <article className="item" key={e.username}>
      <div className="avatar">{initials(e.displayName)}</div>
      <div className="grow min-w-0">
        <strong>{e.displayName}</strong><small>{e.username} · {e.designation} · {e.territory} · {e.division}</small>
        {e.managerId && <small>Reports to {data?.find(p => p.username === e.managerId)?.displayName}</small>}
      </div>
      <div className="item-actions">
        <span className={e.enabled && !e.mustChangePassword ? "status done" : "status"}>
          {!e.enabled ? "Disabled" : e.mustChangePassword ? "Setup pending" : e.administrator ? "Administrator" : "Active"}
        </span>
        {!e.administrator && <button className="link" onClick={() => setEditing(e)}>Manage access</button>}
      </div>
    </article>)}
    {editing && data && <EmployeeForm csrf={session.csrf} employee={editing === "new" ? undefined : editing}
      people={data} close={() => setEditing(undefined)} saved={name => {
        setNotice(name + (editing === "new" ? " added. Share the temporary password privately." : " updated. Previous sessions have been revoked."));
        setEditing(undefined); setQuery(""); reload();
      }} />}
  </section>;
}

function EmployeeForm({ csrf, employee, people, close, saved }: {
  csrf: string; employee?: Employee; people: Employee[]; close: () => void; saved: (name: string) => void;
}) {
  const [level, setLevel] = useState(employee?.designation ?? "MR");
  // Match the backend reporting hierarchy when listing possible managers.
  const managers = people.filter(p => p.enabled && (p.designation === "RSM" || (level === "MR" && p.designation === "ASM")));
  const action = useAction();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    // A regional manager can be at the top of the hierarchy and have no manager.
    const managerId = form.get("managerId");
    const temporaryPassword = form.get("temporaryPassword");
    void action.run(async () => {
      if (employee) {
        await send("employees/" + encodeURIComponent(employee.username), csrf, {
          enabled: form.get("enabled") === "yes", managerId, version: employee.accessVersion, temporaryPassword,
        }, "PUT");
      } else {
        await send("employees", csrf, {
          username: form.get("username"), displayName: form.get("displayName"), designation: level,
          territory: form.get("territory"), division: form.get("division"), managerId, temporaryPassword,
        });
      }
      saved(employee?.displayName ?? String(form.get("displayName")));
    });
  }
  return <Modal title={employee ? "Access · " + employee.displayName : "Add employee"} close={close} busy={action.busy}>
    <form onSubmit={submit} className="dialog-form">
      {employee ? <label className="field">Account access
        <select name="enabled" defaultValue={employee.enabled ? "yes" : "no"}>
          <option value="yes">Enabled</option><option value="no">Disabled</option>
        </select>
      </label> : <>
        <label className="field">Full name<input required name="displayName" maxLength={100} /></label>
        <label className="field">Employee ID<input required name="username" autoComplete="off" maxLength={64}
          pattern="[a-z0-9][a-z0-9._\-]{2,63}" placeholder="e.g. mr.lucknow01" />
          <small>Use 3 or more lowercase letters, digits, dots, underscores or hyphens.</small>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="field">Division<input name="division" required defaultValue="Rivixa" maxLength={80} /></label>
          <label className="field">HQ<input name="territory" required maxLength={100} /></label>
        </div>
        <label className="field">Designation<select value={level} onChange={e => setLevel(e.target.value)}>
          <option value="MR">Medical representative</option><option value="ASM">Area sales manager</option>
          <option value="RSM">Regional sales manager</option>
        </select></label>
      </>}
      {level !== "RSM" && <label className="field">Reports to
        <select key={level} name="managerId" required defaultValue={employee?.managerId ?? ""}>
          <option value="">Choose manager</option>
          {managers.map(p => <option value={p.username} key={p.username}>{p.displayName} · {p.territory}</option>)}
        </select>
      </label>}
      <label className="field">Temporary password {employee && "(optional reset)"}
        <input name="temporaryPassword" type="password" autoComplete="new-password" required={!employee} minLength={12} maxLength={72} />
        <small>At least 12 characters. The employee must replace it at sign-in.</small>
      </label>
      {action.error && <p role="alert">{action.error}</p>}
      <button disabled={action.busy} className="primary">{employee ? "Save access changes" : "Create account"}</button>
    </form>
  </Modal>;
}
