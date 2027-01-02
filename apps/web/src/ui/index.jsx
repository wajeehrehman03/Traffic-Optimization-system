// Shared UI components (KAN-179 design system). Every page builds on these so spacing, borders, type and states
// stay consistent. Colours come from the tokens in index.css.
import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, Inbox, X } from "lucide-react";

const cx = (...c) => c.filter(Boolean).join(" ");

export function PageHeader({ title, subtitle, actions, icon: Icon }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="flex items-center gap-3">
        {Icon && <span className="grid size-9 place-items-center rounded-lg bg-raised text-accent"><Icon size={18} aria-hidden /></span>}
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="text-sm text-ink-muted">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, subtitle, actions, children, className, bodyClassName, as: Tag = "section", ...rest }) {
  return (
    <Tag className={cx("rounded-xl border border-line bg-panel", className)} {...rest}>
      {(title || actions) && (
        <header className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
          <div>
            {title && <h2 className="text-sm font-semibold">{title}</h2>}
            {subtitle && <p className="text-xs text-ink-faint">{subtitle}</p>}
          </div>
          {actions}
        </header>
      )}
      <div className={cx("p-4", bodyClassName)}>{children}</div>
    </Tag>
  );
}

const TONES = {
  neutral: "border-line text-ink-muted bg-raised",
  accent: "border-accent/40 text-accent bg-accent/10",
  ok: "border-ok/40 text-ok bg-ok/10",
  warn: "border-warn/40 text-warn bg-warn/10",
  high: "border-high/40 text-high bg-high/10",
  crit: "border-crit/40 text-crit bg-crit/10",
  emergency: "border-emergency/40 text-emergency bg-emergency/10",
  demo: "border-demo/40 text-demo bg-demo/10",
};

export function Badge({ tone = "neutral", children, className, dot, ...rest }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium", TONES[tone], className)} {...rest}>
      {dot && <span className="size-1.5 rounded-full bg-current" aria-hidden />}
      {children}
    </span>
  );
}

const BTN = {
  primary: "bg-accent text-canvas hover:bg-accent-strong font-semibold",
  secondary: "border border-line bg-raised text-ink hover:border-ink-faint",
  ghost: "text-ink-muted hover:bg-raised hover:text-ink",
  danger: "border border-crit/50 text-crit hover:bg-crit/10",
};

export function Button({ variant = "secondary", size = "md", icon: Icon, children, className, ...rest }) {
  const sz = size === "sm" ? "h-8 px-2.5 text-xs" : "h-9 px-3.5 text-sm";
  return (
    <button className={cx("inline-flex items-center justify-center gap-2 rounded-lg transition-colors disabled:cursor-not-allowed disabled:opacity-50", sz, BTN[variant], className)} {...rest}>
      {Icon && <Icon size={size === "sm" ? 14 : 16} aria-hidden />}
      {children}
    </button>
  );
}

const ICON_TONE = { ok: "text-ok", warn: "text-warn", high: "text-high", crit: "text-crit", emergency: "text-emergency", accent: "text-accent", neutral: "text-ink-faint" };

// KPI tile: label, value, unit, optional trend/context line and status tone.
export function Stat({ label, value, unit, hint, tone, icon: Icon, loading }) {
  return (
    <div className="rounded-xl border border-line bg-panel p-4">
      <div className="flex items-center justify-between text-xs text-ink-muted">
        <span>{label}</span>
        {Icon && <Icon size={16} className={ICON_TONE[tone] || "text-ink-faint"} aria-hidden />}
      </div>
      {loading ? <div className="skeleton mt-3 h-7 w-20" /> : (
        <p className="mt-2 text-2xl font-semibold tabular">
          {value ?? "–"}{unit && value != null && <span className="ml-1 text-sm font-normal text-ink-muted">{unit}</span>}
        </p>
      )}
      {hint && <p className="mt-1 text-xs text-ink-faint">{hint}</p>}
    </div>
  );
}

export function Skeleton({ className }) {
  return <div className={cx("skeleton", className)} aria-hidden />;
}

export function LoadingBlock({ rows = 3, label = "Loading" }) {
  return (
    <div role="status" aria-label={label} className="space-y-2">
      {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-9 w-full" />)}
    </div>
  );
}

export function EmptyState({ icon: Icon = Inbox, title, children, action }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
      <Icon size={28} className="text-ink-faint" aria-hidden />
      <p className="font-medium">{title}</p>
      {children && <p className="max-w-sm text-sm text-ink-muted">{children}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ title = "Something went wrong", children, onRetry }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-xl border border-crit/40 bg-crit/5 p-4 text-sm">
      <AlertTriangle size={18} className="mt-0.5 shrink-0 text-crit" aria-hidden />
      <div className="space-y-2">
        <p className="font-medium text-ink">{title}</p>
        {children && <p className="text-ink-muted">{children}</p>}
        {onRetry && <Button size="sm" onClick={onRetry}>Retry</Button>}
      </div>
    </div>
  );
}

// Table shell with consistent header, row hover and horizontal scroll on small screens.
export function Table({ label, head, children, className }) {
  return (
    <div className={cx("overflow-x-auto rounded-xl border border-line", className)}>
      <table aria-label={label} className="w-full text-left text-sm">
        <thead className="bg-raised text-xs uppercase tracking-wide text-ink-faint">
          <tr>{head.map((h) => <th key={h} scope="col" className="px-3 py-2 font-medium">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-line [&>tr:hover]:bg-raised/60">{children}</tbody>
      </table>
    </div>
  );
}

export const inputClass = "h-9 rounded-lg border border-line bg-raised px-3 text-sm text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none";

export function Field({ label, hint, children }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-ink-muted">{label}</span>
      {children}
      {hint && <span className="block text-xs text-ink-faint">{hint}</span>}
    </label>
  );
}

// Toast notifications: useToast().push({ tone, text }) from anywhere under <ToastProvider>.
const ToastContext = createContext({ push: () => {} });
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const seq = useRef(0);
  const dismiss = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const push = useCallback(({ tone = "info", text, ttl = 5000 }) => {
    const id = ++seq.current;
    setToasts((t) => [...t.slice(-3), { id, tone, text }]);
    if (ttl) setTimeout(() => dismiss(id), ttl);
  }, [dismiss]);
  const value = useMemo(() => ({ push }), [push]);
  const ICON = { ok: CheckCircle2, error: AlertTriangle, info: Info };
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed bottom-4 right-4 z-[1000] flex w-80 flex-col gap-2">
        {toasts.map((t) => {
          const Icon = ICON[t.tone] || Info;
          return (
            <div key={t.id} role="status" className="pointer-events-auto flex items-start gap-2 rounded-lg border border-line bg-panel p-3 text-sm shadow-lg shadow-black/30">
              <Icon size={16} className={cx("mt-0.5 shrink-0", t.tone === "error" ? "text-crit" : t.tone === "ok" ? "text-ok" : "text-accent")} aria-hidden />
              <p className="flex-1">{t.text}</p>
              <button onClick={() => dismiss(t.id)} aria-label="Dismiss notification" className="text-ink-faint hover:text-ink"><X size={14} /></button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

// Density 0..1 -> traffic level shared by map, cards, badges and charts.
export function trafficLevel(density) {
  if (density == null) return { key: "none", label: "No data", tone: "neutral" };
  if (density < 0.35) return { key: "normal", label: "Normal", tone: "ok" };
  if (density < 0.6) return { key: "moderate", label: "Moderate", tone: "warn" };
  if (density < 0.8) return { key: "heavy", label: "Heavy", tone: "high" };
  return { key: "severe", label: "Severe", tone: "crit" };
}
