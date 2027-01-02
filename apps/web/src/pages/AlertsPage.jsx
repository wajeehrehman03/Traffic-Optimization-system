import { Bell } from "lucide-react";
import EmergencyAlerts from "../emergency/EmergencyAlerts.jsx";
import AnomalyAlerts from "../alerts/AnomalyAlerts.jsx";
import EmergencyHistory from "../emergency/EmergencyHistory.jsx";
import { Card, PageHeader } from "../ui/index.jsx";

// PID5 - Alert centre: emergency vehicles (EV-02) and incident management for traffic anomalies (AD-02, KAN-192).
export default function AlertsPage() {
  return (
    <div className="space-y-5">
      <PageHeader icon={Bell} title="Alerts and incidents" subtitle="Emergency vehicles awaiting a route and open traffic incidents, updated live" />
      <Card title="Emergency vehicles" subtitle="Confirm the route to start the green corridor">
        <EmergencyAlerts />
      </Card>
      <Card title="Emergency history" subtitle="Completed, rejected and cancelled emergency events, newest first">
        <EmergencyHistory />
      </Card>
      <Card title="Traffic incidents" subtitle="Select an incident for its details, evidence and history">
        <AnomalyAlerts />
      </Card>
    </div>
  );
}
