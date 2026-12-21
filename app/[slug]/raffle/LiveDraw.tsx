"use client";

import { useEffect, useRef, useState } from "react";
import { nextPhase, phaseOrder, DrawTier } from "@/lib/raffleDraw";

export type PhaseResult = { tierIndex: number; label: string; prize: string; last: boolean; winners: { number: number; name: string }[] };
type Space = { number: number; name: string; held?: boolean; winnerTier: number | null };

const ROLL_SECONDS = 20;
const pub = (n: string) => {
  const p = n.trim().split(/\s+/).filter(Boolean);
  return p.length <= 1 ? p[0] || "" : `${p[0]} ${p[p.length - 1][0].toUpperCase()}.`;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---- Sounds (made in the browser, no files). Must start from a tap. ----
function noiseBuffer(ctx: AudioContext, secs = 2) {
  const len = Math.floor(ctx.sampleRate * secs);
  const b = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return b;
}
function hit(ctx: AudioContext, buf: AudioBuffer, when: number, vol: number) {
  const s = ctx.createBufferSource();
  s.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = "bandpass"; f.frequency.value = 1800; f.Q.value = 0.7;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, when);
  g.gain.exponentialRampToValueAtTime(0.001, when + 0.06);
  s.connect(f); f.connect(g); g.connect(ctx.destination);
  s.start(when, Math.random()); s.stop(when + 0.08);
}
// A snare roll that speeds up and gets louder for `secs`, with a low rumble underneath.
function drumRoll(ctx: AudioContext, secs: number) {
  const buf = noiseBuffer(ctx);
  const t0 = ctx.currentTime + 0.05;
  let t = 0;
  while (t < secs - 0.05) {
    const p = t / secs;
    hit(ctx, buf, t0 + t, 0.2 + 0.7 * p);
    t += 0.14 - 0.095 * p;
  }
  const o = ctx.createOscillator();
  o.type = "sine"; o.frequency.value = 55;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(0.45, t0 + secs);
  g.gain.linearRampToValueAtTime(0.0001, t0 + secs + 0.4);
  o.connect(g); g.connect(ctx.destination);
  o.start(t0); o.stop(t0 + secs + 0.5);
}
function crash(ctx: AudioContext) {
  const s = ctx.createBufferSource();
  s.buffer = noiseBuffer(ctx, 2.5);
  const f = ctx.createBiquadFilter();
  f.type = "highpass"; f.frequency.value = 4500;
  const g = ctx.createGain();
  const t = ctx.currentTime;
  g.gain.setValueAtTime(0.7, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 2.2);
  s.connect(f); f.connect(g); g.connect(ctx.destination);
  s.start(t);
}
function notes(ctx: AudioContext, freqs: number[], step: number, len: number, vol = 0.18) {
  const t0 = ctx.currentTime;
  freqs.forEach((fr, i) => {
    const o = ctx.createOscillator();
    o.type = "triangle"; o.frequency.value = fr;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t0 + i * step);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + i * step + len);
    o.connect(g); g.connect(ctx.destination);
    o.start(t0 + i * step); o.stop(t0 + i * step + len + 0.05);
  });
}
const ding = (ctx: AudioContext) => notes(ctx, [988, 1319], 0.09, 0.35, 0.16);
const fanfare = (ctx: AudioContext) => { crash(ctx); notes(ctx, [523, 659, 784, 1047, 1047], 0.16, 0.9, 0.2); };

