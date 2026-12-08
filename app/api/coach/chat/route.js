import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 60;
const MODELS = ["gemini-3.6-flash", "gemini-3.8-flash", "gemini-flash-latest", "gemini-3.5-flash-lite", "gemini-3-flash-preview"];

const RULES = `You are "Coach", a friendly, honest fitness and nutrition coach inside the "Smash" app, chatting with the user.
The user tells you what happened (e.g. skipped the gym, ate out, feeling tired, sore, busy week) and you reply with a short, practical message.
How to reply:
- Simple, warm English. No guilt-tripping, no lectures. Be encouraging but honest.
- Keep it short: 2–5 sentences, or a few short "• " bullet lines. Max ~120 words.
- Give a concrete plan: what to do today/tomorrow and how to adjust the rest of the week (e.g. move the missed session, shorter workout, extra steps, protein focus, water).
- Use the USER DATA (goal, targets, this week's numbers) when it helps. Don't invent numbers you don't have.
- Ask at most one short question back, only if you really need it.
Safety rules (always):
- No crash diets, no skipping meals to "make up" for food, never below 1200 kcal/day for women or 1500 for men, no supplements or drugs.
- Pain, injury, dizziness, chest pain or illness: advise rest and seeing a doctor; don't push training.
- If the user sounds very low, hopeless, or mentions harming themselves or disordered eating, respond with care, don't give diet/exercise advice, and gently encourage talking to someone they trust or a professional.
- This is general guidance, not medical advice.
Reply with plain text only (no markdown headings, no JSON).`;

export async function POST(request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "AI coach isn't set up (GEMINI_API_KEY missing)." }, { status: 500 });

  const body = await request.json().catch(() => null);
  const msgs = Array.isArray(body?.messages) ? body.messages.slice(-16) : [];
  if (!msgs.length || msgs[msgs.length - 1].role !== "user") return NextResponse.json({ error: "Type a message first." }, { status: 400 });

  const today = new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata" });
  const system = `${RULES}\n\nToday is ${today}.\nUSER DATA (JSON):\n${JSON.stringify(body.context || {}).slice(0, 8000)}`;
  // Gemini wants turns to alternate (user, model, user…) and start with the user, so join any repeats
  const contents = [];
  for (const m of msgs) {
    const role = m.role === "user" ? "user" : "model";
    const t = String(m.text || "").slice(0, 2000);
    if (!t) continue;
    const prev = contents[contents.length - 1];
    if (prev && prev.role === role) prev.parts[0].text += "\n" + t;
    else if (contents.length || role === "user") contents.push({ role, parts: [{ text: t }] });
  }

  const models = [process.env.GEMINI_MODEL, ...MODELS].filter((m, i, a) => m && a.indexOf(m) === i);
  let res, lastStatus = 0;
  outer: for (let round = 0; round < 2; round++) {
    if (round === 1) await new Promise((r) => setTimeout(r, 1500));
    for (const model of models) {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents,
          generationConfig: round === 0 ? { thinkingConfig: { thinkingLevel: "low" } } : {},
        }),
      });
      if (res.ok) break outer;
      lastStatus = res.status;
      console.error("Coach chat Gemini error", model, res.status, (await res.text()).slice(0, 300));
      if (res.status === 401 || res.status === 403) break outer;
    }
  }
  if (!res.ok) {
    const msg = lastStatus === 429 ? "AI daily free limit reached — try again tomorrow." :
      lastStatus >= 500 ? "Google's AI is busy right now — try again in a minute." : `AI coach error (${lastStatus}).`;
    return NextResponse.json({ error: msg }, { status: 502 });
  }
  const json = await res.json();
  const reply = json?.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text || "").join("").trim();
  if (!reply) return NextResponse.json({ error: "The coach didn't answer — try again." }, { status: 502 });
  return NextResponse.json({ reply });
}
