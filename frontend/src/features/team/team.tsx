// Display team notices, support conversations, presentation slides and the home summary.
import Image from "next/image";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight, Megaphone, Plus, Trash2 } from "lucide-react";
import { send, type Profile, type Session } from "../field/api";
import { dayLabel, shiftDay } from "../field/format";
import { Modal, useAction, useRemote } from "../field/shared";
import { states } from "../planning/tours";

const titles = {
  BULLETIN: ["Bulletin board", "Post notice"],
  AID: ["Visual aids", "Upload visual aid"],
  SUPPORT: ["Support", "New ticket"],
};
type Kind = keyof typeof titles;
type Post = { id: number; author: string; displayName: string; title: string; body: string; createdAt: string; reply: string | null };
type Overview = { lastEntry: string | null; lastSubmission: string | null; nextPlan: keyof typeof states | null; pendingReviews: number; overdue: number; dueToday: number };
const date = (s: string | null) => s ? dayLabel(s, { day: "numeric", month: "short", year: "numeric" }) : "None yet";
const imageUrl = (post: Post) => "/api/team/aids/" + post.id;

export function HomeSummary({ user, today, followUps, openMonth, inbox }: {
  user: Profile; today: string; followUps: () => void; openMonth: (value: string) => void; inbox: () => void;
}) {
  const { data, fallback } = useRemote<Overview>("insights/overview");
  // Starting on day one and adding 31 days always reaches the following month.
  const nextMonth = shiftDay(today.slice(0, 7) + "-01", 31).slice(0, 7) + "-01";
  return <section className="panel">
    <div className="panel-head"><h2>{user.displayName}</h2><span className="status done">{user.designation}</span></div>
    <dl className="facts">
      <div><dt>Division</dt><dd>{user.division}</dd></div>
      <div><dt>HQ</dt><dd>{user.territory}</dd></div>
      <div><dt>Manager</dt><dd>{user.managerName ?? "Unassigned"}</dd></div>
      {data && <>
        <div><dt>Follow-ups</dt><dd><button className="link" onClick={followUps}>
          {data.overdue} overdue · {data.dueToday} today <ArrowUpRight size={14} />
        </button></dd></div>
        <div><dt>Last DCR entered</dt><dd>{date(data.lastEntry)}</dd></div>
        <div><dt>Last DCR submitted</dt><dd>{date(data.lastSubmission)}</dd></div>
        <div><dt>{dayLabel(nextMonth, { month: "long" })} tour plan</dt>
          <dd><button className="link" onClick={() => openMonth(nextMonth)}>{data.nextPlan ? states[data.nextPlan] : "Pending"} <ArrowUpRight size={14} /></button></dd>
        </div>
        {user.managesTeam && <div><dt>Approvals</dt><dd><button className="link" onClick={inbox}>{data.pendingReviews} pending</button></dd></div>}
      </>}
    </dl>
    {!data && fallback}
  </section>;
}

