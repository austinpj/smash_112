"use client";
import { useEffect, useRef, useState } from "react";

// Chat with the AI coach: "I skipped the gym because…" → a short, practical plan.
const SUGGESTIONS = [
  "I skipped the gym today 😓",
  "I ate a lot at a party / wedding",
  "I'm feeling tired and sore",
  "I'm busy this week — only 2 days to train",
  "My weight isn't moving — what should I change?",
];

export default function CoachChat({ context, storageKey }) {
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const endRef = useRef(null);

  useEffect(() => { try { setMsgs(JSON.parse(localStorage.getItem(storageKey) || "[]")); } catch {} }, [storageKey]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, [msgs, busy]);
  const keep = (list) => { try { localStorage.setItem(storageKey, JSON.stringify(list.slice(-30))); } catch {} };

  async function send(t) {
    const msg = (t ?? text).trim();
    if (!msg || busy) return;
    const next = [...msgs, { role: "user", text: msg }];
    setMsgs(next); setText(""); setErr(""); setBusy(true);
    try {
      const res = await fetch("/api/coach/chat", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next, context }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Coach couldn't reply");
      const done = [...next, { role: "coach", text: json.reply }];
      setMsgs(done); keep(done);
    } catch (e) { setErr(e.message); keep(next); } finally { setBusy(false); }
  }

  function clear() { setMsgs([]); keep([]); setErr(""); }

  return (
    <div className="cchat">
      <style>{CSS}</style>
      <div className="row between">
        <div className="small" style={{ fontWeight: 800 }}>💬 Talk to your coach</div>
        {msgs.length > 0 && <button type="button" className="btn secondary sm" onClick={clear}>New chat</button>}
      </div>
      <p className="muted small" style={{ margin: "4px 0 8px" }}>Tell it what happened — skipped a day, ate out, feeling low on energy — and get a plan for what to do next.</p>

      {msgs.length === 0 && (
        <div className="cc-sugg">
          {SUGGESTIONS.map((s) => <button key={s} type="button" onClick={() => send(s)} disabled={busy}>{s}</button>)}
        </div>
      )}

      {msgs.length > 0 && (
        <div className="cc-log">
          {msgs.map((m, i) => (
            <div key={i} className={"cc-msg " + (m.role === "user" ? "me" : "ai")}>{m.text}</div>
          ))}
          {busy && <div className="cc-msg ai typing"><span /><span /><span /></div>}
          <div ref={endRef} />
        </div>
      )}

      {err && <p className="error" style={{ margin: "6px 0" }}>{err}</p>}
      <form className="cc-input" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={1000}
          placeholder="e.g. I missed leg day because of work…" aria-label="Message to your coach" />
        <button className="btn sm" disabled={busy || !text.trim()} aria-label="Send">Send</button>
      </form>
      <p className="muted small" style={{ margin: "6px 0 0" }}>General guidance, not medical advice. Chats stay on this device.</p>
    </div>
  );
}

const CSS = `
.cchat { margin-top: 16px; padding: 14px; border-radius: 14px; background: rgba(7,8,12,.45); border: 1px solid rgba(255,255,255,.08); }
.cc-sugg { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.cc-sugg button { padding: 7px 11px; border-radius: 99px; border: 1px solid rgba(139,92,246,.4); background: rgba(139,92,246,.1);
  color: var(--text); font: inherit; font-size: .8rem; cursor: pointer; text-align: left; }
.cc-sugg button:hover { border-color: var(--accent); }
.cc-log { display: flex; flex-direction: column; gap: 8px; max-height: 320px; overflow-y: auto; padding: 4px 2px 8px; }
.cc-msg { max-width: 86%; padding: 9px 12px; border-radius: 14px; font-size: .88rem; line-height: 1.45; white-space: pre-wrap;
  animation: rise .3s var(--ease) both; }
.cc-msg.me { align-self: flex-end; background: var(--accent); color: #07080c; border-bottom-right-radius: 4px; font-weight: 600; }
.cc-msg.ai { align-self: flex-start; background: rgba(139,92,246,.16); border: 1px solid rgba(139,92,246,.3); border-bottom-left-radius: 4px; }
.cc-msg.typing { display: flex; gap: 4px; padding: 12px 14px; }
.cc-msg.typing span { width: 7px; height: 7px; border-radius: 50%; background: var(--muted); animation: ccDot 1s infinite ease-in-out; }
.cc-msg.typing span:nth-child(2) { animation-delay: .15s; } .cc-msg.typing span:nth-child(3) { animation-delay: .3s; }
@keyframes ccDot { 50% { transform: translateY(-4px); opacity: .4; } }
.cc-input { display: flex; gap: 8px; margin-top: 6px; }
.cc-input input { flex: 1; min-width: 0; }
`;
