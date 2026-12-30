import { useEffect, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "../firebase.js";
import { apiFetch } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";

const ERRORS = {
  not_integers: "Enter whole seconds.",
  out_of_bounds: "Green time must be between 5 and 180 seconds.",
  min_not_below_max: "Minimum green must be less than maximum green.",
};

function LimitsRow({ intersection, onSave }) {
  const [min, setMin] = useState(String(intersection.minGreenSec ?? 10));
  const [max, setMax] = useState(String(intersection.maxGreenSec ?? 60));
  const [msg, setMsg] = useState(null);

  async function save(e) {
    e.preventDefault();
    setMsg(null);
    try {
      await onSave(intersection.id, { minGreenSec: Number(min), maxGreenSec: Number(max) });
      setMsg({ ok: true, text: "Saved. The controller applies it from the next green." });
    } catch (err) {
      setMsg({ ok: false, text: ERRORS[err.code] || "Could not save." });
    }
  }

  return (
    <form onSubmit={save} className="grid grid-cols-[1fr_6rem_6rem_5rem] items-center gap-3 border-t border-slate-800 py-2" aria-label={`Limits for ${intersection.id}`}>
      <span className="text-sm">{intersection.name} <span className="text-slate-500">{intersection.id}</span></span>
      <label className="text-xs text-slate-400">Min (s)
        <input type="number" value={min} onChange={(e) => setMin(e.target.value)} className="mt-0.5 w-full rounded bg-slate-800 border border-slate-700 px-2 py-1 text-sm text-slate-100" />
      </label>
      <label className="text-xs text-slate-400">Max (s)
        <input type="number" value={max} onChange={(e) => setMax(e.target.value)} className="mt-0.5 w-full rounded bg-slate-800 border border-slate-700 px-2 py-1 text-sm text-slate-100" />
      </label>
      <button className="rounded-md bg-sky-600 hover:bg-sky-500 py-1 text-sm">Save</button>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`col-span-4 text-xs ${msg.ok ? "text-green-400" : "text-red-400"}`}>{msg.text}</p>}
    </form>
  );
}

// SC-03: minimum / maximum green time per intersection (ADMIN).
export function GreenLimitsView({ intersections, onSave }) {
  return (
    <section className="bg-slate-900 border border-slate-800 rounded-lg p-4 max-w-3xl">
      <h2 className="font-semibold">Green-time limits</h2>
      <p className="text-sm text-slate-400 mb-3">The signal controller keeps every green within these limits; clearance (3 s yellow, 2 s all-red) is added on top.</p>
      {intersections.map((i) => <LimitsRow key={i.id} intersection={i} onSave={onSave} />)}
    </section>
  );
}

export default function GreenLimitsPage() {
  const { getToken } = useAuth();
  const [intersections, setIntersections] = useState([]);
  useEffect(() => onSnapshot(collection(db, "intersections"), (s) => setIntersections(s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.id.localeCompare(b.id)))), []);
  const save = async (id, body) => apiFetch(`/admin/intersections/${id}/green-limits`, { method: "PATCH", token: await getToken(), body });
  return <GreenLimitsView intersections={intersections} onSave={save} />;
}
