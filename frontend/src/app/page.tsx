// Choose the login form, password setup or signed-in workspace based on the server session.
"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, Check, Eye, EyeOff, LockKeyhole, UserRound, UsersRound } from "lucide-react";
import { api, failureMessage, type Session } from "@/features/field/api";
import { Brand } from "@/features/field/brand";
import { PasswordForm } from "@/features/identity/accounts";
import { Workspace } from "@/features/field/workspace";

export default function Home() {
  const [session, setSession] = useState<Session>();
  const [error, setError] = useState("");
  const [account, setAccount] = useState("demo");
  const [manual, setManual] = useState(false);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    // A sleeping demo server can take time to start. Retry the read while the page stays open.
    async function connect(attempt: number) {
      try {
        const result = await api.session(controller.signal);
        if (!controller.signal.aborted) setSession(result);
      } catch {
        if (controller.signal.aborted) return;
        if (attempt < 6) timer = setTimeout(() => connect(attempt + 1), 2000);
        else setError("Cannot connect to Rivixa. Check that the backend is running.");
      }
    }
    void connect(0);
    return () => { controller.abort(); clearTimeout(timer); };
  }, []);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || busy) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      // Spring changes the session at login. Fetch the new CSRF token before making any edits.
      await api.login(session.csrf, String(data.get("username")).trim(), String(data.get("password")));
      setSession(await api.session());
    } catch (cause) {
      setError(failureMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  if (session?.user?.mustChangePassword) return (
    <main className="grid min-h-dvh place-content-center px-4">
      <section className="panel account-setup">
        <Brand />
        <h1>Set your password</h1>
        <p className="muted">Welcome, {session.user.displayName}. Replace your temporary password before continuing.</p>
        <PasswordForm session={session} />
        <button type="button" className="link" onClick={async () => { await api.logout(session.csrf); location.reload(); }}>Sign out</button>
      </section>
    </main>
  );

  if (session?.user) return <Workspace session={session} user={session.user} />;

  return (
    <main className="login">
      <section className="login-main">
        <Brand />
        <form className="sign-in" onSubmit={signIn}>
          <div><h1>Welcome back</h1><p className="muted">Sign in to your field workspace.</p></div>
          {!session ? error ? <button type="button" className="secondary" onClick={() => location.reload()}>Retry connection</button>
            : <p role="status" className="muted">Connecting to Rivixa…</p> : <>
            {session.demo && !manual ? <fieldset disabled={busy}>
              <legend>Demo account</legend>
              <div className="roles">
                {[
                  { id: "demo", name: "Aarav Sharma", role: "Medical rep", icon: UserRound },
                  { id: "manager", name: "Mira Jain", role: "Manager", icon: UsersRound },
                ].map(({ id, role, name, icon: Icon }) => (
                  <label key={id}>
                    <input type="radio" name="username" value={id} checked={account === id} onChange={() => setAccount(id)} />
                    <Icon size={20} />{account === id && <Check size={16} />}
                    <strong>{role}</strong><small>{name}</small>
                  </label>
                ))}
              </div>
            </fieldset> : <label className="field">Employee ID
              <span className="input-icon"><UserRound size={18} />
                <input name="username" required autoComplete="username" maxLength={64} placeholder="Enter employee ID" />
              </span>
            </label>}
            <label className="field">Password
              <span className="input-icon">
                <LockKeyhole size={18} />
                <input key={String(manual)} name="password" required type={show ? "text" : "password"} autoComplete="current-password"
                  placeholder="Enter password" defaultValue={session.demo && !manual ? "rivixa-demo" : ""} />
                <button type="button" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow(!show)}>
                  {show ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </span>
            </label>
            <button className="primary" disabled={busy}>{busy ? "Signing in…" : "Sign in"}<ArrowRight size={18} /></button>
            {session.demo && <button className="link justify-center" type="button" disabled={busy}
              onClick={() => { setManual(!manual); setError(""); setShow(false); }}>
              {manual ? "Choose a demo account" : "Sign in with employee ID"}
            </button>}
            {session.demo && <small className="text-center">Demo workspace &middot; Fictional customer data</small>}
          </>}
          {error && <p role="alert">{error}</p>}
        </form>
        <small>&copy; Rivixa Lifesciences Private Limited</small>
      </section>
      <aside className="login-art" aria-hidden="true">
        <Helix />
        <div><span>Rivixa ERP</span><h2>Field operations</h2><p>Visits, tour plans and daily reports in one place.</p></div>
      </aside>
    </main>
  );
}

// Draw the background with SVG so it scales without an extra image download.
function Helix() {
  const rungs = Array.from({ length: 95 }, (_, i) => {
    const phase = i * 0.155;
    const x = Math.cos(phase) * 150;
    const z = Math.sin(phase);
    const y = i * 14 - 660;
    return { x, y, z };
  });
  return (
    <svg viewBox="0 0 650 900" preserveAspectRatio="xMidYMid slice">
      <defs>
        <radialGradient id="orb" cx=".32" cy=".2" r=".83">
          <stop stopColor="white" /><stop offset=".36" stopColor="#84eeff" />
          <stop offset=".9" stopColor="#168ce1" /><stop offset="1" stopColor="#74dfff" />
        </radialGradient>
      </defs>
      <g transform="translate(336 348) rotate(37)">
        {rungs.map(({ x, y, z }) => (
          <line key={y} x1={x} x2={-x} y1={y - z * 44} y2={y + z * 44} stroke="#81daff" strokeWidth="3" opacity=".42" />
        ))}
        {rungs.flatMap(({ x, y, z }) => [1, -1].map(side => (
          <circle key={y + side} cx={x * side} cy={y - side * z * 44} r={12 + side * z * 5}
            fill="url(#orb)" opacity={0.65 + side * z * 0.35} />
        )))}
      </g>
    </svg>
  );
}
