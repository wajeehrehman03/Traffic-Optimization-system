// Demo media (KAN-180): camera clips and their precomputed detections are stored in the Amplify Storage bucket under
// demo/ and copied into the site at build time (amplify.yml), so the dashboard serves them from its own domain:
// storage key "demo/videos/x.mp4" -> "/media/videos/x.mp4". Full http(s) URLs are used as they are.
const isUrl = (s) => /^https?:\/\//.test(s);

export function mediaUrl(key) {
  if (!key) return null;
  if (isUrl(key) || key.startsWith("/")) return key;
  return `/${key.replace(/^demo\//, "media/")}`;
}

// Detections file that belongs to a stored clip (same name under demo/detections/).
export const detectionsKey = (videoKey) => (videoKey && !isUrl(videoKey)
  ? videoKey.replace("/videos/", "/detections/").replace(/\.mp4$/, ".detections.json") : null);

export function useMediaUrl(key) {
  return { url: mediaUrl(key), error: null };
}
