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

export function rangeFor(preset, now = Date.now()) {
  const hour = 3_600_000;
  const end = Math.ceil(now / hour) * hour;
  const hours = { "24h": 24, "7d": 168, "28d": 672, "30d": 720 }[preset];
  return { from: new Date(end - hours * hour).toISOString(), to: new Date(end).toISOString() };
}
