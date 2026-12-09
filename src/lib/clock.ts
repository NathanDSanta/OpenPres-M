/**
 * The server's clock as seen from this device (videos and timers follow the server's clock).
 *
 * Each answer that carries the server's time gives an estimate of the difference between
 * the clocks, wrong by up to half the round trip. Taking every estimate as it came made
 * the offset jump whenever an answer was slow (the server busy for a moment, Wi-Fi), and
 * playing videos sped up, slowed down or jumped to follow it. Only the estimates from the
 * quickest round trips of the last few minutes are used now, so the offset stays put.
 */

interface Sample {
  offset: number;
  rtt: number;
  at: number;
}

const samples: Sample[] = [];
/** How long an estimate is kept (clocks drift apart a little over time). */
const KEEP_MS = 5 * 60_000;
let current: number | null = null;

/** Adds an estimate from an answer: the server's time in it, when it was asked and when it came. */
export function addClockSample(serverNow: number, sentAt: number, receivedAt: number): number {
  const rtt = Math.max(0, receivedAt - sentAt);
  samples.push({ offset: serverNow - (sentAt + receivedAt) / 2, rtt, at: receivedAt });
  while (samples.length > 0 && (receivedAt - samples[0].at > KEEP_MS || samples.length > 64)) samples.shift();
  const best = samples.reduce((a, b) => (b.rtt < a.rtt ? b : a));
  // Small changes are left alone: each one moves every playing video.
  if (current === null || Math.abs(best.offset - current) > 8) current = best.offset;
  return current;
}

/** Server clock minus this device's clock, in ms (0 until an answer came). */
export function clockOffset(): number {
  return current ?? 0;
}