// ---- Confetti ----
function Confetti() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const x = c.getContext("2d")!;
    c.width = window.innerWidth; c.height = window.innerHeight;
    const colors = ["#B8862B", "#F5E7C2", "#BFE3CC", "#FFFFFF", "#E8D49A"];
    const bits = Array.from({ length: 160 }, () => ({
      x: Math.random() * c.width, y: -Math.random() * c.height * 0.6, w: 6 + Math.random() * 8, h: 10 + Math.random() * 10,
      vy: 2 + Math.random() * 4, vx: -1.5 + Math.random() * 3, r: Math.random() * 6, vr: -0.2 + Math.random() * 0.4, col: colors[Math.floor(Math.random() * colors.length)],
    }));
    let raf = 0;
    const start = performance.now();
    const tick = () => {
      x.clearRect(0, 0, c.width, c.height);
      for (const b of bits) {
        b.x += b.vx; b.y += b.vy; b.r += b.vr;
        x.save(); x.translate(b.x, b.y); x.rotate(b.r); x.fillStyle = b.col; x.fillRect(-b.w / 2, -b.h / 2, b.w, b.h); x.restore();
      }
      if (performance.now() - start < 7000) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} style={{ position: "fixed", inset: 0, pointerEvents: "none", zIndex: 20010 }} />;
}

type Stage = "ready" | "busy" | "roll" | "reveal";

