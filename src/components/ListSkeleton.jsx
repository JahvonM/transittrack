import React from "react";
import { Skeleton } from "@/components/ui/skeleton";

// Gray placeholder rows while a list loads. Screen readers still hear `label`.
export default function ListSkeleton({ rows = 3, label = "Loading…", rowClassName = "h-16" }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className={`${rowClassName} w-full`} />)}
      <span className="sr-only">{label}</span>
    </div>
  );
}
