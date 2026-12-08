"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

// "Tell the AI" box at the end of a workout: "I also cycled 30 mins" → added to the workout.
const EXAMPLES = ["I also cycled 30 mins", "Did 3 sets of 15 crunches", "Ran 2 km on the treadmill in 15 min", "10 min skipping to warm up"];
const MET = { cardio: 7, bodyweight: 5, strength: 5 };
const str = (v) => (v == null ? "" : String(v));

export default function WorkoutAI({ exercises, weight, entries, userId, onAdd, onNewExercise }) {
  const [text, setText] = useState("");
  const [log, setLog] = useState([]); // [{you, reply, items, added}]
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function ask(t) {
    const message = (t ?? text).trim();
    if (!message || busy) return;
    setBusy(true); setErr("");
    try {
      const current = entries.map((e) => ({ name: e.exercise.name, sets: e.sets.length }));
      const res = await fetch("/api/workout/ai", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, weight, current, exercises: exercises.map((x) => x.name) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "AI couldn't answer");
      setLog((l) => [...l, { you: message, reply: json.reply, items: json.items || [], added: false }]);
      setText("");
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  }

  // Add the AI's items to the workout (creating any exercise that isn't in your library yet)
  async function add(idx) {
    const turn = log[idx];
    setBusy(true); setErr("");
    try {
      const list = [];
      for (const it of turn.items) {
        let ex = exercises.find((x) => x.name.toLowerCase() === (it.match || it.name).toLowerCase());
        if (!ex) {
          const { data, error } = await createClient().from("exercises")
            .insert({ name: it.name, muscle_group: it.muscle_group, category: it.category, equipment: "", met: MET[it.category], user_id: userId })
            .select().single();
          if (error) throw error;
          ex = data; onNewExercise(data);
        }
        list.push({
          exercise: ex, last: null, best: null,
          sets: it.sets.map((s) => ({ reps: str(s.reps), weight_kg: str(s.weight_kg), minutes: str(s.minutes), distance_km: str(s.distance_km) })),
        });
      }
      onAdd(list);
      setLog((l) => l.map((x, i) => (i === idx ? { ...x, added: true } : x)));
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  }

  const describe = (it) => it.sets.map((s) =>
    it.category === "cardio" ? [s.minutes && `${s.minutes} min`, s.distance_km && `${s.distance_km} km`].filter(Boolean).join(" · ")
      : `${s.reps ?? "?"}${s.weight_kg ? ` × ${s.weight_kg} kg` : " reps"}`).join(", ");

  return (
    <div className="card wai">
      <style>{CSS}</style>
      <h2 style={{ margin: 0 }}>🤖 Tell the AI what else you did</h2>
      <p className="muted small" style={{ margin: "4px 0 10px" }}>Cycling, running, abs, stretching… just type it and the AI adds it to this workout.</p>

      {log.map((t, i) => (
        <div key={i} className="wai-turn">
          <div className="wai-me">{t.you}</div>
          <div className="wai-ai">
            {t.reply}
            {t.items.length > 0 && (
              <div className="wai-items">
                {t.items.map((it, k) => (
                  <div key={k} className="wai-item"><b>{it.match || it.name}</b>{!it.match && <span className="pill">new</span>}<span className="muted small">{describe(it)}</span></div>
                ))}
                {t.added
                  ? <p className="small" style={{ margin: "6px 0 0", color: "var(--accent)" }}>✓ Added to your workout</p>
                  : <button type="button" className="btn sm" style={{ marginTop: 8 }} disabled={busy} onClick={() => add(i)}>+ Add to workout</button>}
              </div>
            )}
          </div>
        </div>
      ))}

      {log.length === 0 && (
        <div className="wai-ex">{EXAMPLES.map((x) => <button key={x} type="button" disabled={busy} onClick={() => ask(x)}>{x}</button>)}</div>
      )}
      {busy && <p className="muted small">Thinking…</p>}
      {err && <p className="error">{err}</p>}
      <form className="wai-input" onSubmit={(e) => { e.preventDefault(); ask(); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} placeholder="e.g. I also cycled 30 mins at the end" aria-label="Tell the AI what you did" />
        <button className="btn sm" disabled={busy || !text.trim()}>Send</button>
      </form>
    </div>
  );
}

const CSS = `
.wai { border-color: rgba(139,92,246,.35); background: linear-gradient(160deg, rgba(139,92,246,.10), rgba(20,23,31,.72)); }
.wai-ex { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.wai-ex button { padding: 7px 11px; border-radius: 99px; border: 1px solid rgba(139,92,246,.4); background: rgba(139,92,246,.1);
  color: var(--text); font: inherit; font-size: .8rem; cursor: pointer; }
.wai-turn { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; }
.wai-me { align-self: flex-end; max-width: 86%; padding: 8px 12px; border-radius: 14px 14px 4px 14px; background: var(--accent); color: #07080c; font-weight: 600; font-size: .88rem; }
.wai-ai { align-self: flex-start; max-width: 92%; padding: 9px 12px; border-radius: 14px 14px 14px 4px; font-size: .88rem;
  background: rgba(139,92,246,.16); border: 1px solid rgba(139,92,246,.3); white-space: pre-wrap; }
.wai-items { margin-top: 8px; white-space: normal; }
.wai-item { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 6px 0; border-top: 1px solid var(--line); }
.wai-input { display: flex; gap: 8px; }
.wai-input input { flex: 1; min-width: 0; }
`;
