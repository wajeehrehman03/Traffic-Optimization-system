import { useEffect } from "react";
import { CircleMarker, MapContainer, TileLayer, Tooltip, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";

const CENTRE = [31.4850, 74.3300]; // Lahore (Johar Town to DHA)

// Zooms to the markers whenever the shown set changes (e.g. an area is selected).
function FitToItems({ items }) {
  const map = useMap();
  const key = items.map((i) => i.id).join(",");
  useEffect(() => {
    if (items.length) map.fitBounds(items.map((i) => [i.lat, i.lng]), { padding: [40, 40], maxZoom: 15 });
  }, [key]);   // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

// PID2 - City map (DM-01). `items` come from mapModel.buildMapItems.
export default function CityMap({ items, selectedId, onSelect }) {
  return (
    <MapContainer center={CENTRE} zoom={13} className="h-full w-full rounded-lg" scrollWheelZoom>
      <FitToItems items={items} />
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      {items.map((i) => (
        <CircleMarker key={i.id} center={[i.lat, i.lng]} radius={i.id === selectedId ? 14 : 11}
          pathOptions={{ color: "#0f172a", weight: 2, fillColor: i.fill, fillOpacity: 0.9 }}
          eventHandlers={{ click: () => onSelect?.(i.id) }}>
          <Tooltip>{i.name} ({i.area}): {i.label}</Tooltip>
        </CircleMarker>
      ))}
    </MapContainer>
  );
}
