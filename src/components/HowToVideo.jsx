import React, { useState } from "react";
import { Play, RotateCw, WifiOff } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { HOW_TO_VIDEOS, videoFiles, videoOrigin } from "@/lib/howToVideos";

// "Watch how" button that opens one of the how-to videos (src/lib/howToVideos.js),
// portrait on a phone held upright, landscape otherwise. Nothing downloads
// until it's opened. If it can't load (no signal), it says so, with Try again.
export default function HowToVideo({ video, label, className = "" }) {
  const [files, setFiles] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const info = HOW_TO_VIDEOS[video];
  if (!info) return null;
  const open = () => { setFailed(false); setFiles(videoFiles(video, { width: window.innerWidth, height: window.innerHeight }, videoOrigin())); };
  const retry = () => { setFailed(false); setAttempt((n) => n + 1); };
  return (
    <>
      <button type="button" onClick={open}
        className={className || "inline-flex min-h-12 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"}>
        <Play className="h-4 w-4" aria-hidden="true" /> {label || info.title}
      </button>
      <Dialog open={!!files} onOpenChange={(o) => { if (!o) setFiles(null); }}>
        <DialogContent className={files?.format === "portrait" ? "max-w-[min(92vw,26rem)] p-3 sm:p-4" : "max-w-[min(94vw,64rem)] p-3 sm:p-4"}>
          <DialogHeader className="px-1">
            <DialogTitle>{info.title}</DialogTitle>
            <DialogDescription>A short video with captions, no sound.</DialogDescription>
          </DialogHeader>
          {files && failed && (
            <div role="alert" className="flex flex-col items-center rounded-lg bg-muted px-5 py-8 text-center">
              <WifiOff className="mb-3 h-7 w-7 text-muted-foreground" aria-hidden="true" />
              <p className="font-semibold">The video didn't load</p>
              <p className="mt-1 text-sm text-muted-foreground">Check your internet connection and try again.</p>
              <button type="button" onClick={retry}
                className="mt-4 inline-flex min-h-12 items-center rounded-full border border-border bg-card px-5 text-sm font-semibold text-foreground hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <RotateCw className="mr-2 h-4 w-4" aria-hidden="true" /> Try again
              </button>
            </div>
          )}
          {files && !failed && (
            <video key={`${files.src}#${attempt}`} src={files.src} poster={files.poster} controls autoPlay muted playsInline preload="metadata"
              onError={() => setFailed(true)}
              className={files.format === "portrait" ? "mx-auto max-h-[78vh] w-auto rounded-lg bg-black" : "max-h-[78vh] w-full rounded-lg bg-black"}>
              Your browser can't play this video.
            </video>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
