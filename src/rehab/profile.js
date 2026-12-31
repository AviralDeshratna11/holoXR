// The therapist's settings for one patient. Stored only on this PC, under a code, never a name.
export const DEFAULT_PROFILE = Object.freeze({
  id: 'Guest',        // a code such as P-014; keep names and dates of birth out of it
  side: 'none',       // the weaker side: 'none', 'left' or 'right'; targets favour it
  reach: 0.45,        // the longest step that is comfortable, in metres
  pace: 0.5,          // 0 slowest .. 1 fastest; scales game speed and time limits
  minutes: 8,         // length of a session, in active minutes
  level: 3,           // starting difficulty 1..10; it then follows the patient
  jumps: false,       // jumping tasks; off unless the therapist allows them
  backward: false,    // stepping backwards; off unless the therapist allows it
  hold: 4,            // seconds of quiet standing in a balance task
  restEvery: 3,       // minutes of play between rests; 0 for none
  restFor: 30,        // seconds of rest
});

const num = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d);

// Any stored or typed profile, made safe to use.
export function cleanProfile(p = {}) {
  const d = DEFAULT_PROFILE;
  return {
    id: String(p.id ?? d.id).replace(/[^\w .-]/g, '').trim().slice(0, 24) || d.id,
    side: ['none', 'left', 'right'].includes(p.side) ? p.side : d.side,
    reach: num(p.reach, 0.2, 0.8, d.reach),
    pace: num(p.pace, 0, 1, d.pace),
    minutes: Math.round(num(p.minutes, 1, 45, d.minutes)),
    level: Math.round(num(p.level, 1, 10, d.level)),
    jumps: !!(p.jumps ?? d.jumps),
    backward: !!(p.backward ?? d.backward),
    hold: num(p.hold, 2, 20, d.hold),
    restEvery: num(p.restEvery, 0, 15, d.restEvery),
    restFor: Math.round(num(p.restFor, 10, 120, d.restFor)),
  };
}

// Speed multiplier from pace: 0.6x slowest .. 1.4x fastest.
export const paceScale = (profile) => 0.6 + 0.8 * profile.pace;
