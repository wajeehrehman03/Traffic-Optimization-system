import EmergencyAlerts from "../emergency/EmergencyAlerts.jsx";

// PID5 - Alert centre: emergency vehicles (EV-02). Traffic anomaly alerts are added with AD-02.
export default function AlertsPage() {
  return (
    <div className="space-y-6">
      <section className="bg-slate-900 border border-slate-800 rounded-lg p-4 space-y-3">
        <h2 className="font-semibold">Emergency vehicles</h2>
        <EmergencyAlerts />
      </section>
    </div>
  );
}
