// Swing positions (P1-P10) for the Compare screen.
//
// Four of them can be found automatically from how high the hands are over time:
//   P1  address  - hands low and still, just before the takeaway
//   P4  top      - hands at their highest point of the backswing
//   P7  impact   - hands back at their lowest point on the way down
//   P10 finish   - hands at their highest point after impact
// The other six (P2, P3, P5, P6, P8, P9) depend on where the club shaft points, which the
// body-pose model cannot see, so those are tapped in by hand.

export type PKey = "P1" | "P2" | "P3" | "P4" | "P5" | "P6" | "P7" | "P8" | "P9" | "P10";
export const P_ALL: PKey[] = ["P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8", "P9", "P10"];
export const P_MAIN: PKey[] = ["P1", "P4", "P7", "P10"];
export const P_MORE: PKey[] = ["P2", "P3", "P5", "P6", "P8", "P9"];
export const P_NAMES: Record<PKey, string> = {
  P1: "Address", P2: "Takeaway", P3: "Backswing", P4: "Top", P5: "Downswing",
  P6: "Delivery", P7: "Impact", P8: "Release", P9: "Follow-through", P10: "Finish",
};

export type PositionTimes = Partial<Record<PKey, number>>;

function smooth(a: number[]): number[] {
  return a.map((_, i) => {
    let s = 0, n = 0;
    for (let j = i - 1; j <= i + 1; j++) if (j >= 0 && j < a.length) { s += a[j]; n++; }
    return s / n;
  });
}

function fillGaps(a: (number | null)[]): number[] | null {
  const idx = a.map((v, i) => (v == null || !isFinite(v) ? -1 : i)).filter((i) => i >= 0);
  if (idx.length < 8) return null;
  const out: number[] = new Array(a.length);
  for (let i = 0; i < a.length; i++) {
    if (a[i] != null && isFinite(a[i] as number)) { out[i] = a[i] as number; continue; }
    let lo = -1, hi = -1;
    for (const k of idx) { if (k < i) lo = k; else { hi = k; break; } }
    if (lo < 0) out[i] = a[hi] as number;
    else if (hi < 0) out[i] = a[lo] as number;
    else out[i] = (a[lo] as number) + ((a[hi] as number) - (a[lo] as number)) * ((i - lo) / (hi - lo));
  }
  return out;
}

// times: seconds for each sample. handY: hand height in the picture (down is bigger), already divided by
// the person's torso length so it does not depend on how close the camera is. null = person not seen.
export function findSwingPositions(times: number[], handY: (number | null)[]): PositionTimes | null {
  const filled = fillGaps(handY);
  if (!filled || filled.length !== times.length) return null;
  const y = smooth(filled);
  const n = y.length;
  const head = Math.min(5, n);
  const base = [...y.slice(0, head)].sort((a, b) => a - b)[Math.floor(head / 2)];

  // takeaway: hands have risen a little from address
  let start = -1;
  for (let i = 0; i < n; i++) if (base - y[i] > 0.1) { start = i; break; }
  if (start < 1) return null;
  let a = start - 1;
  while (a > 0 && base - y[a] > 0.03) a--;

  // top: highest point before the hands drop back down
  let top = start, minY = y[start];
  for (let i = start; i < n; i++) {
    if (y[i] < minY) { minY = y[i]; top = i; }
    else if (y[i] - minY > 0.25 * Math.max(0.2, base - minY)) break;
  }
  if (top <= a + 1 || base - minY < 0.25) return null;

  // impact: lowest point of the downswing, before the hands climb into the finish
  let imp = top, maxY = y[top];
  for (let i = top; i < n; i++) {
    if (y[i] > maxY) { maxY = y[i]; imp = i; }
    else if (maxY - y[i] > 0.25 * Math.max(0.2, maxY - y[top]) && maxY - y[top] > 0.15) break;
  }
  if (imp <= top + 1) return null;

  // finish: highest point after impact
  let fin = imp, finY = y[imp];
  for (let i = imp; i < n; i++) if (y[i] <= finY) { finY = y[i]; fin = i; }
  const r = (i: number) => Math.round(times[i] * 100) / 100;
  const out: PositionTimes = { P1: r(a), P4: r(top), P7: r(imp) };
  if (fin > imp + 1) out.P10 = r(fin);
  return out;
}
