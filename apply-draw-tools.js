const fs=require("fs");
const f="app/components/VideoCompare.tsx";
let s=fs.readFileSync(f,"utf8");const crlf=s.includes("\r\n");s=s.replace(/\r\n/g,"\n");
function rep(a,b,mark){ if(s.includes(mark)){console.log("skip:",mark);return;} if(!s.includes(a)){console.log("MARKER NOT FOUND:",a.slice(0,70));process.exit(1);} s=s.replace(a,b); console.log("ok:",mark); }

rep(`  | { k: "angle"; a: Pt; v: Pt; b: Pt; c: string };
type Tool = "none" | "line" | "angle" | "circle" | "pen";`,
`  | { k: "angle"; a: Pt; v: Pt; b: Pt; c: string }
  | { k: "arrow"; a: Pt; b: Pt; c: string }
  | { k: "text"; a: Pt; s: string; c: string };
type Tool = "none" | "line" | "angle" | "circle" | "pen" | "arrow" | "text" | "vline" | "hline" | "erase";

// Distance (in width units) from a tap to a shape, used by the eraser.
function segDist(p: Pt, a: Pt, b: Pt, ar: number) {
  const px = p.x, py = p.y / ar, ax = a.x, ay = a.y / ar, bx = b.x, by = b.y / ar;
  const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
function shapeDist(s: Shape, p: Pt, ar: number) {
  if (s.k === "line" || s.k === "arrow") return segDist(p, s.a, s.b, ar);
  if (s.k === "circle") return Math.abs(Math.hypot(p.x - s.a.x, (p.y - s.a.y) / ar) - s.r);
  if (s.k === "pen") { let m = 9; for (let i = 1; i < s.pts.length; i++) m = Math.min(m, segDist(p, s.pts[i - 1], s.pts[i], ar)); return m; }
  if (s.k === "angle") return Math.min(segDist(p, s.a, s.v, ar), segDist(p, s.v, s.b, ar));
  return Math.max(0, Math.hypot(p.x - s.a.x, (p.y - s.a.y) / ar) - 0.03);
}`,"{ k: \"arrow\"; a: Pt; b: Pt; c: string }");

rep(`    } else if (s.k === "angle") {
      const [x1, y1] = P(s.a), [vx, vy] = P(s.v), [x2, y2] = P(s.b);`,
`    } else if (s.k === "arrow") {
      const [x1, y1] = P(s.a), [x2, y2] = P(s.b);
      ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      const ang = Math.atan2(y2 - y1, x2 - x1), hl = Math.max(14, w / 32);
      ctx.beginPath();
      ctx.moveTo(x2, y2); ctx.lineTo(x2 - hl * Math.cos(ang - 0.45), y2 - hl * Math.sin(ang - 0.45));
      ctx.moveTo(x2, y2); ctx.lineTo(x2 - hl * Math.cos(ang + 0.45), y2 - hl * Math.sin(ang + 0.45));
      ctx.stroke();
    } else if (s.k === "text") {
      const [tx, ty] = P(s.a);
      const fs = Math.max(14, w / 26);
      ctx.font = \`700 \${fs}px sans-serif\`;
      ctx.lineWidth = 4; ctx.strokeStyle = "rgba(0,0,0,0.75)"; ctx.strokeText(s.s, tx, ty);
      ctx.fillStyle = s.c; ctx.fillText(s.s, tx, ty);
      ctx.lineWidth = lw;
    } else if (s.k === "angle") {
      const [x1, y1] = P(s.a), [vx, vy] = P(s.v), [x2, y2] = P(s.b);`,"s.k === \"arrow\") {\n      const [x1");

rep(`onCommit, ar }: {`,`onCommit, onErase, ar }: {`,"onCommit, onErase, ar");
rep(`onCommit: (s: Shape) => void; ar: number }`,`onCommit: (s: Shape) => void; onErase: (i: number) => void; ar: number }`,"onErase: (i: number) => void; ar");

rep(`    if (tool === "angle") {
      const next = [...pending, p];`,`    if (tool === "erase") {
      let best = -1, bd = 0.05;
      shapes.forEach((sh, i) => { const d = shapeDist(sh, p, ar); if (d < bd) { bd = d; best = i; } });
      if (best >= 0) onErase(best);
      return;
    }
    if (tool === "vline") { onCommit({ k: "line", a: { x: p.x, y: 0 }, b: { x: p.x, y: 1 }, c: color }); return; }
    if (tool === "hline") { onCommit({ k: "line", a: { x: 0, y: p.y }, b: { x: 1, y: p.y }, c: color }); return; }
    if (tool === "text") {
      const txt = window.prompt("Type your note");
      if (txt && txt.trim()) onCommit({ k: "text", a: p, s: txt.trim().slice(0, 60), c: color });
      return;
    }
    if (tool === "angle") {
      const next = [...pending, p];`,"tool === \"erase\"");

