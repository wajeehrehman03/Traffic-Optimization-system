import EmergencyAlerts from "../emergency/EmergencyAlerts.jsx";
import AnomalyAlerts from "../alerts/AnomalyAlerts.jsx";

// PID5 - Alert centre: emergency vehicles (EV-02) and traffic anomaly alerts with acknowledge / resolve (AD-02).
export default function AlertsPage() {
  return (
    <div className="space-y-6">
      <section className="bg-slate-900 border border-slate-800 rounded-lg p-4 space-y-3">
        <h2 className="font-semibold">Emergency vehicles</h2>
        <EmergencyAlerts />
      </section>
      <section className="bg-slate-900 border border-slate-800 rounded-lg p-4 space-y-3">
        <h2 className="font-semibold">Traffic alerts</h2>
        <AnomalyAlerts />
      </section>
    </div>
  );
}
