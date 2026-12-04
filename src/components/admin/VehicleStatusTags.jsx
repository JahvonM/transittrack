import React from "react";
import { StatusChip } from "@/components/admin/kit";
import { cn } from "@/lib/utils";
import { vehicleOnline, vehicleStatusMeta } from "@/components/system/status";

export default function VehicleStatusTags({ vehicle, now = Date.now(), className }) {
  const status = vehicle.status || "offline";
  const activity = vehicleStatusMeta(status);
  const online = vehicleOnline(vehicle, now);

  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)} aria-label="Vehicle connection and duty status">
      <StatusChip tone={online ? "success" : "neutral"}>{online ? "Online" : "Offline"}</StatusChip>
      <StatusChip status={status}>{activity.label}</StatusChip>
    </div>
  );
}
