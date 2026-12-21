"use client";

import { downloadVideo } from "@/lib/downloadVideo";
import ZoomFrame from "@/app/components/ZoomFrame";
import VideoCompare, { submissionToClip } from "@/app/components/VideoCompare";
import SwingProgress from "@/app/components/SwingProgress";
import { analyzeSwingTempo } from "@/lib/swingTempo";
import VoiceOverRecorder from "@/app/components/VoiceOverRecorder";
import ClubPathLayer, { type PathPoint } from "@/app/components/ClubPathLayer";
import { useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { upload } from "@vercel/blob/client";
import { getVideoPoseLandmarker, extractPoseLandmarks, drawPoseSkeleton, computePoseAngles, getShoulderWidth, getHipWidth } from "@/lib/poseDetection";
import type { PoseAngle, Point } from "@/lib/poseDetection";
import PoseAngleBadges from "@/components/PoseAngleBadges";
import FakeNativeTabBar, { FAKE_TAB_BAR_HEIGHT } from "@/app/components/FakeNativeTabBar";
import { useSandboxPreview } from "@/lib/sandboxPreview";

type Comment = { id: string; timestampSeconds: number; text: string };
type Submission = {
  id: string; videoUrl: string; title: string | null; playerNote: string | null;
  status: string; submittedAt: string; playerName: string; playerId: string; comments: Comment[];
  swingSessionId: string | null; angle: string | null;
  clubPath?: { x: number; y: number }[] | null;
  voiceNoteUrl?: string | null;
  tempoRatio?: number | null;
};

function formatTimestamp(seconds: number) {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

type ListEntryUnion =
  | { kind: "single"; submission: { id: string; title: string | null; playerName: string } }
  | { kind: "pair"; swingSessionId: string; a: { playerName: string }; b: { playerName: string } };

function ListEntryButton({
  entry, isSelected, onSelect, dimmed,
}: { entry: ListEntryUnion; isSelected: boolean; onSelect: () => void; dimmed?: boolean }) {
  const label = entry.kind === "single" ? (entry.submission.title || "Untitled video") : "🎥🎥 Two-camera swing";
  const playerName = entry.kind === "single" ? entry.submission.playerName : entry.a.playerName;
  return (
    <button
      onClick={onSelect}
      style={{
        textAlign: "left", background: isSelected ? "var(--open)" : "#FFF",
        border: isSelected ? "1px solid var(--fairway)" : "1px solid var(--border)",
        borderRadius: 8, padding: "8px 12px", opacity: dimmed ? 0.8 : 1,
      }}
    >
      <div style={{ fontSize: 13, fontWeight: 700 }}>{label}</div>
      <div className="mono" style={{ fontSize: 11, color: "var(--faint)" }}>{playerName}</div>
    </button>
  );
}

function SwingSessionPairView({
  videos, onReviewIndividually,
}: { videos: Submission[]; onReviewIndividually: (id: string) => void }) {
  const refA = useRef<HTMLVideoElement | null>(null);
  const refB = useRef<HTMLVideoElement | null>(null);

  // Ordered consistently (down-the-line first) regardless of which
  // camera happened to upload first.
  const sorted = [...videos].sort((a, b) => (a.angle === "down_the_line" ? -1 : 1));
  const [a, b] = sorted;
  if (!a || !b) return <p style={{ fontSize: 13, color: "var(--faint)" }}>Both angles aren't available for this swing yet.</p>;

  function playBoth() {
    refA.current?.play();
    refB.current?.play();
  }
  function pauseBoth() {
    refA.current?.pause();
    refB.current?.pause();
  }

  function angleLabel(v: Submission) {
    if (v.angle === "down_the_line") return "Down the line";
    if (v.angle === "face_on") return "Face on";
    return v.title || "Untitled";
  }

  return (
    <div>
      <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>Two-camera swing</div>
      <div className="mono" style={{ fontSize: 11, color: "var(--faint)", marginBottom: 12 }}>
        {a.playerName} - {new Date(a.submittedAt).toLocaleDateString()}
      </div>

      <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
        <button
          onClick={playBoth}
          style={{ flex: 1, background: "var(--fairway)", color: "var(--chalk)", border: "none", borderRadius: 8, padding: "9px 0", fontSize: 13, fontWeight: 700 }}
        >
          ▶ Play both
        </button>
        <button
          onClick={pauseBoth}
          style={{ flex: 1, background: "var(--card)", color: "var(--fairway)", border: "1px solid var(--border)", borderRadius: 8, padding: "9px 0", fontSize: 13, fontWeight: 700 }}
        >
          Pause both
        </button>
      </div>
      <p style={{ fontSize: 11, color: "var(--faint)", margin: "-6px 0 14px" }}>
        Started together, but each phone recorded independently, so they may drift out of sync over a longer clip - scrub each one individually if needed.
      </p>

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        {[{ v: a, ref: refA }, { v: b, ref: refB }].map(({ v, ref }) => (
          <div key={v.id} style={{ flex: "1 1 240px", minWidth: 200 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>{angleLabel(v)}</div>
            <video ref={ref} src={v.videoUrl} crossOrigin="anonymous" controls playsInline style={{ width: "100%", borderRadius: 8, background: "#000", display: "block" }} />
            <button
              onClick={() => onReviewIndividually(v.id)}
              style={{ marginTop: 6, background: "none", border: "none", color: "var(--gold)", fontWeight: 700, fontSize: 12, padding: 0 }}
            >
              Review this angle individually &rarr;
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}


type Player = { id: string; name: string | null; email: string };

export default function InstructorVideosClient({ slug, basePath, apiBase, viewerMembershipId }: { slug: string; basePath: string; apiBase: string; viewerMembershipId: string }) {
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedSwingSessionId, setSelectedSwingSessionId] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState("");
  const [posting, setPosting] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadPlayerId, setUploadPlayerId] = useState("");
  const [uploadTitle, setUploadTitle] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  // The clip just recorded, waiting for the instructor to review it (with
  // slow-mo scrubbing) and decide whether to save it or discard and
  // re-record - this is the actual "go straight to video instead of
  // uploading blind" step. Cleared (and its object URL revoked) once
  // they save, discard, or record again.
  const [reviewFile, setReviewFile] = useState<File | null>(null);
  const [reviewUrl, setReviewUrl] = useState<string | null>(null);
  const reviewVideoRef = useRef<HTMLVideoElement | null>(null);
  const [aiAnalysisEnabled, setAiAnalysisEnabled] = useState(false);
  const [showPoseOverlay, setShowPoseOverlay] = useState(false);
  const [reviewPoseAngles, setReviewPoseAngles] = useState<PoseAngle[]>([]);
  const reviewLastAngleUpdateRef = useRef(0);
  const reviewHeadReferenceRef = useRef<Point | null>(null);
  const reviewMaxShoulderWidthRef = useRef<number | null>(null);
  const reviewMaxHipWidthRef = useRef<number | null>(null);
  const reviewHipReferenceRef = useRef<Point | null>(null);
  const reviewSpineAngleReferenceRef = useRef<number | null>(null);
  const poseOverlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const poseLoopRef = useRef<number | null>(null);
  const [selectedAiEnabled, setSelectedAiEnabled] = useState(false);
  const [selectedShowPoseOverlay, setSelectedShowPoseOverlay] = useState(false);
  const [selectedPoseError, setSelectedPoseError] = useState<string | null>(null);
  const [selectedPoseAngles, setSelectedPoseAngles] = useState<PoseAngle[]>([]);
  const selectedLastAngleUpdateRef = useRef(0);
  const selectedHeadReferenceRef = useRef<Point | null>(null);
  const selectedMaxShoulderWidthRef = useRef<number | null>(null);
  const selectedMaxHipWidthRef = useRef<number | null>(null);
  const selectedHipReferenceRef = useRef<Point | null>(null);
  const selectedSpineAngleReferenceRef = useRef<number | null>(null);
  const selectedPoseOverlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const selectedPoseLoopRef = useRef<number | null>(null);
  // Checking Capacitor.isNativePlatform() directly during render caused a
  // hydration mismatch (the server always renders as if it's not native,
  // since it has no way to know) - starting this state at false to match
  // the server, and only updating it after mounting on the client, avoids
  // that entirely.
  const [isNative, setIsNative] = useState(false);
  useEffect(() => {
    setIsNative(Capacitor.isNativePlatform());
  }, []);
  const isSandboxPreview = useSandboxPreview();

  function loadPlayers() {
    fetch(`${apiBase}/players`).then((r) => r.json()).then((list) => setPlayers(Array.isArray(list) ? list : [])).catch(() => {});
  }

  useEffect(() => {
    if (!uploadPlayerId) { setAiAnalysisEnabled(false); return; }
    fetch(`${apiBase}/players/${uploadPlayerId}/ai-analysis`)
      .then((r) => r.json())
      .then((data) => setAiAnalysisEnabled(!!data.enabled))
      .catch(() => setAiAnalysisEnabled(false));
  }, [uploadPlayerId, apiBase]);

  useEffect(() => {
    if (!showPoseOverlay) return;
    let cancelled = false;
    reviewHeadReferenceRef.current = null; // fresh reference each time the overlay is turned on
    reviewMaxShoulderWidthRef.current = null;
    reviewMaxHipWidthRef.current = null;
    reviewHipReferenceRef.current = null;
    reviewSpineAngleReferenceRef.current = null;

    (async () => {
      const landmarker = await getVideoPoseLandmarker();
      if (cancelled) return;

      let lastDetectedTime = -1; // also redraw when paused and the frame changes (scrubbing / stepping)
      function loop() {
        if (cancelled) return;
        const video = reviewVideoRef.current;
        const canvas = poseOverlayCanvasRef.current;
        if (video && canvas && video.readyState >= 2 && ((!video.paused && !video.ended) || video.currentTime !== lastDetectedTime)) {
          lastDetectedTime = video.currentTime;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            // Keep the overlay canvas sized to match the video's actual
            // displayed dimensions, which can change (e.g. on rotation).
            if (canvas.width !== video.clientWidth || canvas.height !== video.clientHeight) {
              canvas.width = video.clientWidth;
              canvas.height = video.clientHeight;
            }
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            const result = landmarker.detectForVideo(video, performance.now());
            const rawLandmarks = result?.landmarks?.[0];
            if (rawLandmarks) {
              const { points, lowConfidenceIndices } = extractPoseLandmarks(rawLandmarks, canvas.width, canvas.height);
              const sw = getShoulderWidth(points);
              if (sw && (!reviewMaxShoulderWidthRef.current || sw > reviewMaxShoulderWidthRef.current)) {
                reviewMaxShoulderWidthRef.current = sw;
              }
              const hw = getHipWidth(points);
              if (hw && (!reviewMaxHipWidthRef.current || hw > reviewMaxHipWidthRef.current)) {
                reviewMaxHipWidthRef.current = hw;
              }
              const headRadiusOverride = reviewMaxShoulderWidthRef.current ? reviewMaxShoulderWidthRef.current * 0.3 : null;
              drawPoseSkeleton(ctx, points, lowConfidenceIndices, "#EAE3D0", 3, headRadiusOverride);
              // The first head position seen after turning the overlay on
              // becomes the reference point everything else compares
              // against - in practice, wherever playback happened to be
              // when this was switched on.
              if (!reviewHeadReferenceRef.current && points[12]) {
                reviewHeadReferenceRef.current = points[12];
              }
              if (!reviewHipReferenceRef.current && points[6] && points[7]) {
                reviewHipReferenceRef.current = { x: (points[6].x + points[7].x) / 2, y: (points[6].y + points[7].y) / 2 };
              }
              const now = performance.now();
              if (now - reviewLastAngleUpdateRef.current > 200) {
                reviewLastAngleUpdateRef.current = now;
                const angles = computePoseAngles(points, lowConfidenceIndices, reviewHeadReferenceRef.current, {
                  maxShoulderWidth: reviewMaxShoulderWidthRef.current,
                  maxHipWidth: reviewMaxHipWidthRef.current,
                  hipReference: reviewHipReferenceRef.current,
                  spineAngleReference: reviewSpineAngleReferenceRef.current,
                });
                if (reviewSpineAngleReferenceRef.current == null) {
                  const spineAngle = angles.find((a) => a.label === "Spine angle");
                  if (spineAngle) reviewSpineAngleReferenceRef.current = spineAngle.value;
                }
                setReviewPoseAngles(angles);
              }
            }
          }
        }
        poseLoopRef.current = requestAnimationFrame(loop);
      }
      poseLoopRef.current = requestAnimationFrame(loop);
    })();

    return () => {
      cancelled = true;
      if (poseLoopRef.current) cancelAnimationFrame(poseLoopRef.current);
      poseLoopRef.current = null;
      const canvas = poseOverlayCanvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [showPoseOverlay]);

  async function recordVideo() {
    if (!uploadPlayerId) {
      setUploadError("Choose which player this is for first.");
      return;
    }
    setUploadError(null);
    setRecording(true);
    try {
      const { Camera } = await import("@capacitor/camera");
      const result = await Camera.recordVideo({ saveToGallery: false });
      const res = await fetch(result.webPath!);
      const blob = await res.blob();
      const recordedFile = new File([blob], `swing-${Date.now()}.mp4`, { type: blob.type || "video/mp4" });
      setReviewFile(recordedFile);
      setReviewUrl(URL.createObjectURL(recordedFile));
    } catch (err) {
      console.error("Failed to record video:", err);
    } finally {
      setRecording(false);
    }
  }

  function discardReview() {
    if (reviewUrl) URL.revokeObjectURL(reviewUrl);
    setReviewFile(null);
    setReviewUrl(null);
    setShowPoseOverlay(false);
    setReviewPoseAngles([]);
  }

  async function saveReview() {
    if (!reviewFile) return;
    await uploadVideo(reviewFile);
    discardReview();
  }

  async function uploadVideo(file: File) {
    if (!uploadPlayerId) {
      setUploadError("Choose which player this is for first.");
      return;
    }
    setUploading(true);
    setUploadError(null);
    try {
      await upload(file.name, file, {
        access: "public",
        handleUploadUrl: `${apiBase}/videos/upload-token`,
        clientPayload: JSON.stringify({
          instructorMembershipId: viewerMembershipId,
          playerId: uploadPlayerId,
          title: uploadTitle.trim() || undefined,
        }),
      });
      setUploadOpen(false);
      setUploadPlayerId("");
      setUploadTitle("");
      loadVideosWithRetry(submissions.length);
    } catch (err: any) {
      setUploadError(err?.message || "Something went wrong.");
    } finally {
      setUploading(false);
    }
  }

  // Vercel Blob's client upload finishes in two separate steps - the
  // browser's own upload() call resolves once the file bytes have
  // landed, but the actual database record only gets created moments
  // later by a separate background callback from Vercel itself. Calling
  // load() immediately after upload() can genuinely run before that
  // record exists yet - this retries a few times with short, increasing
  // delays instead of checking exactly once too early.
  async function loadVideosWithRetry(previousCount: number, attempt = 0) {
    const res = await fetch(`${apiBase}/videos`);
    const list = await res.json();
    const fresh = Array.isArray(list) ? list : [];
    setSubmissions(fresh);
    setLoading(false);
    if (fresh.length > previousCount || attempt >= 4) return;
    await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
    await loadVideosWithRetry(previousCount, attempt + 1);
  }

  function load() {
    fetch(`${apiBase}/videos`).then((r) => r.json()).then((list) => {
      const shaped = Array.isArray(list) ? list : [];
      setSubmissions(shaped);
      setLoading(false);
    }).catch(() => setLoading(false));
  }

  useEffect(() => {
    load();
    loadPlayers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selected = submissions.find((s) => s.id === selectedId) || null;
  const [cmp, setCmp] = useState<{ l: string; r?: string } | null>(null);
  const [measuring, setMeasuring] = useState<number | null>(null);
  const [measureErr, setMeasureErr] = useState<string | null>(null);
  async function measureTempo(id: string, url: string) {
    setMeasuring(0); setMeasureErr(null);
    const out = await analyzeSwingTempo(url, (p) => setMeasuring(p));
    if (!out.ok) { setMeasureErr((out as { ok: false; error: string }).error); setMeasuring(null); return; }
    const r = await fetch(`${apiBase}/videos/${id}/analysis`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(out.result) });
    if (r.ok) setSubmissions((prev) => prev.map((x) => (x.id === id ? { ...x, tempoRatio: out.result.tempoRatio } : x)));
    else setMeasureErr("Couldn't save the measurement.");
    setMeasuring(null);
  }

  // Club path tracing: the instructor taps the clubhead on paused frames; the app draws one smooth arc through the taps.
  const [tracing, setTracing] = useState(false);
  const [tracePoints, setTracePoints] = useState<PathPoint[]>([]);
  const [savingTrace, setSavingTrace] = useState(false);
  // Session-only: hide a saved path to see the clean video without deleting the path.
  const [hiddenPaths, setHiddenPaths] = useState<Record<string, boolean>>({});
  const pathHidden = !!(selected && hiddenPaths[selected.id]);
  useEffect(() => {
    setTracing(false);
    setTracePoints(Array.isArray(selected?.clubPath) ? selected!.clubPath! : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id]);
  async function saveClubPath(points: PathPoint[]) {
    if (!selected) return;
    setSavingTrace(true);
    try {
      const res = await fetch(`${apiBase}/videos/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clubPath: points.length ? points : null }),
      });
      if (res.ok) {
        setSubmissions((prev) => prev.map((x) => (x.id === selected.id ? { ...x, clubPath: points.length ? points : null } : x)));
        setTracing(false);
      }
    } finally {
      setSavingTrace(false);
    }
  }

  // A two-camera pair (same swingSessionId) collapses into a single list
  // entry rather than showing as two separate, seemingly-unrelated
  // videos - a lone video (swingSessionId null, the common case) passes
  // through unchanged.
  type ListEntry = { kind: "single"; submission: Submission } | { kind: "pair"; swingSessionId: string; a: Submission; b: Submission };
  function groupForList(items: Submission[]): ListEntry[] {
    const seen = new Set<string>();
    const entries: ListEntry[] = [];
    for (const s of items) {
      if (seen.has(s.id)) continue;
      if (s.swingSessionId) {
        const partner = items.find((o) => o.id !== s.id && o.swingSessionId === s.swingSessionId);
        if (partner) {
          seen.add(s.id);
          seen.add(partner.id);
          entries.push({ kind: "pair", swingSessionId: s.swingSessionId, a: s, b: partner });
          continue;
        }
      }
      seen.add(s.id);
      entries.push({ kind: "single", submission: s });
    }
    return entries;
  }

  const pending = groupForList(submissions.filter((s) => s.status === "pending"));
  const reviewed = groupForList(submissions.filter((s) => s.status === "reviewed"));

  useEffect(() => {
    if (!selected) { setSelectedAiEnabled(false); return; }
    fetch(`${apiBase}/players/${selected.playerId}/ai-analysis`)
      .then((r) => r.json())
      .then((data) => setSelectedAiEnabled(!!data.enabled))
      .catch(() => setSelectedAiEnabled(false));
    setSelectedShowPoseOverlay(false); // reset when switching to a different submission
    setSelectedPoseError(null);
    setSelectedPoseAngles([]);
  }, [selected?.playerId, apiBase]);

  useEffect(() => {
    if (!selectedShowPoseOverlay) return;
    let cancelled = false;
    selectedHeadReferenceRef.current = null; // fresh reference each time the overlay is turned on
    selectedMaxShoulderWidthRef.current = null;
    selectedMaxHipWidthRef.current = null;
    selectedHipReferenceRef.current = null;
    selectedSpineAngleReferenceRef.current = null;
    // Turn/sway only mean anything filmed face-on - the camera has to be
    // looking at the golfer's front for rotation to visibly narrow the
    // shoulders/hips the way those measurements assume. From the
    // down-the-line angle that same rotation doesn't foreshorten the same
    // way, so the numbers would just be noise; posture change works fine
    // from either angle (arguably reads clearer down-the-line, if
    // anything), so that one's never suppressed here.
    const isDownTheLine = selected?.angle === "down_the_line";

    (async () => {
      const landmarker = await getVideoPoseLandmarker();
      if (cancelled) return;

      let lastDetectedTime = -1; // also redraw when paused and the frame changes (scrubbing / stepping)
      function loop() {
        if (cancelled) return;
        const video = videoRef.current;
        const canvas = selectedPoseOverlayCanvasRef.current;
        if (video && canvas && video.readyState >= 2 && ((!video.paused && !video.ended) || video.currentTime !== lastDetectedTime)) {
          lastDetectedTime = video.currentTime;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            if (canvas.width !== video.clientWidth || canvas.height !== video.clientHeight) {
              canvas.width = video.clientWidth;
              canvas.height = video.clientHeight;
            }
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            try {
              const result = landmarker.detectForVideo(video, performance.now());
              const rawLandmarks = result?.landmarks?.[0];
              if (rawLandmarks) {
                const { points, lowConfidenceIndices } = extractPoseLandmarks(rawLandmarks, canvas.width, canvas.height);
                const sw = getShoulderWidth(points);
                if (!isDownTheLine && sw && (!selectedMaxShoulderWidthRef.current || sw > selectedMaxShoulderWidthRef.current)) {
                  selectedMaxShoulderWidthRef.current = sw;
                }
                const hw = getHipWidth(points);
                if (!isDownTheLine && hw && (!selectedMaxHipWidthRef.current || hw > selectedMaxHipWidthRef.current)) {
                  selectedMaxHipWidthRef.current = hw;
                }
                const headRadiusOverride = selectedMaxShoulderWidthRef.current ? selectedMaxShoulderWidthRef.current * 0.3 : null;
                drawPoseSkeleton(ctx, points, lowConfidenceIndices, "#EAE3D0", 3, headRadiusOverride);
                if (!selectedHeadReferenceRef.current && points[12]) {
                  selectedHeadReferenceRef.current = points[12];
                }
                if (!isDownTheLine && !selectedHipReferenceRef.current && points[6] && points[7]) {
                  selectedHipReferenceRef.current = { x: (points[6].x + points[7].x) / 2, y: (points[6].y + points[7].y) / 2 };
                }
                const now = performance.now();
                if (now - selectedLastAngleUpdateRef.current > 200) {
                  selectedLastAngleUpdateRef.current = now;
                  const angles = computePoseAngles(points, lowConfidenceIndices, selectedHeadReferenceRef.current, {
                    maxShoulderWidth: isDownTheLine ? null : selectedMaxShoulderWidthRef.current,
                    maxHipWidth: isDownTheLine ? null : selectedMaxHipWidthRef.current,
                    hipReference: isDownTheLine ? null : selectedHipReferenceRef.current,
                    spineAngleReference: selectedSpineAngleReferenceRef.current,
                  });
                  if (selectedSpineAngleReferenceRef.current == null) {
                    const spineAngle = angles.find((a) => a.label === "Spine angle");
                    if (spineAngle) selectedSpineAngleReferenceRef.current = spineAngle.value;
                  }
                  setSelectedPoseAngles(angles);
                }
              }
            } catch (err) {
              // A failure here (e.g. the video's source blocking the
              // pixel read) will fail identically on every single frame -
              // stop immediately and show it, rather than silently
              // retrying forever with nothing ever appearing.
              console.error("Pose detection on this video failed:", err);
              setSelectedPoseError(err instanceof Error ? err.message : String(err));
              cancelled = true;
              return;
            }
          }
        }
        selectedPoseLoopRef.current = requestAnimationFrame(loop);
      }
      selectedPoseLoopRef.current = requestAnimationFrame(loop);
    })();

    return () => {
      cancelled = true;
      if (selectedPoseLoopRef.current) cancelAnimationFrame(selectedPoseLoopRef.current);
      selectedPoseLoopRef.current = null;
      const canvas = selectedPoseOverlayCanvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [selectedShowPoseOverlay, selected?.angle]);

  async function deleteVideo() {
    if (!selected) return;
    if (!window.confirm("Delete this video permanently? This can't be undone.")) return;
    const res = await fetch(`${apiBase}/videos/${selected.id}`, { method: "DELETE" });
    if (res.ok) {
      setSelectedId(null);
      load();
    } else {
      const data = await res.json().catch(() => ({}));
      alert(data.error || "Couldn't delete this video.");
    }
  }

  function jumpTo(seconds: number) {
    const el = videoRef.current;
    if (el) {
      el.pause();
      el.currentTime = seconds;
    }
  }

  // No browser video element has a true "next frame" API - this nudges by
  // roughly one frame's worth of time instead (assuming ~30fps, a
  // reasonable match for most phone-recorded swing footage). Not
  // frame-perfect on every video, but close enough to actually see a
  // swing position clearly, which is what this is really for.
  const FRAME_STEP = 1 / 30;
  function stepFrame(direction: 1 | -1) {
    const el = videoRef.current;
    if (!el) return;
    el.pause();
    const next = el.currentTime + direction * FRAME_STEP;
    el.currentTime = Math.max(0, Math.min(next, el.duration || next));
  }

  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  function changeSpeed(speed: number) {
    setPlaybackSpeed(speed);
    if (videoRef.current) videoRef.current.playbackRate = speed;
  }

  async function addComment() {
    if (!selected || !commentDraft.trim() || !videoRef.current) return;
    setPosting(true);
    const res = await fetch(`${apiBase}/videos/${selected.id}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ timestampSeconds: videoRef.current.currentTime, text: commentDraft.trim() }),
    });
    setPosting(false);
    if (res.ok) {
      setCommentDraft("");
      load();
    }
  }

  return (
    <div style={{ minHeight: "100vh", background: "var(--fairway)" }}>
      <header style={{ padding: "24px 20px", color: "var(--chalk)" }}>
        <div style={{ maxWidth: 800, margin: "0 auto" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <span className="display" style={{ fontSize: 18, fontWeight: 700 }}>Swing videos</span>
            <a href={`${basePath}/instructor`} style={{ fontSize: 13, color: "#D7DED9", textDecoration: "none" }}>
              Back to dashboard
            </a>
          </div>
          <h1 className="display" style={{ fontSize: 24, margin: 0, marginBottom: 12 }}>Review submissions</h1>
          <a
            href={`${basePath}/swing-session`}
            style={{
              display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 700,
              color: "var(--chalk)", textDecoration: "none", background: "rgba(246,244,238,0.12)",
              border: "1px solid var(--gold)", borderRadius: 8, padding: "9px 14px",
            }}
          >
            📐 Record two angles at once (down-the-line + face-on)
          </a>
        </div>
      </header>

      <main style={{ maxWidth: 800, margin: "0 auto", padding: `0 20px ${(isNative || isSandboxPreview) ? 60 + FAKE_TAB_BAR_HEIGHT : 60}px`, background: "var(--chalk)", borderRadius: "16px 16px 0 0", minHeight: "60vh" }}>
        <div style={{ paddingTop: 20 }}>
          <button
            onClick={() => { setUploadOpen((o) => !o); setUploadError(null); }}
            style={{
              display: "flex", alignItems: "center", gap: 6, background: "var(--fairway)", color: "var(--chalk)",
              border: "none", borderRadius: 8, padding: "9px 14px", fontSize: 13, fontWeight: 700, marginBottom: uploadOpen ? 12 : 20,
            }}
          >
            + Add a video
          </button>

          {reviewFile && reviewUrl && (
            <div style={{ background: "#000", border: "1px solid var(--border)", borderRadius: 12, padding: 16, marginBottom: 20 }}>
              <ZoomFrame getVideo={() => reviewVideoRef.current} style={{ marginBottom: 12 }}>
              <div style={{ position: "relative" }}>
                <video
                  ref={reviewVideoRef}
                  src={reviewUrl}
                  controls
                  autoPlay
                  playsInline
                  style={{ width: "100%", borderRadius: 8, display: "block" }}
                />
                <canvas
                  ref={poseOverlayCanvasRef}
                  style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%", pointerEvents: "none" }}
                />
              </div>
              </ZoomFrame>
              {aiAnalysisEnabled && (
                <button
                  onClick={() => setShowPoseOverlay((v) => !v)}
                  style={{
                    width: "100%", marginBottom: 12, background: showPoseOverlay ? "var(--gold)" : "rgba(255,255,255,0.1)",
                    color: showPoseOverlay ? "var(--fairway)" : "#FFF", border: "1px solid rgba(255,255,255,0.3)",
                    borderRadius: 8, padding: "8px 0", fontSize: 12, fontWeight: 700,
                  }}
                >
                  {showPoseOverlay ? "🤖 Body position: on" : "🤖 Show body position"}
                </button>
              )}
              <PoseAngleBadges angles={reviewPoseAngles} dark />
              {showPoseOverlay && (
                <button
                  onClick={() => {
                    reviewHeadReferenceRef.current = null;
                    reviewHipReferenceRef.current = null;
                    reviewSpineAngleReferenceRef.current = null;
                    reviewMaxShoulderWidthRef.current = null;
                    reviewMaxHipWidthRef.current = null;
                  }}
                  style={{
                    marginBottom: 12, background: "none", border: "1px solid rgba(255,255,255,0.3)", color: "#D7DED9",
                    borderRadius: 8, padding: "5px 10px", fontSize: 11, fontWeight: 600,
                  }}
                >
                  Reset reference point (pause at address, then tap this)
                </button>
              )}
              <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
                {[1, 0.5, 0.25].map((rate) => (
                  <button
                    key={rate}
                    onClick={() => { if (reviewVideoRef.current) reviewVideoRef.current.playbackRate = rate; }}
                    style={{
                      flex: 1, background: "rgba(255,255,255,0.1)", color: "#FFF", border: "1px solid rgba(255,255,255,0.3)",
                      borderRadius: 8, padding: "8px 0", fontSize: 12, fontWeight: 700,
                    }}
                  >
                    {rate === 1 ? "Normal" : `${rate}x`}
                  </button>
                ))}
              </div>
              {uploadError && <p style={{ fontSize: 12, color: "#FF8A8A", margin: "0 0 12px" }}>{uploadError}</p>}
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  onClick={discardReview}
                  disabled={uploading}
                  style={{ flex: 1, background: "none", border: "1px solid rgba(255,255,255,0.3)", color: "#FFF", borderRadius: 8, padding: "10px 0", fontSize: 13, fontWeight: 700 }}
                >
                  Discard
                </button>
                <button
                  onClick={() => { discardReview(); recordVideo(); }}
                  disabled={uploading || recording}
                  style={{ flex: 1, background: "none", border: "1px solid rgba(255,255,255,0.3)", color: "#FFF", borderRadius: 8, padding: "10px 0", fontSize: 13, fontWeight: 700 }}
                >
                  Record again
                </button>
                <button
                  onClick={saveReview}
                  disabled={uploading}
                  style={{ flex: 1, background: "var(--gold)", color: "var(--fairway)", border: "none", borderRadius: 8, padding: "10px 0", fontSize: 13, fontWeight: 700, opacity: uploading ? 0.7 : 1 }}
                >
                  {uploading ? "Saving..." : "Save"}
                </button>
              </div>
            </div>
          )}

          {uploadOpen && (
            <div style={{ background: "#FFF", border: "1px solid var(--border)", borderRadius: 12, padding: 16, marginBottom: 20 }}>
              <p style={{ fontSize: 12, color: "var(--faint)", margin: "0 0 12px" }}>
                Footage you recorded yourself - an in-person lesson, say - attributed to a player's history for reference later.
              </p>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <select
                  value={uploadPlayerId}
                  onChange={(e) => setUploadPlayerId(e.target.value)}
                  style={{ width: "100%", border: "1px solid var(--border)", borderRadius: 8, padding: "10px 12px", fontFamily: "inherit", fontSize: 13, background: "#FFF" }}
                >
                  <option value="">Choose a player...</option>
                  {players.map((p) => (
                    <option key={p.id} value={p.id}>{p.name || p.email}</option>
                  ))}
                </select>
                <input
                  value={uploadTitle}
                  onChange={(e) => setUploadTitle(e.target.value)}
                  placeholder={'Title (optional) - e.g. "Driver, face-on"'}
                  style={{ width: "100%", border: "1px solid var(--border)", borderRadius: 8, padding: "10px 12px", fontFamily: "inherit", fontSize: 13, boxSizing: "border-box" }}
                />
                {uploadError && <p style={{ fontSize: 12, color: "#B23A3A", margin: 0 }}>{uploadError}</p>}
                {isNative ? (
                  <div style={{ display: "flex", borderRadius: 8, overflow: "hidden", border: "1px solid var(--fairway)" }}>
                    <button
                      onClick={recordVideo}
                      disabled={recording || uploading}
                      style={{
                        flex: 1, background: "var(--card)", color: "var(--fairway)", border: "none",
                        padding: "10px 12px", fontSize: 13, fontWeight: 700,
                        opacity: recording || uploading ? 0.7 : 1,
                      }}
                    >
                      {recording ? "Opening camera..." : "🎥 Record a video"}
                    </button>
                    <a
                      href={`${basePath}/swing-session`}
                      title="Record two camera angles at once - down-the-line + face-on"
                      style={{
                        display: "flex", alignItems: "center", justifyContent: "center", gap: 5,
                        padding: "10px 14px", background: "var(--card)", color: "var(--fairway)",
                        textDecoration: "none", fontSize: 13, fontWeight: 700,
                        borderLeft: "1px solid var(--fairway)", whiteSpace: "nowrap",
                      }}
                    >
                      📐 2 cams
                    </a>
                  </div>
                ) : (
                  <a
                    href={`${basePath}/swing-session`}
                    style={{
                      display: "block", textAlign: "center", background: "var(--card)", color: "var(--fairway)",
                      border: "1px solid var(--fairway)", borderRadius: 8, padding: "10px 16px", fontSize: 13,
                      fontWeight: 700, textDecoration: "none",
                    }}
                  >
                    📐 Record two camera angles at once
                  </a>
                )}
                <label style={{ display: "inline-block", textAlign: "center", background: "var(--gold)", color: "var(--fairway)", borderRadius: 8, padding: "10px 16px", fontWeight: 700, fontSize: 13, cursor: uploading ? "default" : "pointer", opacity: uploading ? 0.6 : 1 }}>
                  {uploading ? "Uploading..." : "Choose video file"}
                  <input
                    type="file"
                    accept="video/mp4,video/quicktime,video/webm,video/x-m4v"
                    style={{ display: "none" }}
                    disabled={uploading}
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadVideo(f); }}
                  />
                </label>
              </div>
            </div>
          )}
        </div>

        <div style={{ display: "flex", gap: 20, paddingTop: 4, flexWrap: "wrap" }}>
          <div style={{ flex: "1 1 260px", minWidth: 240 }}>
            {loading ? (
              <p style={{ fontSize: 13, color: "var(--faint)" }}>Loading...</p>
            ) : submissions.length === 0 ? (
              <p style={{ fontSize: 13, color: "var(--faint)" }}>No videos submitted yet.</p>
            ) : (
              <>
                {pending.length > 0 && (
                  <>
                    <div className="mono" style={{ fontSize: 11, color: "var(--faint)", marginBottom: 8, letterSpacing: "0.04em" }}>
                      PENDING ({pending.length})
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 18 }}>
                      {pending.map((entry) => (
                        <ListEntryButton
                          key={entry.kind === "single" ? entry.submission.id : entry.swingSessionId}
                          entry={entry}
                          isSelected={entry.kind === "single" ? selectedId === entry.submission.id : selectedSwingSessionId === entry.swingSessionId}
                          onSelect={() => {
                            if (entry.kind === "single") { setSelectedId(entry.submission.id); setSelectedSwingSessionId(null); }
                            else { setSelectedSwingSessionId(entry.swingSessionId); setSelectedId(null); }
                          }}
                        />
                      ))}
                    </div>
                  </>
                )}
                {reviewed.length > 0 && (
                  <>
                    <div className="mono" style={{ fontSize: 11, color: "var(--faint)", marginBottom: 8, letterSpacing: "0.04em" }}>
                      REVIEWED ({reviewed.length})
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      {reviewed.map((entry) => (
                        <ListEntryButton
                          key={entry.kind === "single" ? entry.submission.id : entry.swingSessionId}
                          entry={entry}
                          isSelected={entry.kind === "single" ? selectedId === entry.submission.id : selectedSwingSessionId === entry.swingSessionId}
                          onSelect={() => {
                            if (entry.kind === "single") { setSelectedId(entry.submission.id); setSelectedSwingSessionId(null); }
                            else { setSelectedSwingSessionId(entry.swingSessionId); setSelectedId(null); }
                          }}
                          dimmed
                        />
                      ))}
                    </div>
                  </>
                )}
              </>
            )}
          </div>

          <div style={{ flex: "2 1 400px", minWidth: 300 }}>
            {selectedSwingSessionId ? (
              <SwingSessionPairView
                videos={submissions.filter((s) => s.swingSessionId === selectedSwingSessionId)}
                onReviewIndividually={(id) => { setSelectedId(id); setSelectedSwingSessionId(null); }}
              />
            ) : !selected ? (
              <p style={{ fontSize: 13, color: "var(--faint)" }}>Pick a video from the list to review it.</p>
            ) : (
              <div>
                <div style={{ fontSize: 15, fontWeight: 700 }}>{selected.title || "Untitled video"}</div>
                <div className="mono" style={{ fontSize: 11, color: "var(--faint)", marginBottom: 8 }}>
                  {selected.playerName} - {new Date(selected.submittedAt).toLocaleDateString()}
                </div>
                {selected.playerNote && (
                  <p style={{ fontSize: 13, color: "var(--faint)", fontStyle: "italic", marginBottom: 10 }}>
                    "{selected.playerNote}"
                  </p>
                )}
                <ZoomFrame getVideo={() => videoRef.current} style={{ marginBottom: 6 }}>
                <div style={{ position: "relative" }}>
                  <video ref={videoRef} src={selected.videoUrl} crossOrigin="anonymous" controls playsInline style={{ width: "100%", borderRadius: 8, background: "#000", display: "block" }} />
                  <canvas
                    ref={selectedPoseOverlayCanvasRef}
                    style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%", pointerEvents: "none" }}
                  />
                  <ClubPathLayer points={pathHidden && !tracing ? [] : tracePoints} editing={tracing} onAdd={(p) => setTracePoints((pts) => [...pts, p])} />
                </div>
                </ZoomFrame>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
                  <button
                    onClick={() => setCmp({ l: selected.id })}
                    style={{ background: "var(--card)", border: "1px solid var(--border)", color: "var(--fairway)", borderRadius: 8, padding: "8px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}
                  >
                    Compare side-by-side
                  </button>
                  {!tracing && selected?.clubPath && selected.clubPath.length > 0 && (
                    <>
                      <button
                        onClick={() => setHiddenPaths((h) => ({ ...h, [selected.id]: !h[selected.id] }))}
                        style={{ background: "var(--card)", border: "1px solid var(--border)", color: "var(--fairway)", borderRadius: 8, padding: "8px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}
                      >
                        {pathHidden ? "Show club path" : "Hide club path"}
                      </button>
                      <button
                        onClick={() => { if (window.confirm("Remove the saved club path from this video? This can't be undone.")) { setHiddenPaths((h) => ({ ...h, [selected.id]: false })); saveClubPath([]); } }}
                        disabled={savingTrace}
                        style={{ background: "var(--card)", border: "1px solid var(--border)", color: "#B23A3A", borderRadius: 8, padding: "8px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}
                      >
                        {savingTrace ? "Removing..." : "Remove club path"}
                      </button>
                    </>
                  )}
                  {!tracing ? (
                    <button
                      onClick={() => setTracing(true)}
                      style={{ background: "var(--card)", border: "1px solid var(--border)", color: "var(--fairway)", borderRadius: 8, padding: "8px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}
                    >
                      {tracePoints.length ? "Edit club path" : "Trace club path"}
                    </button>
                  ) : (
                    <>
                      <span style={{ fontSize: 12, color: "var(--faint)", alignSelf: "center", flex: "1 1 100%" }}>
                        Pause on a frame and tap the clubhead. Start at address, then follow it up and through to the finish.
                      </span>
                      <button
                        onClick={() => saveClubPath(tracePoints)}
                        disabled={savingTrace || tracePoints.length < 2}
                        style={{ background: "var(--gold)", border: "none", color: "var(--fairway)", borderRadius: 8, padding: "8px 14px", fontSize: 12, fontWeight: 700, opacity: savingTrace || tracePoints.length < 2 ? 0.6 : 1, cursor: "pointer" }}
                      >
                        {savingTrace ? "Saving..." : "Save path"}
                      </button>
                      <button onClick={() => setTracePoints((pts) => pts.slice(0, -1))} disabled={!tracePoints.length} style={{ background: "none", border: "1px solid var(--border)", color: "var(--fairway)", borderRadius: 8, padding: "8px 12px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
                        Undo
                      </button>
                      <button onClick={() => setTracePoints([])} disabled={!tracePoints.length} style={{ background: "none", border: "1px solid var(--border)", color: "var(--fairway)", borderRadius: 8, padding: "8px 12px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
                        Clear
                      </button>
                      <button
                        onClick={() => { setTracing(false); setTracePoints(Array.isArray(selected?.clubPath) ? selected!.clubPath! : []); }}
                        style={{ background: "none", border: "none", color: "var(--faint)", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
                      >
                        Cancel
                      </button>
                      {selected?.clubPath && tracePoints.length === 0 && (
                        <button onClick={() => saveClubPath([])} style={{ background: "none", border: "none", color: "#B23A3A", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
                          Remove saved path
                        </button>
                      )}
                    </>
                  )}
                </div>
                {selectedAiEnabled && (
                  <button
                    onClick={() => { setSelectedPoseError(null); setSelectedShowPoseOverlay((v) => !v); }}
                    style={{
                      width: "100%", marginBottom: 10, background: selectedShowPoseOverlay ? "var(--gold)" : "var(--card)",
                      color: selectedShowPoseOverlay ? "var(--fairway)" : "var(--fairway)", border: "1px solid var(--border)",
                      borderRadius: 8, padding: "8px 0", fontSize: 12, fontWeight: 700,
                    }}
                  >
                    {selectedShowPoseOverlay ? "🤖 Body position: on" : "🤖 Show body position"}
                  </button>
                )}
                {selectedPoseError && (
                  <p style={{ fontSize: 11.5, color: "#B23A3A", margin: "-4px 0 10px" }}>
                    Couldn't analyze this video: {selectedPoseError}
                  </p>
                )}
                <PoseAngleBadges angles={selectedPoseAngles} />
                {selectedShowPoseOverlay && (
                  <button
                    onClick={() => {
                      selectedHeadReferenceRef.current = null;
                      selectedHipReferenceRef.current = null;
                      selectedSpineAngleReferenceRef.current = null;
                      selectedMaxShoulderWidthRef.current = null;
                      selectedMaxHipWidthRef.current = null;
                    }}
                    style={{
                      marginBottom: 10, background: "none", border: "1px solid var(--border)", color: "var(--faint)",
                      borderRadius: 8, padding: "5px 10px", fontSize: 11, fontWeight: 600,
                    }}
                  >
                    Reset reference point (pause at address, then tap this)
                  </button>
                )}
                <div style={{ display: "flex", gap: 10, marginBottom: 10 }}>
                  <button
                    onClick={() => stepFrame(-1)}
                    style={{ flex: 1, fontSize: 15, fontWeight: 700, color: "var(--fairway)", background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8, padding: "12px 16px", cursor: "pointer" }}
                  >
                    {"<"} Frame
                  </button>
                  <button
                    onClick={() => stepFrame(1)}
                    style={{ flex: 1, fontSize: 15, fontWeight: 700, color: "var(--fairway)", background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8, padding: "12px 16px", cursor: "pointer" }}
                  >
                    Frame {">"}
                  </button>
                </div>
                <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
                  {[0.25, 0.5, 1, 1.5, 2].map((speed) => (
                    <button
                      key={speed}
                      onClick={() => changeSpeed(speed)}
                      style={{
                        flex: 1, fontSize: 12.5, fontWeight: 700, borderRadius: 8, padding: "8px 6px", cursor: "pointer",
                        border: playbackSpeed === speed ? "1px solid var(--fairway)" : "1px solid var(--border)",
                        background: playbackSpeed === speed ? "var(--fairway)" : "var(--card)",
                        color: playbackSpeed === speed ? "var(--chalk)" : "var(--fairway)",
                      }}
                    >
                      {speed}x
                    </button>
                  ))}
                </div>
                <div style={{ display: "flex", gap: 14, marginBottom: 12 }}>
                  <button
                    onClick={() => downloadVideo(selected.videoUrl, `${selected.title || selected.playerName || "swing-video"}.mp4`)}
                    style={{ fontSize: 11.5, fontWeight: 700, color: "var(--fairway)", background: "none", border: "none", padding: 0, cursor: "pointer" }}
                  >
                    v Download
                  </button>
                  <button
                    onClick={deleteVideo}
                    style={{ fontSize: 11.5, fontWeight: 700, color: "#B23A3A", background: "none", border: "none", padding: 0, cursor: "pointer" }}
                  >
                    Delete
                  </button>
                </div>

                <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
                  <input
                    value={commentDraft}
                    onChange={(e) => setCommentDraft(e.target.value)}
                    placeholder="Comment at the current point in the video..."
                    style={{ flex: 1, border: "1px solid var(--border)", borderRadius: 8, padding: "8px 10px", fontFamily: "inherit", fontSize: 13 }}
                  />
                  <button
                    onClick={addComment}
                    disabled={posting || !commentDraft.trim()}
                    style={{ background: "var(--fairway)", color: "var(--chalk)", border: "none", borderRadius: 8, padding: "8px 14px", fontSize: 13, fontWeight: 700, opacity: posting ? 0.7 : 1 }}
                  >
                    Add at {videoRef.current ? formatTimestamp(videoRef.current.currentTime) : "0:00"}
                  </button>
                </div>

                <VoiceOverRecorder
                  apiBase={apiBase}
                  submissionId={selected.id}
                  existingUrl={selected.voiceNoteUrl || null}
                  onChange={(url) => setSubmissions((prev) => prev.map((x) => (x.id === selected.id ? { ...x, voiceNoteUrl: url } : x)))}
                />
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
                  <button
                    disabled={measuring !== null}
                    onClick={() => measureTempo(selected.id, selected.videoUrl)}
                    style={{ background: "var(--card)", border: "1px solid var(--border)", color: "var(--fairway)", borderRadius: 8, padding: "8px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}
                  >
                    {measuring !== null ? `Measuring... ${Math.round(measuring)}%` : selected.tempoRatio != null ? "Re-measure tempo" : "Measure tempo"}
                  </button>
                  {selected.tempoRatio != null && measuring === null && <span style={{ fontSize: 13, fontWeight: 700 }}>Tempo {selected.tempoRatio.toFixed(1)} : 1</span>}
                  {measureErr && <span style={{ fontSize: 12, color: "#B23A3A" }}>{measureErr}</span>}
                </div>
                <SwingProgress
                  items={submissions.filter((x) => x.playerId === selected.playerId).map((x) => ({ id: x.id, date: x.submittedAt, title: x.title, tempo: x.tempoRatio ?? null }))}
                  onCompare={(l, r) => setCmp({ l, r })}
                />
                {cmp && (
                  <VideoCompare
                    initialId={cmp.l}
                    initialRightId={cmp.r}
                    clips={submissions.filter((x) => x.playerId === selected.playerId).map(submissionToClip)}
                    onClose={() => setCmp(null)}
                    sketchApiBase={apiBase}
                    onAddNote={async (clipId, t, text) => {
                      const r = await fetch(`${apiBase}/videos/${clipId}/comments`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ timestampSeconds: t, text }) });
                      if (!r.ok) throw new Error("failed");
                      load();
                    }}
                  />
                )}
                {selected.comments.length > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {selected.comments.map((c) => (
                      <div
                        key={c.id}
                        onClick={() => jumpTo(c.timestampSeconds)}
                        style={{ display: "flex", gap: 8, background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8, padding: "8px 10px", cursor: "pointer" }}
                      >
                        <span className="mono" style={{ fontSize: 11, fontWeight: 700, color: "var(--gold)", flexShrink: 0 }}>
                          {formatTimestamp(c.timestampSeconds)}
                        </span>
                        <span style={{ fontSize: 13 }}>{c.text}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </main>
      {isSandboxPreview && !isNative && <FakeNativeTabBar basePath={basePath} activeKey="videos" />}
    </div>
  );
}
