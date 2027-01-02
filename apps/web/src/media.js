// Demo media (KAN-180): camera clips and their precomputed detections live in the Amplify Storage bucket under
// demo/. Cameras store the object key (e.g. "demo/videos/mixkit-57-360.mp4"); the dashboard turns it into a
// short-lived signed URL for the signed-in user. Full http(s) URLs are used as they are.
import { useEffect, useState } from "react";
import { getUrl } from "aws-amplify/storage";

const isUrl = (s) => /^https?:\/\//.test(s);
const EXPIRES_S = 3600;
const cache = new Map();        // key -> { url, until }

export async function mediaUrl(key) {
  if (!key) return null;
  if (isUrl(key)) return key;
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.url;
  const { url } = await getUrl({ path: key, options: { expiresIn: EXPIRES_S } });
  const value = url.toString();
  cache.set(key, { url: value, until: Date.now() + (EXPIRES_S - 300) * 1000 });
  return value;
}

// Detections file that belongs to a stored clip (same name under demo/detections/).
export const detectionsKey = (videoKey) => (videoKey && !isUrl(videoKey)
  ? videoKey.replace("/videos/", "/detections/").replace(/\.mp4$/, ".detections.json") : null);

export function useMediaUrl(key) {
  const [state, setState] = useState(() => ({ key, url: key && isUrl(key) ? key : null, error: null }));
  useEffect(() => {
    if (!key || isUrl(key)) { setState({ key, url: key || null, error: null }); return undefined; }
    let live = true;
    mediaUrl(key).then((url) => live && setState({ key, url, error: null }), (err) => live && setState({ key, url: null, error: err?.name || "media_unavailable" }));
    return () => { live = false; };
  }, [key]);
  return state.key === key ? state : { key, url: null, error: null };
}
