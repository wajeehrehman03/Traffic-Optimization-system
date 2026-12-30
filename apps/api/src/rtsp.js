// RTSP address validation for camera registration (TID3, TID4).
// Only host, port and path are stored; credentials stay on the inference worker (Version 6.1, Section 5.5).

export function parseRtsp(input) {
  if (typeof input !== "string" || input.length > 500) return null;
  let url;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "rtsp:" && url.protocol !== "rtsps:") return null;
  if (!url.hostname || /\s/.test(input.trim())) return null;
  const port = url.port ? Number(url.port) : null;
  if (port !== null && (port < 1 || port > 65535)) return null;
  return {
    scheme: url.protocol.slice(0, -1),
    rtspHost: `${url.host}${url.pathname === "/" ? "" : url.pathname}`,
    credentialsStripped: Boolean(url.username || url.password),
  };
}
