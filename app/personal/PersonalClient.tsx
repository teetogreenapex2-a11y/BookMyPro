"use client";

import { downloadVideo } from "@/lib/downloadVideo";
import ZoomFrame from "@/app/components/ZoomFrame";
import VideoCompare from "@/app/components/VideoCompare";
import { useEffect, useRef, useState } from "react";
import { signOut } from "next-auth/react";
import { choosePayMethod, showVenmoInstructions } from "@/lib/payChoiceClient";
import { Capacitor } from "@capacitor/core";
import { upload } from "@vercel/blob/client";
import { analyzeSwingTempo } from "@/lib/swingTempo";

const CLUBS = ["Driver", "3 Wood", "5 Wood", "Hybrid", "3 Iron", "4 Iron", "5 Iron", "6 Iron", "7 Iron", "8 Iron", "9 Iron", "Pitching Wedge", "Gap Wedge", "Sand Wedge", "Lob Wedge", "Putter"];
const TARGET_TEMPO = 3.0;

type KeyFrames = { address: number; top: number; impact: number; finish: number };
type Vid = { id: string; videoUrl: string; title: string | null; note: string | null; club: string | null; tempoRatio: number | null; backswingMs: number | null; downswingMs: number | null; keyFrames: KeyFrames | null; analyzedAt: string | null; createdAt: string; reviews?: Review[] };
type Review = { id: string; proName: string; businessName: string; status: string; comments: { id: string; timestampSeconds: number; text: string }[] };
type Pro = { slug: string; name: string; city: string | null; state: string | null; distanceMiles: number | null; instructors: { id: string; name: string; specialty: string | null; priceCents: number; covered?: boolean }[] };


const card: React.CSSProperties = { background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, padding: 16, marginBottom: 20 };
const input: React.CSSProperties = { width: "100%", border: "1px solid var(--border)", borderRadius: 8, padding: "8px 10px", fontFamily: "inherit", fontSize: 13, marginBottom: 8 };
const btn: React.CSSProperties = { background: "var(--fairway)", color: "var(--chalk)", border: "none", borderRadius: 8, padding: "10px 18px", fontSize: 13, fontWeight: 700, cursor: "pointer" };
const ghost: React.CSSProperties = { flex: 1, fontSize: 15, fontWeight: 700, color: "var(--fairway)", background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8, padding: "12px 16px", cursor: "pointer" };

