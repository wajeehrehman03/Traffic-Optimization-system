import { useState } from "react";
import { BrainCircuit, FlaskConical, Gauge, Info, Timer } from "lucide-react";
import validation from "../model/validation.json";
import { Badge, Card, PageHeader, Table } from "../ui/index.jsx";

const CLASSES = ["car", "motorcycle", "bus", "truck"];
const LABEL = { car: "Car", motorcycle: "Motorcycle", bus: "Bus", truck: "Truck", missed: "Missed (FN)" };
const pct = (x) => (x == null ? "–" : `${(x * 100).toFixed(1)}%`);

// Per-class metric bars (precision / recall / F1 / AP50) for one model.
function MetricBars({ model }) {
  const rows = [["precision", "Precision", "#22b8e6"], ["recall", "Recall", "#a78bfa"], ["f1", "F1", "#22c55e"], ["ap50", "AP50", "#f97316"]];
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {CLASSES.map((c) => (
        <div key={c} className="rounded-lg border border-line bg-raised/40 p-3">
          <p className="mb-2 text-sm font-medium">{LABEL[c]} <span className="text-xs font-normal text-ink-faint">· {model.classes[c].instances.toLocaleString()} objects</span></p>
          {rows.map(([k, label, colour]) => (
            <div key={k} className="mb-1.5 flex items-center gap-2 text-xs">
              <span className="w-16 text-ink-muted">{label}</span>
              <div className="h-2 flex-1 rounded-full bg-raised"><div className="h-2 rounded-full" style={{ width: `${model.classes[c][k] * 100}%`, background: colour }} /></div>
              <span className="w-12 text-right tabular">{pct(model.classes[c][k])}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

// Confusion matrix of the deployed model: rows = ground truth, columns = predicted class or missed.
export function ConfusionMatrix({ confusion }) {
  const cols = [...CLASSES, "missed"];
  const max = Math.max(...CLASSES.flatMap((r) => cols.map((c) => confusion[r]?.[c] || 0)));
  return (
    <div className="overflow-x-auto">
      <table aria-label="Confusion matrix" className="text-xs">
        <thead>
          <tr><th className="p-2 text-left text-ink-faint">Ground truth ↓ / Predicted →</th>{cols.map((c) => <th key={c} className="p-2 font-medium text-ink-muted">{LABEL[c]}</th>)}</tr>
        </thead>
        <tbody>
          {CLASSES.map((r) => (
            <tr key={r}>
              <th scope="row" className="p-2 text-left font-medium text-ink-muted">{LABEL[r]}</th>
              {cols.map((c) => {
                const v = confusion[r]?.[c] || 0;
                const diag = r === c;
                const alpha = max ? 0.12 + 0.75 * (v / max) : 0;
                return (
                  <td key={c} className="p-0.5">
                    <div className="grid h-11 w-20 place-items-center rounded tabular"
                      style={{ background: v ? (diag ? `rgba(34,197,94,${alpha})` : `rgba(239,68,68,${alpha})`) : "transparent", border: "1px solid #233047" }}>{v.toLocaleString()}</div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Model performance (KAN-185, VD-02): measured validation results only, clearly separated from live inference
// statistics (camera monitoring) and simulated demo data (Demo Mode).
export default function ModelPerformancePage() {
  const [which, setWhich] = useState(0);
  const m = validation.models[which];
  const overallP = CLASSES.reduce((a, c) => a + m.classes[c].precision * m.classes[c].instances, 0) / CLASSES.reduce((a, c) => a + m.classes[c].instances, 0);
  const overallR = CLASSES.reduce((a, c) => a + m.classes[c].recall * m.classes[c].instances, 0) / CLASSES.reduce((a, c) => a + m.classes[c].instances, 0);
  const meetsTarget = m.mAP50 >= validation.target.mAP50;

  return (
    <div className="space-y-5">
      <PageHeader icon={BrainCircuit} title="Model performance" subtitle={`Measured on ${validation.dataset} · ${validation.measuredOn}`} />

      <div className="grid gap-3 md:grid-cols-3" aria-label="Kinds of figures in the dashboard">
        {[[Gauge, "Validation results (this page)", "Measured once against human labels: precision, recall, F1, AP50, confusion matrix."],
          [Timer, "Live inference measurements", "Camera monitoring: boxes, confidence and timing the model produced on each clip - no accuracy claim."],
          [FlaskConical, "Simulated demo statistics", "Demo Mode traffic, labelled demo-sim, used to exercise the system without cameras."]].map(([Icon, t, d]) => (
          <div key={t} className="flex gap-3 rounded-xl border border-line bg-panel p-4"><Icon size={18} className="mt-0.5 shrink-0 text-accent" aria-hidden /><div><p className="text-sm font-medium">{t}</p><p className="text-xs text-ink-muted">{d}</p></div></div>
        ))}
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Model">
        {validation.models.map((x, i) => (
          <button key={x.model} onClick={() => setWhich(i)} aria-pressed={which === i}
            className={`rounded-lg border px-3 py-2 text-left text-sm ${which === i ? "border-accent bg-accent/10" : "border-line hover:border-ink-faint"}`}>
            <span className="font-medium">{x.model}</span><span className="block text-xs text-ink-faint">{x.role}</span>
          </button>
        ))}
      </div>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" aria-label="Overall metrics">
        {[["mAP50", m.mAP50.toFixed(3), meetsTarget ? "ok" : "high", `target ${validation.target.mAP50} - ${meetsTarget ? "met" : "not met"}`],
          ["mAP50-95", "Not measured", "neutral", "evaluation computed AP at IoU 0.5 only"],
          ["Precision (weighted)", pct(overallP), null, "by objects per class"],
          ["Recall (weighted)", pct(overallR), null, "by objects per class"],
          ["Test images", m.images.toLocaleString(), null, `IoU ${m.iou} matching`]].map(([label, v, tone, hint]) => (
          <div key={label} className="rounded-xl border border-line bg-panel p-4">
            <p className="text-xs text-ink-muted">{label}</p>
            <p className="mt-2 text-2xl font-semibold tabular">{v}</p>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-faint">{tone && <Badge tone={tone} dot>{tone === "ok" ? "Met" : tone === "high" ? "Below target" : "n/a"}</Badge>}{hint}</p>
          </div>
        ))}
      </section>

      <Card title="Class-wise performance" subtitle={`${m.model} · ${m.runtime}`}><MetricBars model={m} /></Card>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Confusion matrix" subtitle="YOLOE-11S (deployed), test split - green = correct class, red = confused or missed">
          {validation.models[0].confusion ? <ConfusionMatrix confusion={validation.models[0].confusion} /> : null}
          <p className="mt-3 text-xs text-ink-faint">Cars and trucks are mostly missed rather than confused; truck -&gt; car is the main confusion. The 11L run on the T4 reported per-class metrics only.</p>
        </Card>
        <Card title="Detection counts" subtitle="YOLOE-11S (deployed): true positives, false positives and false negatives">
          <Table label="Detection counts" head={["Class", "TP", "FP", "FN", "Threshold"]}>
            {CLASSES.map((c) => {
              const x = validation.models[0].classes[c];
              return <tr key={c}><td className="px-3 py-2">{LABEL[c]}</td><td className="px-3 py-2 tabular">{x.tp.toLocaleString()}</td><td className="px-3 py-2 tabular">{x.fp.toLocaleString()}</td><td className="px-3 py-2 tabular">{x.fn.toLocaleString()}</td><td className="px-3 py-2 tabular">{x.threshold}</td></tr>;
            })}
          </Table>
          <p className="mt-3 flex items-start gap-2 text-xs text-ink-faint"><Info size={14} className="mt-0.5 shrink-0" aria-hidden />Accuracy (TN-based) is not meaningful for object detection; precision, recall, F1 and AP are reported instead. Auto rickshaws are not evaluated: no free human-labelled data exists.</p>
        </Card>
      </div>

      <Card title="Processing speed" subtitle="Measured benchmarks">
        <Table label="Processing speed" head={["Model", "Setting", "Measured", "Source"]}>
          {validation.speed.map((s) => <tr key={s.setting}><td className="px-3 py-2">{s.model}</td><td className="px-3 py-2 text-ink-muted">{s.setting}</td><td className="px-3 py-2 tabular">{s.value}</td><td className="px-3 py-2"><Badge>{s.source}</Badge></td></tr>)}
        </Table>
      </Card>
      <p className="text-xs text-ink-faint">Source: {validation.source}. Pretrained YOLOE with text prompts; no training or fine-tuning.</p>
    </div>
  );
}
