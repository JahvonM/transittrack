import React, { useEffect, useRef, useState } from "react";

// Ads take turns (docs/ads.md): each shows for its own seconds, then the
// next. onShown runs each time one starts its turn, a lone ad included.
export function useAdTurns(ads, onShown) {
  const list = Array.isArray(ads) ? ads : [];
  const key = list.map((a) => a.id).join("|");
  // A different set of ads starts again from the first, in the same render.
  const [state, setState] = useState({ key, turn: 0 });
  const turn = state.key === key ? state.turn : 0;
  const shownRef = useRef(onShown);
  shownRef.current = onShown;
  const ad = list.length ? list[turn % list.length] : null;
  useEffect(() => {
    if (!ad) return undefined;
    shownRef.current?.(ad);
    const seconds = Math.min(60, Math.max(5, Number(ad.seconds) || 10));
    const t = setTimeout(() => setState({ key, turn: turn + 1 }), seconds * 1000);
    return () => clearTimeout(t);
  }, [ad?.id, turn, key]);
  return ad;
}

// The ad's video (muted, on a loop) or its picture.
export function AdMedia({ ad, className = "", imageClassName = "" }) {
  if (!ad) return null;
  if (ad.video_url) {
    return <video key={ad.id} className={className} src={ad.video_url} poster={ad.image_url || undefined} autoPlay muted loop playsInline preload="auto" aria-hidden="true" data-ad-video="" />;
  }
  if (ad.image_url) return <img key={ad.id} className={imageClassName || className} src={ad.image_url} alt="" loading="lazy" decoding="async" />;
  return null;
}
