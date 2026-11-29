import React, { useState } from "react";
import { Play } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { HOW_TO_VIDEOS, videoFiles } from "@/lib/howToVideos";

// "Watch how" button that opens one of the how-to videos (src/lib/howToVideos.js),
// portrait on a phone held upright, landscape otherwise. Nothing downloads
// until it's opened.
export default function HowToVideo({ video, label, className = "" }) {
  const [files, setFiles] = useState(null);
  const info = HOW_TO_VIDEOS[video];
  if (!info) return null;
  const open = () => setFiles(videoFiles(video, { width: window.innerWidth, height: window.innerHeight }));
  return (
    <>
      <button type="button" onClick={open}
        className={className || "inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"}>
        <Play className="h-4 w-4" aria-hidden="true" /> {label || info.title}
      </button>
      <Dialog open={!!files} onOpenChange={(o) => { if (!o) setFiles(null); }}>
        <DialogContent className={files?.format === "portrait" ? "max-w-[min(92vw,26rem)] p-3 sm:p-4" : "max-w-[min(94vw,64rem)] p-3 sm:p-4"}>
          <DialogHeader className="px-1">
            <DialogTitle>{info.title}</DialogTitle>
            <DialogDescription>A short video with captions, no sound.</DialogDescription>
          </DialogHeader>
          {files && (
            <video key={files.src} src={files.src} poster={files.poster} controls autoPlay muted playsInline preload="metadata"
              className={files.format === "portrait" ? "mx-auto max-h-[78vh] w-auto rounded-lg bg-black" : "max-h-[78vh] w-full rounded-lg bg-black"}>
              Your browser can't play this video.
            </video>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
