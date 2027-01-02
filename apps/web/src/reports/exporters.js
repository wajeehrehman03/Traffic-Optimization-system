// Client-side exports for the hourly report (HR-01): PNG from the chart SVG, CSV from the API.

export function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Rasterises the SVG at 2x for a sharp PNG.
export function svgToPng(svg, scale = 2) {
  const xml = new XMLSerializer().serializeToString(svg);
  const { width, height } = svg.viewBox.baseVal;
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = width * scale;
      canvas.height = height * scale;
      const ctx = canvas.getContext("2d");
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0);
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("png_failed"))), "image/png");
    };
    img.onerror = () => reject(new Error("png_failed"));
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
  });
}

const PKT_MS = 5 * 3_600_000;
const HOUR = 3_600_000;
export const PRESETS = [["today", "Today"], ["yesterday", "Yesterday"], ["7d", "Last 7 days"], ["30d", "Last 30 days"], ["90d", "Last 90 days"], ["custom", "Custom range"]];
const localMidnight = (ms) => Math.floor((ms + PKT_MS) / (24 * HOUR)) * 24 * HOUR - PKT_MS;

// Report range for a preset (PKT calendar days for today / yesterday / custom); custom = { from: "YYYY-MM-DD", to }.
export function rangeFor(preset, now = Date.now(), custom = {}) {
  const end = Math.ceil(now / HOUR) * HOUR;
  const iso = (ms) => new Date(ms).toISOString();
  if (preset === "today") return { from: iso(localMidnight(now)), to: iso(end) };
  if (preset === "yesterday") return { from: iso(localMidnight(now) - 24 * HOUR), to: iso(localMidnight(now)) };
  if (preset === "custom" && custom.from && custom.to) {
    const f = Date.parse(`${custom.from}T00:00:00Z`) - PKT_MS;
    const t = Date.parse(`${custom.to}T00:00:00Z`) - PKT_MS + 24 * HOUR;
    return { from: iso(f), to: iso(Math.min(t, end)) };
  }
  const hours = { "24h": 24, "7d": 168, "28d": 672, "30d": 720, "90d": 2160 }[preset] ?? 168;
  return { from: iso(end - hours * HOUR), to: iso(end) };
}

// Hourly bars for ranges up to 8 days, daily summaries beyond.
export const usesDaily = ({ from, to }) => Date.parse(to) - Date.parse(from) > 8 * 24 * HOUR;
