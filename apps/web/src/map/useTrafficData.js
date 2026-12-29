import { useEffect, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "../firebase.js";

// Live intersections and their current traffic state (Firestore listeners; one read per changed document).
export function useTrafficData() {
  const [intersections, setIntersections] = useState([]);
  const [states, setStates] = useState({});
  const [error, setError] = useState(null);

  useEffect(() => {
    const fail = (err) => setError(err.code || "unknown");
    const unsubI = onSnapshot(collection(db, "intersections"), (snap) => {
      setIntersections(snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((i) => i.active !== false));
    }, fail);
    const unsubS = onSnapshot(collection(db, "currentTrafficState"), (snap) => {
      setStates(Object.fromEntries(snap.docs.map((d) => [d.id, d.data()])));
    }, fail);
    return () => { unsubI(); unsubS(); };
  }, []);

  return { intersections, states, error };
}
