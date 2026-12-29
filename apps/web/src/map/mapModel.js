// Pure helpers that turn Firestore documents into map markers (kept separate from Leaflet so they are testable).

export function buildMapItems(intersections, states) {
  return intersections
    .filter((i) => i.location)
    .map((i) => {
      const s = states[i.id];
      return {
        id: i.id,
        name: i.name,
        lat: i.location.lat,
        lng: i.location.lng,
        density: typeof s?.density === "number" ? s.density : null,
        fill: "#38bdf8",
        label: s ? "live" : "no data",
      };
    });
}
