import { useEffect, useState } from "react";
import { Camera as CameraIcon } from "lucide-react";
import { PageHeader } from "../ui/index.jsx";
import { byId, watch } from "../data.js";
import { apiFetch } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";

const STATUS_STYLE = {
  ACTIVE: "text-ok", PENDING: "text-warn", OFFLINE: "text-crit", UNCALIBRATED: "text-accent",
};

function useCollection(model) {
  const [docs, setDocs] = useState([]);
  useEffect(() => watch(model, { sort: byId }, setDocs), [model]);
  return docs;
}

// PID7 - Camera registration (VD-01). Cameras start PENDING; the worker reports ACTIVE after the RTSP handshake.
export function CamerasView({ cameras, intersections, onRegister }) {
  const [form, setForm] = useState({ intersectionId: "", approach: "N", rtspUrl: "" });
  const [message, setMessage] = useState(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setMessage(null);
    try {
      const cam = await onRegister(form);
      setMessage({ ok: true, text: `Registered ${cam.id} (PENDING)${cam.credentialsStripped ? ". Credentials were removed; keep them on the worker." : ""}` });
      setForm({ ...form, rtspUrl: "" });
    } catch (err) {
      const text = { invalid_rtsp: "Invalid RTSP address", camera_exists: "A camera is already registered for this approach",
        intersection_not_found: "Unknown intersection" }[err.code] || "Registration failed";
      setMessage({ ok: false, text });
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
      <form onSubmit={submit} className="bg-panel border border-line rounded-lg p-4 space-y-3 h-fit">
        <h2 className="font-semibold">Register camera</h2>
        <label className="block text-sm">Intersection
          <select required value={form.intersectionId} onChange={set("intersectionId")}
            className="mt-1 w-full rounded-lg bg-raised border border-line px-2 py-1.5">
            <option value="">Select...</option>
            {intersections.map((i) => <option key={i.id} value={i.id}>{i.id} - {i.name}</option>)}
          </select>
        </label>
        <label className="block text-sm">Approach
          <select value={form.approach} onChange={set("approach")}
            className="mt-1 w-full rounded-lg bg-raised border border-line px-2 py-1.5">
            {["N", "E", "S", "W"].map((a) => <option key={a}>{a}</option>)}
          </select>
        </label>
        <label className="block text-sm">RTSP address
          <input required value={form.rtspUrl} onChange={set("rtspUrl")} placeholder="rtsp://host/stream1"
            className="mt-1 w-full rounded-lg bg-raised border border-line px-2 py-1.5" />
        </label>
        {message && <p role={message.ok ? "status" : "alert"} className={`text-sm ${message.ok ? "text-ok" : "text-crit"}`}>{message.text}</p>}
        <button className="w-full rounded-lg bg-accent text-canvas hover:bg-accent-strong py-1.5 font-medium">Save</button>
      </form>
      <section className="bg-panel border border-line rounded-lg p-4">
        <h2 className="font-semibold mb-3">Cameras ({cameras.length})</h2>
        <table className="w-full text-sm">
          <thead className="text-left text-ink-muted"><tr><th>ID</th><th>Intersection</th><th>Address</th><th>Status</th><th>Calibration</th></tr></thead>
          <tbody>
            {cameras.map((c) => (
              <tr key={c.id} className="border-t border-line">
                <td className="py-1.5">{c.id}</td><td>{c.intersectionId} {c.approach}</td><td className="text-ink-muted">{c.rtspHost}</td>
                <td className={STATUS_STYLE[c.status] || ""}>{c.status}</td><td className="text-ink-muted">{c.calibration?.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

export default function CamerasPage() {
  const { getToken } = useAuth();
  const cameras = useCollection("Camera");
  const intersections = useCollection("Intersection");
  const register = async (body) => apiFetch("/admin/cameras", { method: "POST", token: await getToken(), body });
  return (
    <div className="space-y-5">
      <PageHeader icon={CameraIcon} title="Cameras" subtitle="Register cameras and see their calibration and status (VD-01)" />
      <CamerasView cameras={cameras} intersections={intersections} onRegister={register} />
    </div>
  );
}
