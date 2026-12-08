import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 60;
const MODELS = ["gemini-3.6-flash", "gemini-3.8-flash", "gemini-flash-latest", "gemini-3.5-flash-lite", "gemini-3-flash-preview"];
const GROUPS = ["Chest","Back","Shoulders","Biceps","Triceps","Forearms","Legs","Quads","Hamstrings","Glutes","Calves","Core","Full body","Cardio","Flexibility"];

const RULES = `You are the workout assistant in the "Smash" gym app. The user is logging today's workout and tells you
extra things they did (e.g. "I also cycled 30 mins", "did 3 sets of 15 crunches", "ran 2 km in 15 minutes").
Turn what they say into exercises to add to the workout, and reply briefly.
Rules:
- Only include activities the user says they actually did. Never invent numbers; leave a value null if they didn't say it.
- Prefer an exercise from EXERCISE LIST: put its exact name in "match". If nothing fits, set "match" to null and give a clear "name".
- category: "cardio" (cycling, running, treadmill, walking, rowing, swimming, skipping, cross trainer, sports…), "bodyweight" (no added weight: push-ups, crunches, plank, pull-ups…), or "strength" (with weights).
- Cardio: usually ONE set with minutes and/or distance_km. Strength/bodyweight: one entry per set with reps (and weight_kg for strength). "3 sets of 15" = three sets of 15 reps. Plank time → minutes.
- muscle_group must be one of: ${GROUPS.join(", ")}.
- reply: 1–3 short, friendly sentences confirming what you'll add, with a rough calorie estimate if you can (use the body weight given). If the message is only a question, answer it briefly and return no items.
- If they mention pain or injury, tell them to rest and get it checked; don't encourage training through pain.
Reply with JSON only, exactly this shape:
{"reply":string,"items":[{"match":string|null,"name":string,"category":"cardio"|"bodyweight"|"strength","muscle_group":string,
"sets":[{"reps":number|null,"weight_kg":number|null,"minutes":number|null,"distance_km":number|null}]}]}`;

const num = (v, max) => { const n = Number(v); return Number.isFinite(n) && n > 0 && n <= max ? Math.round(n * 100) / 100 : null; };

export async function POST(request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "AI isn't set up (GEMINI_API_KEY missing)." }, { status: 500 });

  const body = await request.json().catch(() => null);
  const message = String(body?.message || "").trim().slice(0, 1000);
  if (!message) return NextResponse.json({ error: "Type what you did first." }, { status: 400 });
  const names = (Array.isArray(body?.exercises) ? body.exercises : []).slice(0, 400).map(String);
  const text = `${RULES}\n\nBODY WEIGHT: ${Number(body?.weight) || "unknown"} kg\nALREADY IN TODAY'S WORKOUT: ${JSON.stringify(body?.current || []).slice(0, 2000)}\nEXERCISE LIST: ${names.join(" | ").slice(0, 9000)}\n\nUSER SAYS: ${message}`;

  const models = [process.env.GEMINI_MODEL, ...MODELS].filter((m, i, a) => m && a.indexOf(m) === i);
  let res, lastStatus = 0;
  outer: for (let round = 0; round < 2; round++) {
    if (round === 1) await new Promise((r) => setTimeout(r, 1500));
    for (const model of models) {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          contents: [{ parts: [{ text }] }],
          generationConfig: { responseMimeType: "application/json", ...(round === 0 ? { thinkingConfig: { thinkingLevel: "low" } } : {}) },
        }),
      });
      if (res.ok) break outer;
      lastStatus = res.status;
      console.error("Workout AI Gemini error", model, res.status, (await res.text()).slice(0, 300));
      if (res.status === 401 || res.status === 403) break outer;
    }
  }
  if (!res.ok) {
    const msg = lastStatus === 429 ? "AI daily free limit reached — try again tomorrow." :
      lastStatus >= 500 ? "Google's AI is busy right now — try again in a minute." : `AI error (${lastStatus}).`;
    return NextResponse.json({ error: msg }, { status: 502 });
  }
  const json = await res.json();
  const out = json?.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text || "").join("") || "";
  let c;
  try { c = JSON.parse(out.replace(/^```(json)?|```$/g, "").trim()); }
  catch { return NextResponse.json({ error: "Couldn't read the AI's answer. Try again." }, { status: 502 }); }

  // Clean up and sanity-check everything before it reaches the app
  const lower = new Map(names.map((n) => [n.toLowerCase(), n]));
  const items = (Array.isArray(c.items) ? c.items : []).slice(0, 8).map((it) => {
    const category = ["cardio", "bodyweight", "strength"].includes(it?.category) ? it.category : "strength";
    const match = it?.match ? lower.get(String(it.match).toLowerCase()) || null : null;
    const sets = (Array.isArray(it?.sets) ? it.sets : []).slice(0, 12).map((s) => ({
      reps: num(s?.reps, 1000), weight_kg: num(s?.weight_kg, 500), minutes: num(s?.minutes, 600), distance_km: num(s?.distance_km, 200),
    })).filter((s) => s.reps || s.weight_kg || s.minutes || s.distance_km);
    return {
      match, name: String(match || it?.name || "Activity").slice(0, 60), category,
      muscle_group: GROUPS.includes(it?.muscle_group) ? it.muscle_group : category === "cardio" ? "Cardio" : "Full body",
      sets,
    };
  }).filter((it) => it.sets.length);
  return NextResponse.json({ reply: String(c.reply || "").slice(0, 800), items });
}
