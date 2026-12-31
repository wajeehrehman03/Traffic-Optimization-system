// <option>s for an intersection <select>, grouped by area (demo city: Johar Town, Gulberg, Model Town, DHA).
export default function IntersectionOptions({ intersections }) {
  const areas = [...new Set(intersections.map((i) => i.area || "Other"))].sort();
  const option = (i) => <option key={i.id} value={i.id}>{i.id} - {i.name}</option>;
  if (areas.length < 2) return intersections.map(option);
  return areas.map((a) => (
    <optgroup key={a} label={a}>{intersections.filter((i) => (i.area || "Other") === a).map(option)}</optgroup>
  ));
}
