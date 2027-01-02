import { useEffect, useState } from "react";
import { watch } from "../data.js";

// Live intersections and their current traffic state (Amplify Data subscriptions).
export function useTrafficData() {
  const [intersections, setIntersections] = useState([]);
  const [states, setStates] = useState({});
  const [error, setError] = useState(null);

  useEffect(() => {
    const fail = (code) => setError(code);
    const unsubI = watch("Intersection", {}, (rows) => setIntersections(rows.filter((i) => i.active !== false)), fail);
    // updatedAt (set by AppSync on every write) drives the "no recent data" check on the map.
    const unsubS = watch("TrafficState", {}, (rows) => setStates(Object.fromEntries(rows.map((s) => [s.id,
      { ...s, updatedAt: s.updatedAt ? Date.parse(s.updatedAt) : null }]))), fail);
    return () => { unsubI(); unsubS(); };
  }, []);

  return { intersections, states, error };
}
