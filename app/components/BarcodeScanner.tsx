"use client";

import { useEffect, useRef, useState } from "react";

// Camera barcode scanner. Calls onScan(code) for each code it reads (the same
// code is ignored for 2 seconds so one item isn't counted twice by accident).
export default function BarcodeScanner({ onScan }: { onScan: (code: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  useEffect(() => {
    let stop: (() => void) | null = null;
    let cancelled = false;
    let lastCode = "";
    let lastAt = 0;
    (async () => {
      try {
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        const reader = new BrowserMultiFormatReader(undefined, { delayBetweenScanAttempts: 120 });
        const controls = await reader.decodeFromConstraints(
          { video: { facingMode: { ideal: "environment" } }, audio: false },
          videoRef.current!,
          (result) => {
            if (!result) return;
            const code = result.getText().trim();
            const now = Date.now();
            if (!code || (code === lastCode && now - lastAt < 2000)) return;
            lastCode = code; lastAt = now;
            if (navigator.vibrate) navigator.vibrate(40);
            onScanRef.current(code);
          }
        );
        if (cancelled) controls.stop(); else stop = () => controls.stop();
      } catch {
        if (!cancelled) setError("The camera couldn't start. Allow camera access, or type the number in the box instead.");
      }
    })();
    return () => { cancelled = true; if (stop) stop(); };
  }, []);

  return (
    <div style={{ marginBottom: 12 }}>
      {error ? (
        <div style={{ background: "#FBEAE6", color: "#8A2E1E", borderRadius: 10, padding: 12, fontSize: 13 }}>{error}</div>
      ) : (
        <div style={{ position: "relative", borderRadius: 12, overflow: "hidden", background: "#000", maxWidth: 420 }}>
          <video ref={videoRef} muted playsInline style={{ width: "100%", display: "block", maxHeight: 280, objectFit: "cover" }} />
          <div style={{ position: "absolute", left: "10%", right: "10%", top: "50%", height: 2, background: "rgba(255,80,60,.85)" }} />
        </div>
      )}
    </div>
  );
}
