// Moving between buttons with the TV remote's arrow keys: from the focused
// element to the nearest [data-dpad] element in that direction.

const DIRS = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };

// Pure part, for the tests: rects are { id, x, y, w, h }.
export function nextInDirection(from, rects, key) {
  const dir = DIRS[key];
  if (!dir || !from) return null;
  const cx = from.x + from.w / 2, cy = from.y + from.h / 2;
  let best = null, bestScore = Infinity;
  for (const r of rects) {
    if (r.id === from.id) continue;
    const dx = r.x + r.w / 2 - cx, dy = r.y + r.h / 2 - cy;
    const along = dx * dir[0] + dy * dir[1];
    if (along <= 1) continue;
    const across = Math.abs(dx * dir[1] + dy * dir[0]);
    const score = along + across * 2.5;
    if (score < bestScore) { bestScore = score; best = r; }
  }
  return best;
}

export function handleDpad(e, root = document) {
  if (!DIRS[e.key]) return false;
  const els = [...root.querySelectorAll("[data-dpad]")].filter((el) => !el.disabled && el.offsetParent !== null);
  if (!els.length) return false;
  const active = document.activeElement;
  if (!els.includes(active)) { els[0].focus(); e.preventDefault(); return true; }
  const rect = (el, i) => { const b = el.getBoundingClientRect(); return { id: i, x: b.left, y: b.top, w: b.width, h: b.height }; };
  const rects = els.map(rect);
  const next = nextInDirection(rects[els.indexOf(active)], rects, e.key);
  if (!next) return false;
  e.preventDefault();
  const el = els[next.id];
  el.focus();
  el.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: "smooth" });
  return true;
}
