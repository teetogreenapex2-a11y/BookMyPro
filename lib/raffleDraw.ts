// Pure helpers for the live, phase-by-phase raffle draw (no database here, so
// it is easy to test). Prizes are drawn from the LAST tier up to the first:
// with the default tiers that is 4th (6 winners), 3rd (2), 2nd (1), then the
// Grand Prize (1) last, with the drum roll.
export type DrawTier = { label: string; count: number; prize: string; rest?: boolean };

// Prize tiers in the order they are drawn (bottom prize first, Grand Prize last).
export function phaseOrder(tiers: DrawTier[]) {
  return tiers
    .map((t, i) => ({ t, i }))
    .filter((x) => !x.t.rest && x.t.count > 0)
    .sort((a, b) => b.i - a.i);
}

// The next phase still to draw, or null when every prize has been drawn.
// `assigned` is the winnerTier of every paid space (null = no prize yet).
export function nextPhase(tiers: DrawTier[], assigned: (number | null)[]) {
  const order = phaseOrder(tiers);
  for (let n = 0; n < order.length; n++) {
    const { t, i } = order[n];
    const have = assigned.filter((a) => a === i).length;
    if (have < t.count) return { tierIndex: i, need: t.count - have, last: n === order.length - 1 };
  }
  return null;
}

// Fisher-Yates shuffle using the supplied integer source (crypto.randomInt on the server).
export function shuffle<T>(items: T[], randomInt: (max: number) => number): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
