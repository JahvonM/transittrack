// The how-to videos (public/help-videos), made from the app's own screens with
// made-up people and buses (docs/help-videos.md). Captions only, no sound yet.
//
// Phone how-tos come in portrait and landscape; tablet and desktop ones in
// landscape only.

export const HOW_TO_VIDEOS = {
  "passenger-signup": { title: "How to sign up", formats: ["portrait", "landscape"] },
  "passenger-pickup": { title: "How to set your pickup spot", formats: ["portrait", "landscape"] },
  "passenger-boarding": { title: "How to board the bus", formats: ["portrait", "landscape"] },
  "passenger-tracking": { title: "How to follow your bus", formats: ["portrait", "landscape"] },
  "passenger-help": { title: "How to get help", formats: ["portrait", "landscape"] },
  "website-booking": { title: "How to book a ride", formats: ["portrait", "landscape"] },
  "website-tracking": { title: "How to track your ride", formats: ["portrait", "landscape"] },
  "driver-shift": { title: "How to start your shift", formats: ["landscape"] },
  "driver-pickups": { title: "Pickups and directions", formats: ["landscape"] },
  "office-passenger-card": { title: "Add a passenger and give them a card", formats: ["landscape"] },
  "office-tracking-link": { title: "Send a guest their tracking link", formats: ["landscape"] },
  "office-tablet-update": { title: "Update a tablet remotely", formats: ["landscape"] },
};

// Portrait on a screen taller than it is wide, when the video has one.
export function videoFormat(key, { width, height } = {}) {
  const formats = HOW_TO_VIDEOS[key]?.formats || [];
  if (!formats.length) return null;
  const tall = Number.isFinite(width) && Number.isFinite(height) && height > width;
  return tall && formats.includes("portrait") ? "portrait" : formats.includes("landscape") ? "landscape" : formats[0];
}

export function videoFiles(key, size) {
  const format = videoFormat(key, size);
  if (!format) return null;
  const base = `/help-videos/${key}-${format}`;
  return { format, src: `${base}.mp4`, poster: `${base}.jpg` };
}