export default function PersonalClient() {
  const [videos, setVideos] = useState<Vid[]>([]);
  const [cmp, setCmp] = useState<{ l: string } | null>(null);
  const [status, setStatus] = useState("none");
  const [hasCustomer, setHasCustomer] = useState(false);
  const [comped, setComped] = useState(false);
  const [canUploadSrv, setCanUploadSrv] = useState(false);
  const [trialActive, setTrialActive] = useState(false);
  const [trialEverUsed, setTrialEverUsed] = useState(false);
  const [trialEndsAt, setTrialEndsAt] = useState<string | null>(null);
  const [deleteOn, setDeleteOn] = useState<string | null>(null);
  const [count, setCount] = useState(0);
  const [cap, setCap] = useState(100);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [speed, setSpeed] = useState(1);
  const [busy, setBusy] = useState(false);
  const [isNative, setIsNative] = useState(false);
  const [recording, setRecording] = useState(false);
  const [club, setClub] = useState("");
  const [clubFilter, setClubFilter] = useState("");
  const [analyzing, setAnalyzing] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [analysisErr, setAnalysisErr] = useState<Record<string, string>>({});
  const [sendFor, setSendFor] = useState<string | null>(null);
  const [pros, setPros] = useState<Pro[] | null>(null);
  const [proQuery, setProQuery] = useState("");
  const [proLoading, setProLoading] = useState(false);
  const [sendMsg, setSendMsg] = useState<string | null>(null);
  const videoRefs = useRef<Record<string, HTMLVideoElement | null>>({});

  useEffect(() => { setIsNative(Capacitor.isNativePlatform()); }, []);

  async function load() {
    try {
      const r = await fetch("/api/personal/videos");
      const d = await r.json();
      setVideos(d.videos || []);
      setStatus(d.status || "none");
      setHasCustomer(!!d.hasCustomer);
      setComped(!!d.comped);
      setCanUploadSrv(!!d.canUpload);
      setTrialActive(!!d.trialActive);
      setTrialEverUsed(!!d.trialEverUsed);
      setTrialEndsAt(d.trialEndsAt || null);
      setDeleteOn(d.deleteOn || null);
      setCount(d.count || 0);
      setCap(d.cap || 100);
      return (d.videos || []).length as number;
    } catch { return 0; } finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  // Analyze a video automatically the first time it's opened.
  useEffect(() => {
    const v = videos.find((x) => x.id === openId);
    if (v && !v.analyzedAt && !analysisErr[v.id] && !analyzing) runAnalysis(v);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId, videos.length]);

  const canUpload = canUploadSrv;
  const daysLeft = trialEndsAt ? Math.max(1, Math.ceil((new Date(trialEndsAt).getTime() - Date.now()) / 86400000)) : 0;

  async function go(path: string) {
    setBusy(true); setError(null);
    try {
      const r = await fetch(path, { method: "POST" });
      const d = await r.json();
      if (d.url) window.location.href = d.url;
      else setError(d.error || "Something went wrong.");
    } catch { setError("Something went wrong."); }
    setBusy(false);
  }

  async function startTrial() {
    setBusy(true); setError(null);
    try {
      const r = await fetch("/api/personal/trial", { method: "POST" });
      const d = await r.json();
      if (r.ok) await load(); else setError(d.error || "Something went wrong.");
    } catch { setError("Something went wrong."); }
    setBusy(false);
  }

  async function recordVideo() {
    setError(null); setRecording(true);
    try {
      const { Camera } = await import("@capacitor/camera");
      const result = await Camera.recordVideo({ saveToGallery: true });
      const res = await fetch(result.webPath!);
      const blob = await res.blob();
      setFile(new File([blob], `swing-${Date.now()}.mp4`, { type: blob.type || "video/mp4" }));
    } catch (e) { console.error(e); } finally { setRecording(false); }
  }

  async function submit() {
    if (!file) { setError("Choose a video to upload."); return; }
    setUploading(true); setError(null);
    try {
      await upload(file.name, file, {
        access: "public",
        handleUploadUrl: "/api/personal/videos/upload-token",
        clientPayload: JSON.stringify({ title: title.trim() || undefined, note: note.trim() || undefined, club: club || undefined }),
      });
      setTitle(""); setNote(""); setFile(null); setClub("");
      // The DB row is created by a background callback - retry a few times.
      for (let i = 0; i < 5; i++) {
        const n = await load();
        if (n > videos.length) break;
        await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
      }
    } catch (err: any) {
      setError(err?.message || "Something went wrong uploading that.");
    } finally { setUploading(false); }
  }

  async function setVideoClub(id: string, value: string) {
    setVideos((cur) => cur.map((v) => (v.id === id ? { ...v, club: value || null } : v)));
    await fetch(`/api/personal/videos/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ club: value }) });
  }

  // Runs the swing analysis the first time a video is opened.
  async function runAnalysis(v: Vid) {
    if (analyzing) return;
    setAnalyzing(v.id); setProgress(0);
    setAnalysisErr((e) => { const n = { ...e }; delete n[v.id]; return n; });
    const out = await analyzeSwingTempo(v.videoUrl, setProgress);
    if (out.ok) {
      await fetch(`/api/personal/videos/${v.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ analysis: out.result }) });
      await load();
    } else {
      setAnalysisErr((e) => ({ ...e, [v.id]: (out as { ok: false; error: string }).error }));
    }
    setAnalyzing(null);
  }

  function jumpTo(id: string, t: number) {
    const el = videoRefs.current[id];
    if (!el) return;
    el.pause();
    el.currentTime = t;
  }

  async function findPros(params: string) {
    setProLoading(true); setSendMsg(null);
    try {
      const r = await fetch(`/api/personal/pros?${params}`);
      const d = await r.json();
      setPros(Array.isArray(d) ? d : []);
    } catch { setPros([]); }
    setProLoading(false);
  }
  function useMyLocation() {
    if (!navigator.geolocation) { setSendMsg("Location isn't available - type a city instead."); return; }
    setProLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => findPros(`lat=${pos.coords.latitude}&lng=${pos.coords.longitude}&radius=100`),
      () => { setProLoading(false); setSendMsg("Couldn't get your location - type a city instead."); },
      { timeout: 10000 }
    );
  }
  async function sendTo(videoId: string, instructorMembershipId: string, proSlug?: string, paid?: boolean) {
    setSendMsg(null);
    let payMethod: "card" | "venmo" | null = "card";
    if (paid && proSlug) { payMethod = await choosePayMethod(proSlug, instructorMembershipId); if (!payMethod) return; }
    const r = await fetch("/api/personal/send", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ videoId, instructorMembershipId, paymentMethod: payMethod }),
    });
    const d = await r.json();
    if (r.ok && d.venmo) { showVenmoInstructions(d.venmo, () => setSendMsg("Waiting for your pro to confirm your Venmo payment - your video is sent once they do.")); return; }
    if (r.ok && d.url) { window.location.href = d.url; return; }
    if (r.ok) { setSendMsg(`Sent to ${d.businessName}!`); load(); }
    else setSendMsg(d.error || "Couldn't send that.");
  }

  async function remove(id: string) {
    if (!confirm("Delete this video? This can't be undone.")) return;
    await fetch(`/api/personal/videos/${id}`, { method: "DELETE" });
    setOpenId(null);
    load();
  }

  function stepFrame(id: string, dir: 1 | -1) {
    const el = videoRefs.current[id];
    if (!el) return;
    el.pause();
    el.currentTime = Math.max(0, Math.min(el.currentTime + dir / 30, el.duration || el.currentTime + 1));
  }
  function changeSpeed(id: string, s: number) {
    setSpeed(s);
    const el = videoRefs.current[id];
    if (el) el.playbackRate = s;
  }

  return (
    <div style={{ minHeight: "100vh", background: "var(--chalk)" }}>
      <header style={{ background: "var(--fairway)", color: "var(--chalk)", padding: "24px 20px" }}>
        <div style={{ maxWidth: 720, margin: "0 auto" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <span className="display" style={{ fontSize: 18, fontWeight: 700 }}>BookMyPro Personal</span>
            <button onClick={() => signOut({ callbackUrl: "/login" })} style={{ background: "none", border: "none", color: "#D7DED9", fontSize: 13 }}>Sign out</button>
          </div>
          <h1 className="display" style={{ fontSize: 24, margin: 0 }}>Your swing video library</h1>
          <p style={{ fontSize: 13, color: "#D7DED9", margin: "4px 0 0" }}>
            Record, slow down, step frame by frame and zoom in. Private to you.
          </p>
        </div>
      </header>

      <main style={{ maxWidth: 720, margin: "0 auto", padding: "22px 20px 60px" }}>
        {typeof window !== "undefined" && window.location.search.includes("sent=1") && (
          <div style={{ ...card, background: "#E7F0EA", fontSize: 13, fontWeight: 700, color: "#1B3A2F" }}>Payment received. Your video is on its way to the pro.</div>
        )}
        {loading ? (
          <p style={{ fontSize: 13, color: "var(--faint)" }}>Loading...</p>
        ) : (
          <>
            {!canUpload && (
              <div style={card}>
                <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 6 }}>
                  {status === "past_due" ? "Update your payment to keep uploading" : trialEverUsed || status === "cancelled" ? "Your free week is over" : "Try it free for 7 days"}
                </div>
                <p style={{ fontSize: 13, color: "var(--faint)", margin: "0 0 12px" }}>
                  {trialEverUsed || status === "cancelled" || status === "past_due"
                    ? `Subscribe to keep your videos and add more. Up to ${cap} videos, slow-motion, frame-by-frame, zoom, side-by-side compare with drawing tools, and downloads for $4.99/month. Cancel any time.`
                    : `Start now - no card needed. Try up to 5 videos in your free week, with slow-motion, frame-by-frame, zoom, side-by-side compare with drawing tools, and downloads. After 7 days it's $4.99/month, or your videos are deleted.`}
                </p>
                {deleteOn && count > 0 && status !== "past_due" && (
                  <p style={{ fontSize: 12, fontWeight: 700, color: "#B23A3A", margin: "0 0 12px" }}>
                    Your {count} saved video{count === 1 ? "" : "s"} will be permanently deleted on {new Date(deleteOn).toLocaleDateString()} unless you subscribe. Download any you want to keep.
                  </p>
                )}
                {status === "past_due" && hasCustomer ? (
                  <button style={btn} disabled={busy} onClick={() => go("/api/personal/portal")}>Update payment</button>
                ) : trialEverUsed || status === "cancelled" ? (
                  <button style={btn} disabled={busy} onClick={() => go("/api/personal/checkout")}>Subscribe - $4.99/month</button>
                ) : (
                  <button style={btn} disabled={busy} onClick={startTrial}>Start my free week</button>
                )}
                {error && <p style={{ fontSize: 12, color: "#B23A3A", margin: "10px 0 0" }}>{error}</p>}
              </div>
            )}

            {canUpload && trialActive && !comped && status !== "active" && status !== "trialing" && (
              <div style={{ ...card, background: "#FBF3DE", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                <span style={{ fontSize: 13, fontWeight: 700, color: "#7A5E12" }}>{daysLeft} day{daysLeft === 1 ? "" : "s"} left in your free week</span>
                <button style={{ ...btn, padding: "7px 12px", fontSize: 12 }} disabled={busy} onClick={() => go("/api/personal/checkout")}>Subscribe now</button>
              </div>
            )}

            {canUpload && (
              <div style={card}>
                <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 10 }}>Add a video</div>
                <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title (optional) - e.g. Driver, face-on" style={input} />
                <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Notes to yourself (optional)" rows={2} style={{ ...input, resize: "vertical" }} />
                {isNative && (
                  <button onClick={recordVideo} disabled={recording} style={{ ...ghost, flex: "none", width: "100%", marginBottom: 10, fontSize: 13 }}>
                    {recording ? "Opening camera..." : "🎥 Record a video"}
                  </button>
                )}
                <select value={club} onChange={(e) => setClub(e.target.value)} style={input}>
                  <option value="">Club (optional)</option>
                  {CLUBS.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <input type="file" accept="video/mp4,video/quicktime,video/webm,video/x-m4v" onChange={(e) => setFile(e.target.files?.[0] || null)} style={{ width: "100%", fontSize: 13, marginBottom: 6 }} />
                {file && <p style={{ fontSize: 12, color: "var(--fairway)", fontWeight: 600, margin: "0 0 10px" }}>Ready to upload: {file.name}</p>}
                {error && <p style={{ fontSize: 12, color: "#B23A3A", margin: "0 0 10px" }}>{error}</p>}
                <button onClick={submit} disabled={uploading} style={{ ...btn, opacity: uploading ? 0.7 : 1 }}>{uploading ? "Uploading..." : "Save video"}</button>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 12 }}>
                  <span className="mono" style={{ fontSize: 11, color: "var(--faint)" }}>{count} of {cap} videos{comped ? " - included by your pro" : trialActive ? " - free week" : ""}</span>
                  <button onClick={() => go("/api/personal/portal")} disabled={busy} style={{ background: "none", border: "none", color: "var(--fairway)", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>Manage plan</button>
                </div>
              </div>
            )}

            {(() => {
              const usedClubs = CLUBS.filter((c) => videos.some((v) => v.club === c));
              const scoped = videos.filter((v) => !clubFilter || v.club === clubFilter);
              const pts = scoped.filter((v) => v.tempoRatio != null).slice(0, 20).reverse();
              const avg = (arr: Vid[]) => arr.reduce((a, v) => a + (v.tempoRatio || 0), 0) / arr.length;
              const recent = pts.slice(-5), earlier = pts.slice(-10, -5);
              return (
                <>
                  {usedClubs.length > 0 && (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
                      {["", ...usedClubs].map((c) => (
                        <button key={c || "all"} onClick={() => setClubFilter(c)} style={{
                          fontSize: 12, fontWeight: 700, borderRadius: 999, padding: "6px 12px", cursor: "pointer",
                          border: clubFilter === c ? "1px solid var(--fairway)" : "1px solid var(--border)",
                          background: clubFilter === c ? "var(--fairway)" : "var(--card)",
                          color: clubFilter === c ? "var(--chalk)" : "var(--fairway)",
                        }}>{c || "All clubs"}</button>
                      ))}
                    </div>
                  )}
                  {pts.length >= 2 && (
                    <div style={card}>
                      <div style={{ fontSize: 13, fontWeight: 700 }}>Tempo trend{clubFilter ? ` - ${clubFilter}` : ""}</div>
                      <div style={{ fontSize: 12, color: "var(--faint)", margin: "2px 0 8px" }}>
                        Backswing-to-downswing ratio. Tour players are near {TARGET_TEMPO.toFixed(1)} : 1.
                        {earlier.length > 0 && recent.length > 0 ? ` Recent average ${avg(recent).toFixed(1)} : 1, before that ${avg(earlier).toFixed(1)} : 1.` : ` Average ${avg(pts).toFixed(1)} : 1.`}
                      </div>
                      <svg viewBox="0 0 300 90" style={{ width: "100%", height: 90 }}>
                        <line x1="0" x2="300" y1={80 - ((TARGET_TEMPO - 1.5) / 3) * 70} y2={80 - ((TARGET_TEMPO - 1.5) / 3) * 70} stroke="#B8862B" strokeDasharray="4 4" strokeWidth="1" />
                        <polyline fill="none" stroke="#1B3A2F" strokeWidth="2" points={pts.map((v, i) => `${(i / Math.max(1, pts.length - 1)) * 290 + 5},${80 - (Math.max(1.5, Math.min(4.5, v.tempoRatio!)) - 1.5) / 3 * 70}`).join(" ")} />
                        {pts.map((v, i) => (
                          <circle key={v.id} cx={(i / Math.max(1, pts.length - 1)) * 290 + 5} cy={80 - (Math.max(1.5, Math.min(4.5, v.tempoRatio!)) - 1.5) / 3 * 70} r="3.5" fill="#1B3A2F" />
                        ))}
                      </svg>
                    </div>
                  )}
                </>
              );
            })()}
            <div className="mono" style={{ fontSize: 11, color: "var(--faint)", marginBottom: 8, letterSpacing: "0.04em" }}>YOUR VIDEOS</div>
            {videos.length === 0 ? (
              <p style={{ fontSize: 13, color: "var(--faint)" }}>Nothing saved yet.</p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {videos.filter((v) => !clubFilter || v.club === clubFilter).map((s) => (
                  <div key={s.id} style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, padding: 14 }}>
                    <div style={{ cursor: "pointer" }} onClick={() => setOpenId(openId === s.id ? null : s.id)}>
                      <div style={{ fontSize: 13, fontWeight: 700 }}>{s.title || "Untitled video"}{s.club ? <span style={{ fontWeight: 600, color: "var(--fairway)" }}> · {s.club}</span> : null}</div>
                      <div className="mono" style={{ fontSize: 11, color: "var(--faint)" }}>{new Date(s.createdAt).toLocaleDateString()}{s.tempoRatio != null ? ` · tempo ${s.tempoRatio.toFixed(1)} : 1` : ""}</div>
                    </div>
                    {openId === s.id && (
                      <div style={{ marginTop: 12 }}>
                        <ZoomFrame getVideo={() => videoRefs.current[s.id] || null}>
                          <video ref={(el) => { videoRefs.current[s.id] = el; }} src={s.videoUrl} controls playsInline style={{ width: "100%", borderRadius: 8, background: "#000", display: "block" }} />
                        </ZoomFrame>
                        <div style={{ marginTop: 10 }}>
                          {analyzing === s.id ? (
                            <div style={{ fontSize: 12.5, color: "var(--fairway)", fontWeight: 600 }}>Analyzing your swing... {progress}%</div>
                          ) : s.tempoRatio != null && s.keyFrames ? (
                            <div style={{ border: "1px solid var(--border)", borderRadius: 10, padding: 10 }}>
                              <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
                                <span style={{ fontSize: 22, fontWeight: 800, color: "var(--fairway)" }}>{s.tempoRatio.toFixed(1)} : 1</span>
                                <span style={{ fontSize: 12, color: "var(--faint)" }}>tempo (tour pros are about {TARGET_TEMPO.toFixed(1)} : 1)</span>
                              </div>
                              <div style={{ fontSize: 12, color: "var(--faint)", margin: "2px 0 8px" }}>
                                {Math.abs(s.tempoRatio - TARGET_TEMPO) <= 0.3 ? "Right in the tour-pro zone." : s.tempoRatio > TARGET_TEMPO ? "Your backswing is long compared to your downswing." : "Your downswing is slow compared to your backswing."}
                              </div>
                              <div style={{ display: "flex", gap: 6 }}>
                                {(["address", "top", "impact", "finish"] as const).map((k) => (
                                  <button key={k} onClick={() => jumpTo(s.id, s.keyFrames![k])} style={{ flex: 1, fontSize: 12, fontWeight: 700, textTransform: "capitalize", borderRadius: 8, padding: "8px 4px", cursor: "pointer", border: "1px solid var(--border)", background: "var(--card)", color: "var(--fairway)" }}>{k}</button>
                                ))}
                              </div>
                            </div>
                          ) : analysisErr[s.id] ? (
                            <div style={{ fontSize: 12.5, color: "#B23A3A" }}>
                              {analysisErr[s.id]}{" "}
                              <button onClick={() => runAnalysis(s)} style={{ background: "none", border: "none", color: "var(--fairway)", fontWeight: 700, cursor: "pointer", padding: 0 }}>Try again</button>
                            </div>
                          ) : null}
                        </div>
                        <div style={{ marginTop: 10 }}>
                          <select value={s.club || ""} onChange={(e) => setVideoClub(s.id, e.target.value)} style={{ ...input, marginBottom: 0 }}>
                            <option value="">Club (optional)</option>
                            {CLUBS.map((c) => <option key={c} value={c}>{c}</option>)}
                          </select>
                        </div>
                        <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
                          <button onClick={() => stepFrame(s.id, -1)} style={ghost}>{"<"} Frame</button>
                          <button onClick={() => stepFrame(s.id, 1)} style={ghost}>Frame {">"}</button>
                        </div>
                        <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                          {[0.25, 0.5, 1, 1.5, 2].map((sp) => (
                            <button key={sp} onClick={() => changeSpeed(s.id, sp)} style={{
                              flex: 1, fontSize: 12.5, fontWeight: 700, borderRadius: 8, padding: "8px 6px", cursor: "pointer",
                              border: speed === sp ? "1px solid var(--fairway)" : "1px solid var(--border)",
                              background: speed === sp ? "var(--fairway)" : "var(--card)",
                              color: speed === sp ? "var(--chalk)" : "var(--fairway)",
                            }}>{sp}x</button>
                          ))}
                        </div>
                        <div style={{ display: "flex", gap: 16, marginTop: 8 }}>
                          {videos.length >= 2 && (
                            <button onClick={() => setCmp({ l: s.id })} style={{ fontSize: 12, fontWeight: 700, color: "var(--fairway)", background: "none", border: "none", padding: "6px 0", cursor: "pointer" }}>Compare &amp; draw</button>
                          )}
                          <button onClick={() => downloadVideo(s.videoUrl, `${s.title || "swing-video"}.mp4`)} style={{ fontSize: 12, fontWeight: 700, color: "var(--fairway)", background: "none", border: "none", padding: "6px 0", cursor: "pointer" }}>Download</button>
                          <button onClick={() => { setSendFor(sendFor === s.id ? null : s.id); setPros(null); setSendMsg(null); }} style={{ fontSize: 12, fontWeight: 700, color: "var(--fairway)", background: "none", border: "none", padding: "6px 0", cursor: "pointer" }}>Send to a pro</button>
                          <button onClick={() => remove(s.id)} style={{ fontSize: 12, fontWeight: 700, color: "#B23A3A", background: "none", border: "none", padding: "6px 0", cursor: "pointer" }}>Delete</button>
                        </div>
                        {sendFor === s.id && (
                          <div style={{ marginTop: 10, border: "1px solid var(--border)", borderRadius: 10, padding: 12 }}>
                            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Find an instructor</div>
                            <button onClick={useMyLocation} style={{ ...btn, width: "100%", marginBottom: 8 }}>Find pros near me</button>
                            <div style={{ display: "flex", gap: 6 }}>
                              <input value={proQuery} onChange={(e) => setProQuery(e.target.value)} placeholder="Or type a city, state or name" style={{ ...input, marginBottom: 0 }} />
                              <button onClick={() => findPros(`q=${encodeURIComponent(proQuery)}`)} style={{ ...btn, padding: "8px 14px" }}>Search</button>
                            </div>
                            {proLoading && <p style={{ fontSize: 12, color: "var(--faint)", margin: "8px 0 0" }}>Searching...</p>}
                            {sendMsg && <p style={{ fontSize: 12, fontWeight: 700, color: sendMsg.startsWith("Sent") ? "var(--fairway)" : "#B23A3A", margin: "8px 0 0" }}>{sendMsg}</p>}
                            {pros && pros.length === 0 && !proLoading && <p style={{ fontSize: 12, color: "var(--faint)", margin: "8px 0 0" }}>No pros found. Try a wider search.</p>}
                            {pros && pros.map((b) => (
                              <div key={b.slug} style={{ marginTop: 10, borderTop: "1px solid var(--border)", paddingTop: 8 }}>
                                <div style={{ fontSize: 13, fontWeight: 700 }}>{b.name}</div>
                                <div className="mono" style={{ fontSize: 11, color: "var(--faint)" }}>
                                  {[b.city, b.state].filter(Boolean).join(", ")}{b.distanceMiles != null ? ` - ${Math.round(b.distanceMiles)} mi` : ""}
                                </div>
                                {b.instructors.map((i) => (
                                  <div key={i.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginTop: 6 }}>
                                    <div style={{ fontSize: 12.5 }}>{i.name}{i.specialty ? <span style={{ color: "var(--faint)" }}> - {i.specialty}</span> : null}</div>
                                    <button onClick={() => sendTo(s.id, i.id, b.slug, !i.covered && i.priceCents > 0)} style={{ ...btn, padding: "6px 12px", fontSize: 12 }}>{i.covered ? "Send (included)" : i.priceCents > 0 ? `Pay $${(i.priceCents / 100).toFixed(i.priceCents % 100 ? 2 : 0)} & send` : "Send free"}</button>
                                  </div>
                                ))}
                              </div>
                            ))}
                          </div>
                        )}
                        {s.reviews && s.reviews.length > 0 && (
                          <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 10 }}>
                            {s.reviews.map((r) => (
                              <div key={r.id} style={{ border: "1px solid var(--border)", borderRadius: 10, padding: 10 }}>
                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                  <div style={{ fontSize: 13, fontWeight: 700 }}>{r.proName}<span style={{ fontWeight: 400, color: "var(--faint)" }}> - {r.businessName}</span></div>
                                  <span className="mono" style={{
                                    fontSize: 10, fontWeight: 700, borderRadius: 4, padding: "3px 6px",
                                    color: r.status === "reviewed" ? "#1B3A2F" : "#9A7A1E",
                                    background: r.status === "reviewed" ? "#E7F0EA" : "#FBF3DE",
                                  }}>{r.status === "reviewed" ? "REVIEWED" : "WAITING"}</span>
                                </div>
                                {r.comments.length > 0 ? (
                                  <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
                                    {r.comments.map((c) => (
                                      <button key={c.id} onClick={() => { const el = videoRefs.current[s.id]; if (el) { el.pause(); el.currentTime = c.timestampSeconds; } }}
                                        style={{ display: "flex", gap: 8, textAlign: "left", background: "#FFF", border: "1px solid var(--border)", borderRadius: 8, padding: "8px 10px", cursor: "pointer" }}>
                                        <span className="mono" style={{ fontSize: 11, fontWeight: 700, color: "var(--gold)", flexShrink: 0 }}>
                                          {Math.floor(c.timestampSeconds / 60)}:{Math.floor(c.timestampSeconds % 60).toString().padStart(2, "0")}
                                        </span>
                                        <span style={{ fontSize: 13 }}>{c.text}</span>
                                      </button>
                                    ))}
                                  </div>
                                ) : (
                                  <p style={{ fontSize: 12, color: "var(--faint)", margin: "6px 0 0" }}>
                                    {r.status === "reviewed" ? "Reviewed with no timestamped comments." : "No feedback yet - check back soon."}
                                  </p>
                                )}
                              </div>
                            ))}
                            {s.reviews.some((r) => r.status === "reviewed") && (
                              <button onClick={() => { setSendFor(s.id); setPros(null); setSendMsg(null); }} style={{ background: "none", border: "none", color: "var(--fairway)", fontSize: 12, fontWeight: 700, textAlign: "left", padding: 0, cursor: "pointer" }}>
                                Want a second opinion? Send it to another pro
                              </button>
                            )}
                          </div>
                        )}
                        {s.note && <p style={{ fontSize: 12, color: "var(--faint)", margin: "6px 0 0", fontStyle: "italic" }}>{s.note}</p>}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </main>
      {cmp && (
        <VideoCompare
          initialId={cmp.l}
          clips={videos.map((v) => ({
            id: v.id,
            url: v.videoUrl,
            label: `${v.title || "Swing"} · ${new Date(v.createdAt).toLocaleDateString()}`,
            date: v.createdAt,
            club: v.club || null,
          }))}
          onClose={() => setCmp(null)}
        />
      )}
    </div>
  );
}