rep(`    if (tool === "line") setDraft({ k: "line", a: p, b: p, c: color });`,`    if (tool === "line") setDraft({ k: "line", a: p, b: p, c: color });
    else if (tool === "arrow") setDraft({ k: "arrow", a: p, b: p, c: color });`,"setDraft({ k: \"arrow\"");
rep(`    if (draft.k === "line") setDraft({ ...draft, b: p });`,`    if (draft.k === "line" || draft.k === "arrow") setDraft({ ...draft, b: p });`,"draft.k === \"arrow\") setDraft");
rep(`(draft.k === "line" && Math.hypot(`,`((draft.k === "line" || draft.k === "arrow") && Math.hypot(`,"(draft.k === \"line\" || draft.k === \"arrow\") && Math.hypot");

rep(`  function clearDrawing() {`,`  function erase(key: "L" | "R" | "O", i: number) { setShapes((m) => ({ ...m, [key]: m[key].filter((_, j) => j !== i) })); }
  function clearDrawing() {`,"function erase(key");
rep(`onCommit={(s) => commit(which, s)} />`,`onCommit={(s) => commit(which, s)} onErase={(i) => erase(which, i)} />`,"erase(which, i)");
rep(`onCommit={(s) => commit("O", s)} />`,`onCommit={(s) => commit("O", s)} onErase={(i) => erase("O", i)} />`,"erase(\"O\", i)");

rep(`[["none", "Off"], ["line", "Line"], ["angle", "Angle"], ["circle", "Circle"], ["pen", "Pen"]] as [Tool, string][]`,
`[["none", "Off"], ["line", "Line"], ["arrow", "Arrow"], ["angle", "Angle"], ["circle", "Circle"], ["pen", "Pen"], ["text", "Text"], ["vline", "| Plumb"], ["hline", "\\u2014 Level"], ["erase", "Erase"]] as [Tool, string][]`,"[\"vline\", \"| Plumb\"]");

rep(`        {tool !== "none" && tool !== "angle" && <div style={{ color: "#9FB0A6", fontSize: 12, marginTop: 6 }}>Drag on the video to draw. Pick Off to scrub again.</div>}`,
`        {(tool === "line" || tool === "arrow" || tool === "circle" || tool === "pen") && <div style={{ color: "#9FB0A6", fontSize: 12, marginTop: 6 }}>Drag on the video to draw. Pick Off to scrub again.</div>}
        {tool === "text" && <div style={{ color: "#9FB0A6", fontSize: 12, marginTop: 6 }}>Tap where the words should go, then type them.</div>}
        {(tool === "vline" || tool === "hline") && <div style={{ color: "#9FB0A6", fontSize: 12, marginTop: 6 }}>Tap once to drop a {tool === "vline" ? "straight up-and-down" : "straight side-to-side"} guide line across the whole video.</div>}
        {tool === "erase" && <div style={{ color: "#9FB0A6", fontSize: 12, marginTop: 6 }}>Tap a line, circle or word to remove just that one.</div>}`,"Tap a line, circle or word");

if(crlf)s=s.replace(/\n/g,"\r\n");fs.writeFileSync(f,s);console.log("done");

// "What's new" entry (drawing tools are for every BookMyPro business)
const cf="lib/changelog.ts";
let c=fs.readFileSync(cf,"utf8");const ccrlf=c.includes("\r\n");c=c.replace(/\r\n/g,"\n");
if(c.includes("2026-12-02-draw-tools")){console.log("skip changelog");}
else{
  const m="export const CHANGELOG: ChangeEntry[] = [\n";
  if(!c.includes(m)){console.log("CHANGELOG marker not found");process.exit(1);}
  c=c.replace(m,m+`  {
    id: "2026-12-02-draw-tools",
    date: "Dec 2, 2026",
    title: "More ways to draw on swing videos",
    text: "On the Compare screen you can now add arrows and typed notes, drop a straight up-and-down or side-to-side guide line with one tap, and erase a single mark instead of clearing everything.",
    audience: "all",
  },
`);
  if(ccrlf)c=c.replace(/\n/g,"\r\n");fs.writeFileSync(cf,c);console.log("ok changelog");
}
