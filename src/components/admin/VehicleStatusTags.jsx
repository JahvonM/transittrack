import React from "react";
import { StatusChip } from "@/components/admin/kit";
import { cn } from "@/lib/utils";
import { formatAge, freshnessOf, vehicleOnline, vehicleStatusMeta } from "@/components/system/status";

export default function VehicleStatusTags({ vehicle, now = Date.now(), className }) {
  const status = vehicle.status || "offline";
  const activity = vehicleStatusMeta(status);
  const online = vehicleOnline(vehicle, now);
  const lastUpdate = freshnessOf(vehicle.last_location_update, { now });

  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)} aria-label="Vehicle connection and duty status">
      <StatusChip tone={online ? "success" : "neutral"}>{online ? "Online" : "Offline"}</StatusChip>
      <StatusChip status={status} tone={online ? undefined : "neutral"}>
        {online ? activity.label : `Last status: ${activity.label}`}
      </StatusChip>
      {!online && (
        <span className="text-caption text-muted-foreground">
          {lastUpdate.ageMs == null ? "No GPS update received" : `Last GPS update ${formatAge(lastUpdate.ageMs)}${lastUpdate.ageMs < 10000 ? "" : " ago"}`}
        </span>
      )}
    </div>
  );
}
