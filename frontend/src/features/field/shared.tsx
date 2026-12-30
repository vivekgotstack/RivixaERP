// Provide reusable loading, action, dialog, tab and currency helpers for feature screens.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { RefreshCw, X } from "lucide-react";
import { failureMessage, request } from "./api";

export function useRemote<T>(path: string) {
  const [revision, bump] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: T; error?: string }>();
  // Combine the query and reload number so an old response cannot appear under a new filter.
  const key = path + ":" + revision;
  useEffect(() => {
    const controller = new AbortController();
    request<T>(path, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setResult({ key, data });
    }).catch(cause => {
      if (!controller.signal.aborted) setResult({ key, error: failureMessage(cause) });
    });
    return () => controller.abort();
  }, [key, path]);
  const current = result?.key === key ? result : undefined;
  const reload = () => bump(n => n + 1);
  const fallback = current?.error ? <div role="alert" className="flex flex-wrap items-center gap-3">
    {current.error}<button className="secondary" onClick={reload}><RefreshCw size={15} />Retry</button>
  </div> : <p role="status" className="empty">Loading…</p>;
  return { data: current?.data, reload, fallback };
}

// Disable repeat clicks and translate request failures into messages the form can display.
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try { await action(); }
    catch (cause) { setError(failureMessage(cause)); }
    finally { setBusy(false); }
  }
  return { busy, error, run, clear: () => setError("") };
}

export function Modal({ title, children, close, busy = false, wide = false }: {
  title: string; children: ReactNode; close: () => void; busy?: boolean; wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = ref.current!;
    // The native modal keeps keyboard focus inside the dialog and handles Escape.
    element.showModal();
    return () => element.close();
  }, []);
  return <dialog ref={ref} className={wide ? "wide" : ""} aria-label={title}
    onCancel={event => { event.preventDefault(); if (!busy) close(); }}>
    <div className="panel-head"><h2>{title}</h2>
      <button className="icon-btn" disabled={busy} aria-label="Close" onClick={close}><X size={19} /></button>
    </div>
    {children}
  </dialog>;
}

export const money = (value: number) => value.toLocaleString("en-IN", {
  style: "currency", currency: "INR", minimumFractionDigits: 2,
});

export function Tabs<T extends string>({ items, current, change, label }: {
  items: readonly T[]; current: T; change: (item: NoInfer<T>) => void; label: string;
}) {
  return <div className="choices" role="group" aria-label={label}>
    {items.map(item => <button key={item} aria-pressed={current === item} onClick={() => change(item)}>{item}</button>)}
  </div>;
}
