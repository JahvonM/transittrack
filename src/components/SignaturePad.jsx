import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Eraser } from "lucide-react";
import { Button } from "@/components/ui/button";

// canvasClassName: the drawing area's size (a bigger one on the signing tablet).
const SignaturePad = forwardRef(({ onChange, canvasClassName = "h-40" }, ref) => {
  const canvasRef = useRef(null);
  const ctxRef = useRef(null);
  const drawing = useRef(false);
  const [hasInk, setHasInk] = useState(false);
  const inked = useRef(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const markInk = (value) => {
    inked.current = value;
    setHasInk(value);
    onChangeRef.current?.(value);
  };

  // The drawing surface matches the canvas's laid-out size. That size ignores a
  // dialog's opening animation (it grows from the button that opened it), which
  // would otherwise leave a surface a fraction of the size shown: a squashed,
  // cut-off signature. Resizing the surface clears it, so only when it changes,
  // and then the pad is unsigned again.
  const setup = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const width = canvas.offsetWidth;
    const height = canvas.offsetHeight;
    if (!width || !height) return;
    if (ctxRef.current && canvas.width === width && canvas.height === height) return;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctxRef.current = ctx;
    drawing.current = false;
    if (inked.current) markInk(false);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setup();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(() => setup()) : null;
    observer?.observe(canvas);
    window.addEventListener("resize", setup);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", setup);
    };
  }, []);

  useImperativeHandle(ref, () => ({
    toFile: () =>
      new Promise((resolve, reject) => {
        canvasRef.current.toBlob((blob) => {
          if (!blob) return reject(new Error("No signature captured"));
          resolve(new File([blob], "signature.png", { type: "image/png" }));
        }, "image/png");
      }),
    clear: () => {
      const ctx = ctxRef.current;
      const canvas = canvasRef.current;
      if (ctx && canvas) ctx.clearRect(0, 0, canvas.width, canvas.height);
      markInk(false);
    },
  }));

  // Where the pointer is on the drawing surface, even while the canvas is shown
  // scaled (during a dialog's opening animation).
  const pos = (e) => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const sx = rect.width ? canvas.width / rect.width : 1;
    const sy = rect.height ? canvas.height / rect.height : 1;
    return { x: (e.clientX - rect.left) * sx, y: (e.clientY - rect.top) * sy };
  };

  const down = (e) => {
    e.preventDefault();
    if (!ctxRef.current) setup();
    if (!ctxRef.current) return;
    drawing.current = true;
    const p = pos(e);
    ctxRef.current.beginPath();
    ctxRef.current.moveTo(p.x, p.y);
  };

  const move = (e) => {
    if (!drawing.current || !ctxRef.current) return;
    e.preventDefault();
    const p = pos(e);
    ctxRef.current.lineTo(p.x, p.y);
    ctxRef.current.stroke();
    if (!inked.current) markInk(true);
  };

  const up = () => {
    drawing.current = false;
  };

  return (
    <div>
      <canvas
        ref={canvasRef}
        className={`w-full ${canvasClassName} rounded-xl border-2 border-dashed bg-white touch-none cursor-crosshair`}
        style={{ touchAction: "none" }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerLeave={up}
      />
      <div className="flex items-center justify-between mt-1.5">
        <span className="text-xs text-muted-foreground">Sign with a finger or Apple Pencil</span>
        <Button variant="ghost" size="sm" onClick={() => ref.current.clear()} disabled={!hasInk}>
          <Eraser className="w-3.5 h-3.5" /> Clear
        </Button>
      </div>
    </div>
  );
});

SignaturePad.displayName = "SignaturePad";

export default SignaturePad;