import { Fragment, useEffect } from "react";
import L from "leaflet";
import { useState } from "react";
import { CircleMarker, MapContainer, Marker, Polyline, TileLayer, Tooltip, useMap, useMapEvents } from "react-leaflet";
import "leaflet/dist/leaflet.css";

const CENTRE = [31.4850, 74.3300]; // Lahore (Johar Town to DHA)
const OFFSET = { N: [0.0006, 0], S: [-0.0006, 0], E: [0, 0.0007], W: [0, -0.0007] };
export const EMERGENCY_BLUE = "#3b82f6";

// Zooms to the markers whenever the shown set changes (e.g. an area is selected).
function FitToItems({ items }) {
  const map = useMap();
  const key = items.map((i) => i.id).join(",");
  useEffect(() => {
    if (items.length) map.fitBounds(items.map((i) => [i.lat, i.lng]), { padding: [40, 40], maxZoom: 15 });
  }, [key]);   // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

export const DETAIL_ZOOM = 15;          // camera, signal and offset incident markers only when zoomed in

// Renders its children only at or above a zoom level (keeps the city view uncluttered).
function AtZoom({ min, children }) {
  const map = useMap();
  const [zoom, setZoom] = useState(map.getZoom());
  useMapEvents({ zoomend: () => setZoom(map.getZoom()) });
  return zoom >= min ? children : null;
}

const icon = (html, size = 22) => L.divIcon({ className: "", html, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
const cameraIcon = (ok) => icon(`<div style="width:18px;height:18px;border-radius:5px;background:#0a0f1a;border:2px solid ${ok ? "#22c55e" : "#ef4444"};display:grid;place-items:center">
  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="${ok ? "#22c55e" : "#ef4444"}" stroke-width="3"><path d="M3 7h13l5 4v6H3z"/></svg></div>`, 18);
const incidentIcon = (blockage) => icon(`<div style="width:22px;height:22px;display:grid;place-items:center;filter:drop-shadow(0 0 4px #ef4444aa)">
  <svg width="22" height="22" viewBox="0 0 24 24"><path d="M12 2 23 21H1z" fill="#ef4444" stroke="#0a0f1a" stroke-width="1.5"/><text x="12" y="18" text-anchor="middle" font-size="11" font-weight="700" fill="#0a0f1a">${blockage ? "X" : "!"}</text></svg></div>`);
const signalIcon = (phase, light) => icon(`<div style="padding:1px 5px;border-radius:9px;background:#0a0f1a;border:1px solid #233047;color:#e6edf7;font:600 10px Inter,sans-serif;display:flex;gap:3px;align-items:center;white-space:nowrap">
  <span style="width:7px;height:7px;border-radius:50%;background:${light}"></span>${phase}</div>`, 30);
const emergencyIcon = () => icon(`<div style="width:22px;height:22px;border-radius:50%;background:${EMERGENCY_BLUE};box-shadow:0 0 0 6px ${EMERGENCY_BLUE}55;border:2px solid #fff"></div>`);

// PID2 - City map (DM-01, layers KAN-195). `items` come from mapModel.buildMapItems; `layers` toggles the overlays.
export default function CityMap({ items, selectedId, onSelect, layers = {}, cameras = [], incidents = [], emergencies = [], signals = {} }) {
  const at = Object.fromEntries(items.map((i) => [i.id, [i.lat, i.lng]]));
  const show = { intersections: true, ...layers };
  return (
    <MapContainer center={CENTRE} zoom={13} className="h-full w-full rounded-xl" scrollWheelZoom>
      <FitToItems items={items} />
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      {show.emergencies && emergencies.map((e) => {
        const path = (e.route || []).map((r) => at[r.intersectionId]).filter(Boolean);
        return (
          <Fragment key={e.id}>
            {path.length > 1 && (
              <Polyline positions={path} pathOptions={{ color: EMERGENCY_BLUE, weight: 6, opacity: 0.9, dashArray: e.status === "ACTIVE" ? undefined : "10 8" }}>
                <Tooltip sticky>Emergency route ({e.status === "ACTIVE" ? "corridor active" : "route confirmed"})</Tooltip>
              </Polyline>
            )}
            {at[e.intersectionId] && (
              <Marker position={at[e.intersectionId]} icon={emergencyIcon()} zIndexOffset={1000}>
                <Tooltip>{e.label || "Emergency vehicle"} · {e.status.replace("_", " ").toLowerCase()}</Tooltip>
              </Marker>
            )}
          </Fragment>
        );
      })}
      {show.intersections && items.map((i) => (
        <CircleMarker key={i.id} center={[i.lat, i.lng]} radius={i.id === selectedId ? 14 : 11}
          pathOptions={{ color: i.id === selectedId ? "#e6edf7" : "#0a0f1a", weight: 2, fillColor: i.fill, fillOpacity: 0.92 }}
          eventHandlers={{ click: () => onSelect?.(i.id) }}>
          <Tooltip>{i.name} ({i.area}): {i.label}</Tooltip>
        </CircleMarker>
      ))}
      <AtZoom min={DETAIL_ZOOM}>
      {show.signals && items.filter((i) => signals[i.id]).map((i) => (
        <Marker key={`sig-${i.id}`} position={[i.lat - 0.0005, i.lng + 0.0009]} icon={signalIcon(signals[i.id].phase, signals[i.id].light)} interactive={false} />
      ))}
      {show.cameras && cameras.filter((c) => at[c.intersectionId]).map((c) => {
        const [dl, dg] = OFFSET[c.approach] || [0, 0];
        const ok = c.status === "ACTIVE";
        return (
          <Marker key={c.id} position={[at[c.intersectionId][0] + dl, at[c.intersectionId][1] + dg]} icon={cameraIcon(ok)} eventHandlers={{ click: () => onSelect?.(c.intersectionId) }}>
            <Tooltip>{c.id} · {ok ? "online" : (c.status || "unknown").toLowerCase()}{c.demoVideo ? " · demo feed" : ""}</Tooltip>
          </Marker>
        );
      })}
      </AtZoom>
      {show.incidents && incidents.filter((a) => at[a.intersectionId]).map((a, k) => (
        <Marker key={a.id} position={[at[a.intersectionId][0] + 0.0003 + k * 0.00005, at[a.intersectionId][1] + 0.0004]}
          icon={incidentIcon(["ACCIDENT", "ROAD_BLOCKAGE", "BREAKDOWN"].includes(a.type))} eventHandlers={{ click: () => onSelect?.(a.intersectionId) }}>
          <Tooltip>{a.type.replace("_", " ").toLowerCase()} · {a.severity}{a.laneId ? ` · lane ${a.laneId}` : ""}</Tooltip>
        </Marker>
      ))}
    </MapContainer>
  );
}