export default function LiveDraw({ title, tiers, spaces, drawPhase, onClose }: {
  title: string;
  tiers: DrawTier[];
  spaces: Space[];
  drawPhase: () => Promise<{ ok: boolean; error?: string; result?: PhaseResult }>;
  onClose: () => void;
}) {
  const [stage, setStage] = useState<Stage>("ready");
  const [result, setResult] = useState<PhaseResult | null>(null);
  const [shown, setShown] = useState(0);
  const [secs, setSecs] = useState(ROLL_SECONDS);
  const [flash, setFlash] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [sound, setSound] = useState(true);
  const [confetti, setConfetti] = useState(false);
  const ctxRef = useRef<AudioContext | null>(null);
  const alive = useRef(true);
  const rollDone = useRef(false);
  useEffect(() => () => { alive.current = false; try { ctxRef.current?.close(); } catch {} }, []);

  const order = phaseOrder(tiers);
  const next = nextPhase(tiers, spaces.map((s) => s.winnerTier));
  const finished = !next && stage === "ready";
  const nextTier = next ? tiers[next.tierIndex] : null;

  async function go() {
    if (!next || !nextTier) return;
    setErr(null);
    let ctx = ctxRef.current;
    if (sound) {
      if (!ctx) {
        const AC = window.AudioContext || (window as any).webkitAudioContext;
        ctx = new AC();
        ctxRef.current = ctx;
      }
      try { await ctx.resume(); } catch {}
    }
    if (next.last && !rollDone.current) {
      // The drum roll. The winner is only drawn when it ends, so nobody can see it early.
      setStage("roll");
      const pool = spaces.filter((s) => s.winnerTier == null && !s.held).map((s) => `#${s.number}  ${pub(s.name)}`);
      if (sound && ctx) drumRoll(ctx, ROLL_SECONDS);
      const t0 = performance.now();
      while (alive.current) {
        const left = ROLL_SECONDS - (performance.now() - t0) / 1000;
        if (left <= 0) break;
        setSecs(Math.ceil(left));
        if (pool.length) setFlash(pool[Math.floor(Math.random() * pool.length)]);
        await sleep(70);
      }
      if (!alive.current) return;
      setSecs(0);
      rollDone.current = true;
    } else {
      setStage("busy");
    }
    const r = await drawPhase();
    if (!alive.current) return;
    if (!r.ok || !r.result) {
      setErr(r.error || "Something went wrong. Tap to try again.");
      setStage("ready");
      return;
    }
    rollDone.current = false;
    const res = r.result;
    setResult(res);
    setShown(0);
    setStage("reveal");
    if (res.last) {
      setShown(res.winners.length);
      setConfetti(true);
      if (sound && ctx) fanfare(ctx);
      return;
    }
    // Several winners: show them one at a time.
    for (let k = 1; k <= res.winners.length; k++) {
      if (!alive.current) return;
      setShown(k);
      if (sound && ctx) ding(ctx);
      if (k < res.winners.length) await sleep(1700);
    }
  }

  const revealing = stage === "reveal" && result;
  const revealDone = revealing && shown >= result!.winners.length;
  const grandReveal = !!(revealing && result!.last);
  function continueAfterReveal() { setResult(null); setConfetti(false); setStage("ready"); }

  const gold = "#B8862B";
  const big = { fontFamily: "inherit", fontWeight: 800 } as const;
  const btn = { background: gold, color: "#2A2107", border: "none", borderRadius: 14, padding: "18px 34px", fontSize: 20, fontWeight: 800, cursor: "pointer", fontFamily: "inherit" } as const;

  // Winners so far, lowest prize first.
  // (The tier being revealed right now stays hidden here until all its winners are on screen.)
  const doneTiers = order.filter((o) => spaces.some((s) => s.winnerTier === o.i) && !(revealing && !revealDone && o.i === result!.tierIndex));

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 20000, background: "radial-gradient(circle at 50% 30%, #2A5445 0%, #10261E 70%)", color: "#F4F1EA", overflowY: "auto", WebkitOverflowScrolling: "touch" }}>
      <style>{`
        @keyframes ldPop{0%{transform:scale(.4);opacity:0}70%{transform:scale(1.08);opacity:1}100%{transform:scale(1)}}
        @keyframes ldPulse{0%,100%{transform:scale(1)}50%{transform:scale(1.07)}}
        @keyframes ldGlow{0%,100%{text-shadow:0 0 18px rgba(184,134,43,.4)}50%{text-shadow:0 0 44px rgba(245,231,194,.95)}}
        @media (prefers-reduced-motion:reduce){*{animation:none!important}}
      `}</style>
      {confetti && <Confetti />}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "16px 20px", gap: 10 }}>
        <div style={{ fontSize: 13, letterSpacing: "0.12em", textTransform: "uppercase", color: "#BFE3CC" }}>{title} · Live draw</div>
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={() => setSound((v) => !v)} style={{ background: "rgba(255,255,255,0.12)", color: "#F4F1EA", border: "none", borderRadius: 10, padding: "8px 12px", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>{sound ? "Sound on" : "Sound off"}</button>
          <button onClick={onClose} disabled={stage === "roll" || stage === "busy"} style={{ background: "rgba(255,255,255,0.12)", color: "#F4F1EA", border: "none", borderRadius: 10, padding: "8px 14px", fontSize: 13, fontWeight: 700, cursor: "pointer", opacity: stage === "roll" || stage === "busy" ? 0.4 : 1 }}>Close</button>
        </div>
      </div>

      <div style={{ maxWidth: 900, margin: "0 auto", padding: "10px 20px 60px", textAlign: "center", minHeight: "62vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
        {stage === "ready" && nextTier && next && (
          <>
            <div style={{ fontSize: 14, letterSpacing: "0.14em", textTransform: "uppercase", color: "#BFE3CC" }}>Up next</div>
            <div style={{ ...big, fontSize: "clamp(44px, 11vw, 96px)", lineHeight: 1.05, margin: "10px 0 6px" }}>{nextTier.label}</div>
            <div style={{ fontSize: "clamp(18px, 4vw, 28px)", color: "#F5E7C2", marginBottom: 6 }}>{nextTier.prize}</div>
            <div style={{ fontSize: 18, color: "#BFE3CC", marginBottom: 28 }}>
              {next.last ? "One winner · 20-second drum roll" : `${next.need} winner${next.need === 1 ? "" : "s"}`}
            </div>
            <button onClick={go} style={btn}>{next.last ? "Start the drum roll" : `Draw ${nextTier.label} winner${next.need === 1 ? "" : "s"}`}</button>
            {err && <p style={{ color: "#FFB4B4", fontSize: 15, marginTop: 16 }}>{err}</p>}
          </>
        )}

        {finished && (
          <>
            <div style={{ fontSize: 56 }}>🏆</div>
            <div style={{ ...big, fontSize: "clamp(34px, 8vw, 64px)", margin: "10px 0" }}>The draw is complete</div>
            <p style={{ color: "#BFE3CC", fontSize: 17, maxWidth: 520 }}>Close this screen to see the final board. Gift cards for everyone else are created from the Owner controls.</p>
            <button onClick={onClose} style={{ ...btn, marginTop: 14 }}>Close</button>
          </>
        )}

        {stage === "busy" && <div style={{ ...big, fontSize: 32, animation: "ldPulse 1s infinite" }}>Drawing…</div>}

        {stage === "roll" && (
          <>
            <div style={{ fontSize: 16, letterSpacing: "0.18em", textTransform: "uppercase", color: "#F5E7C2", animation: "ldPulse 0.6s infinite" }}>Drum roll</div>
            <div style={{ ...big, fontSize: "clamp(110px, 34vw, 260px)", lineHeight: 1, color: gold, animation: "ldGlow 1s infinite" }}>{secs}</div>
            <div style={{ ...big, fontSize: "clamp(22px, 6vw, 44px)", minHeight: 56, color: "#F4F1EA", opacity: 0.85 }}>{flash}</div>
            <div style={{ fontSize: 15, color: "#BFE3CC", marginTop: 8 }}>{tiers[order[order.length - 1].i].label} · {tiers[order[order.length - 1].i].prize}</div>
            {err && <p style={{ color: "#FFB4B4" }}>{err}</p>}
          </>
        )}

        {revealing && !grandReveal && (
          <>
            <div style={{ ...big, fontSize: "clamp(30px, 8vw, 60px)", marginBottom: 4 }}>{result!.label}</div>
            <div style={{ fontSize: 20, color: "#F5E7C2", marginBottom: 22 }}>{result!.prize}</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 14, justifyContent: "center", width: "100%" }}>
              {result!.winners.slice(0, shown).map((w) => (
                <div key={w.number} style={{ animation: "ldPop .5s ease-out", background: "rgba(255,255,255,0.1)", border: `2px solid ${gold}`, borderRadius: 16, padding: "16px 22px", minWidth: 190 }}>
                  <div style={{ ...big, fontSize: 30, color: gold }}>#{w.number}</div>
                  <div style={{ ...big, fontSize: 26 }}>{w.name}</div>
                </div>
              ))}
            </div>
            {revealDone && (
              <button onClick={continueAfterReveal} style={{ ...btn, marginTop: 34 }}>Continue</button>
            )}
          </>
        )}

        {grandReveal && (
          <>
            <div style={{ fontSize: 64 }}>🏆</div>
            <div style={{ fontSize: 16, letterSpacing: "0.2em", textTransform: "uppercase", color: "#F5E7C2" }}>{result!.label} winner</div>
            <div style={{ ...big, fontSize: "clamp(54px, 15vw, 140px)", lineHeight: 1.05, margin: "10px 0", animation: "ldPop .7s ease-out, ldGlow 2s 0.7s infinite" }}>{result!.winners[0].name}</div>
            <div style={{ ...big, fontSize: "clamp(26px, 6vw, 48px)", color: gold }}>Space #{result!.winners[0].number}</div>
            <div style={{ fontSize: 22, color: "#F5E7C2", marginTop: 14 }}>{result!.prize}</div>
            <button onClick={continueAfterReveal} style={{ ...btn, marginTop: 34 }}>Continue</button>
          </>
        )}
      </div>

      {doneTiers.length > 0 && (
        <div style={{ maxWidth: 900, margin: "0 auto", padding: "0 20px 40px" }}>
          <div style={{ fontSize: 13, letterSpacing: "0.12em", textTransform: "uppercase", color: "#BFE3CC", marginBottom: 8 }}>Winners so far</div>
          {doneTiers.map((o) => (
            <div key={o.i} style={{ display: "flex", gap: 12, padding: "8px 0", borderTop: "1px solid rgba(255,255,255,0.14)", fontSize: 15 }}>
              <div style={{ width: 110, flexShrink: 0, fontWeight: 800, color: "#F5E7C2" }}>{o.t.label}</div>
              <div style={{ flex: 1, textAlign: "left" }}>
                {spaces.filter((s) => s.winnerTier === o.i).sort((a, b) => a.number - b.number).map((s) => `#${s.number} ${pub(s.name)}`).join("  ·  ")}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
