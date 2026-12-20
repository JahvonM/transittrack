"use client"

import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { X } from "lucide-react"

import { cn } from "@/lib/utils"
import { haptics } from "@/lib/haptics"

const Dialog = DialogPrimitive.Root

// On wider screens a dialog grows out of the card or button that was tapped to
// open it, then settles in the middle. On phones it is a bottom sheet instead.
let lastOrigin = null
if (typeof document !== "undefined") {
  document.addEventListener("pointerdown", (e) => {
    const from = e.target?.closest?.("[data-expand-from],button,[role=button],a,tr,li,article")
    lastOrigin = from ? { rect: from.getBoundingClientRect(), at: Date.now() } : null
  }, true)
}
function growFromOrigin(el) {
  const o = lastOrigin
  lastOrigin = null
  if (!el || !o || Date.now() - o.at > 1500 || typeof el.animate !== "function") return
  if (!window.matchMedia("(min-width: 640px)").matches) return
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
  const box = el.getBoundingClientRect()
  if (!box.width || !box.height || !o.rect.width) return
  const dx = o.rect.left + o.rect.width / 2 - (box.left + box.width / 2)
  const dy = o.rect.top + o.rect.height / 2 - (box.top + box.height / 2)
  const sx = Math.min(1, Math.max(0.08, o.rect.width / box.width))
  const sy = Math.min(1, Math.max(0.08, o.rect.height / box.height))
  el.animate(
    [{ translate: `${dx}px ${dy}px`, scale: `${sx} ${sy}` }, { translate: "0 0", scale: "1 1" }],
    { duration: 320, easing: "cubic-bezier(.32,.72,0,1)" }
  )
}

const DialogTrigger = DialogPrimitive.Trigger

const DialogPortal = DialogPrimitive.Portal

const DialogClose = DialogPrimitive.Close

const DialogOverlay = React.forwardRef(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 bg-black/80  data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className
    )}
    {...props} />
))
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName

// On phones a dialog rises from the bottom as a sheet with a grab handle you can
// drag down to dismiss. From the `sm` breakpoint up it is the usual centred dialog.
// Pass sheet={false} for a dialog that must stay full-bleed.
const DialogContent = React.forwardRef(({ className, children, sheet = true, ...props }, ref) => {
  const contentRef = React.useRef(null)
  const closeRef = React.useRef(null)
  const drag = React.useRef(null)
  const setRefs = (node) => {
    if (node && !contentRef.current && sheet) growFromOrigin(node)
    contentRef.current = node
    if (typeof ref === "function") ref(node)
    else if (ref) ref.current = node
  }
  const setOffset = (px) => contentRef.current?.style.setProperty("--tt-sheet-drag", `${px}px`)
  const onDown = (e) => {
    drag.current = { y: e.clientY, t: Date.now(), dy: 0 }
    e.currentTarget.setPointerCapture?.(e.pointerId)
    contentRef.current?.setAttribute("data-dragging", "true")
  }
  const onMove = (e) => {
    if (!drag.current) return
    drag.current.dy = Math.max(0, e.clientY - drag.current.y)
    setOffset(drag.current.dy)
  }
  const onUp = () => {
    const d = drag.current
    drag.current = null
    contentRef.current?.removeAttribute("data-dragging")
    if (!d) return
    const fast = d.dy > 40 && d.dy / Math.max(1, Date.now() - d.t) > 0.5
    if (d.dy > 110 || fast) { haptics.selection(); closeRef.current?.click() }
    setOffset(0)
  }
  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Content
        ref={setRefs}
        data-sheet={sheet ? "true" : "false"}
        className={cn(
          "tt-safe-dialog fixed left-[50%] top-[50%] z-50 grid w-full max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 border bg-background p-6 shadow-lg duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%] sm:rounded-lg",
          className
        )}
        {...props}>
        {sheet && (
          <div
            data-sheet-handle
            aria-hidden="true"
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            className="absolute inset-x-0 top-0 z-10 flex h-7 touch-none items-start justify-center pt-2 sm:hidden">
            <span className="h-1.5 w-10 rounded-full bg-muted-foreground/30" />
          </div>
        )}
        {children}
        <DialogPrimitive.Close
          ref={closeRef}
          className="absolute right-2 top-2 grid h-11 w-11 place-items-center rounded-lg opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground">
          <X className="h-4 w-4" />
          <span className="sr-only">Close</span>
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPortal>
  )
})
DialogContent.displayName = DialogPrimitive.Content.displayName

const DialogHeader = ({
  className,
  ...props
}) => (
  <div
    className={cn("flex flex-col space-y-1.5 text-center sm:text-left", className)}
    {...props} />
)
DialogHeader.displayName = "DialogHeader"

const DialogFooter = ({
  className,
  ...props
}) => (
  <div
    className={cn("flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2", className)}
    {...props} />
)
DialogFooter.displayName = "DialogFooter"

const DialogTitle = React.forwardRef(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("text-lg font-semibold leading-none tracking-tight", className)}
    {...props} />
))
DialogTitle.displayName = DialogPrimitive.Title.displayName

const DialogDescription = React.forwardRef(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props} />
))
DialogDescription.displayName = DialogPrimitive.Description.displayName

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
}
