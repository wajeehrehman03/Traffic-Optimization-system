// Marks data produced by the demo tools (workerId demo-feed / demo-scenario / demo-history), so simulated data is
// never mistaken for measurements from a camera.
export const isDemo = (workerId) => typeof workerId === "string" && workerId.startsWith("demo-");

export default function DemoBadge({ workerId, title = "Simulated demo data" }) {
  if (!isDemo(workerId)) return null;
  return <span title={title} className="ml-1 rounded border border-violet-400/60 px-1 text-[10px] uppercase tracking-wide text-violet-300">Demo</span>;
}