export function Team({ session, kind }: { session: Session; kind: Kind }) {
  const { data, fallback, reload } = useRemote<Post[]>("team?kind=" + kind);
  const [adding, setAdding] = useState(false);
  const [slide, setSlide] = useState<number>();
  const action = useAction();
  const user = session.user!;
  // A rep needs a manager for support. Only managers can publish slides and announcements.
  const canAdd = kind === "SUPPORT" ? user.hasManager : user.managesTeam;
  const [title, label] = titles[kind];
  const selected = slide === undefined ? undefined : data?.[slide];

  useEffect(() => {
    if (slide === undefined || !data) return;
    // Enable slide navigation only while a presentation is open.
    function move(event: KeyboardEvent) {
      if (event.key === "ArrowLeft") setSlide(n => Math.max(0, (n ?? 0) - 1));
      if (event.key === "ArrowRight") setSlide(n => Math.min((data?.length ?? 1) - 1, (n ?? 0) + 1));
    }
    window.addEventListener("keydown", move);
    return () => window.removeEventListener("keydown", move);
  }, [slide, data]);

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void action.run(async () => {
      if (kind === "AID") await send("team/aids", session.csrf, form);
      else await send("team", session.csrf, { kind, title: form.get("title"), body: form.get("body") });
      setAdding(false);
      reload();
    });
  }

  function answer(event: FormEvent<HTMLFormElement>, post: Post) {
    event.preventDefault();
    const reply = new FormData(event.currentTarget).get("reply");
    void action.run(async () => {
      await send("team/" + post.id + "/answer", session.csrf, { reply });
      reload();
    });
  }

  function remove(post: Post) {
    if (!window.confirm("Remove “" + post.title + "” from the team?")) return;
    void action.run(async () => {
      await send("team/" + post.id, session.csrf, undefined, "DELETE");
      reload();
    });
  }

  return <section className="panel">
    <div className="panel-head">
      <h2 className="flex items-center gap-2">{kind === "BULLETIN" && <Megaphone size={18} />}{title}</h2>
      {canAdd && <button className="secondary" onClick={() => { action.clear(); setAdding(true); }}><Plus size={16} />{label}</button>}
    </div>
    {!adding && action.error && <p role="alert">{action.error}</p>}
    {!data && fallback}
    {data?.length === 0 && <p className="empty">{kind === "SUPPORT" ? "No support tickets." :
      kind === "AID" ? "No visual aids yet. Managers can share PNG or JPEG slides here." : "No team notices."}</p>}
    <div className={kind === "AID" ? "library" : ""}>
      {data?.map((post, index) => <article className="post" key={post.id}>
        {kind === "AID" && <button className="thumbnail" aria-label={"Present " + post.title} onClick={() => setSlide(index)}>
          <Image src={imageUrl(post) + "?preview=true"} unoptimized width={440} height={280} alt={post.title} />
        </button>}
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3>{post.title}</h3>
            <small>{post.displayName} · {new Date(post.createdAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium" })}</small>
          </div>
          {kind !== "SUPPORT" && post.author === user.username &&
            <button className="icon-btn" aria-label={"Remove " + post.title} disabled={action.busy} onClick={() => remove(post)}><Trash2 size={15} /></button>}
          {kind === "SUPPORT" && <span className={post.reply ? "status done" : "status"}>{post.reply ? "Answered" : "Open"}</span>}
        </div>
        {post.body && <p>{post.body}</p>}
        {post.reply && <p className="feedback">Manager reply · {post.reply}</p>}
        {kind === "SUPPORT" && !post.reply && post.author !== user.username &&
          <form className="grid gap-2 mt-3" onSubmit={event => answer(event, post)}>
            <label className="field">Reply<textarea name="reply" rows={2} maxLength={1000} required /></label>
            <button className="secondary justify-self-end" disabled={action.busy}>Send reply</button>
          </form>}
      </article>)}
    </div>
    {adding && <Modal title={label} busy={action.busy} close={() => setAdding(false)}>
      <form onSubmit={create}>
        <label className="field">Title<input name="title" maxLength={120} required /></label>
        {kind === "AID" ? <label className="field">Slide image
          <input type="file" name="image" accept="image/jpeg,image/png" required />
          <small>PNG or JPEG · up to 1 MB and 12 megapixels. Visible to your direct reports.</small>
        </label> : <label className="field">Message<textarea name="body" rows={5} maxLength={1500} required />
          <small>{kind === "SUPPORT" ? "Sent to your manager. Leave out passwords and patient information." : "Visible to your direct reports."}</small>
        </label>}
        {action.error && <p role="alert">{action.error}</p>}
        <button className="primary" disabled={action.busy}>{label}</button>
      </form>
    </Modal>}
    {data && selected && slide !== undefined && <Modal title={selected.title} wide close={() => setSlide(undefined)}>
      <Image className="slide" src={imageUrl(selected)} unoptimized width={1440} height={1000} alt={selected.title} />
      <footer className="report-footer">
        <button className="secondary" disabled={!slide} onClick={() => setSlide(slide - 1)}><ChevronLeft size={16} />Previous</button>
        <small>{slide + 1} / {data.length}</small>
        <button className="secondary" disabled={slide === data.length - 1} onClick={() => setSlide(slide + 1)}>Next<ChevronRight size={16} /></button>
      </footer>
    </Modal>}
  </section>;
}
