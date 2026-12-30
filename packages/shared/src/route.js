// Emergency route validation and phase derivation (Algorithm 12), shared by the API and the dashboard dialog.
// intersections: { [id]: { links: [{ to, lengthM, phase }] } } - `phase` is the green needed at this junction to
// drive towards `to`. The last junction keeps the phase of the movement that entered it (straight through).

const APPROACH_PHASE = { N: "NS", S: "NS", E: "EW", W: "EW" };

export function linkBetween(intersections, from, to) {
  return intersections[from]?.links?.find((l) => l.to === to) || null;
}

export function validateRoute(route, intersections, { start, approach } = {}) {
  if (!Array.isArray(route) || route.length < 1 || route.length > 10) return { ok: false, error: "invalid_route_length" };
  if (new Set(route).size !== route.length) return { ok: false, error: "route_repeats_junction" };
  if (route.some((id) => !intersections[id])) return { ok: false, error: "unknown_intersection" };
  if (start && route[0] !== start) return { ok: false, error: "route_must_start_at_detection" };
  const phases = [];
  for (let i = 0; i < route.length - 1; i += 1) {
    const link = linkBetween(intersections, route[i], route[i + 1]);
    if (!link) return { ok: false, error: "junctions_not_linked", at: [route[i], route[i + 1]] };
    phases.push(link.phase);
  }
  phases.push(route.length > 1 ? phases[phases.length - 1] : APPROACH_PHASE[approach] || "NS");
  return { ok: true, route: route.map((intersectionId, i) => ({ intersectionId, phase: phases[i] })) };
}
