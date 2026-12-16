import React, { useState } from "react";
import { Briefcase, Navigation, Phone, Plane, Users } from "lucide-react";
import { telLink } from "@/lib/driverPhone";

// Jobs dispatch gave this bus (airport pickups, transfers…), with the same
// steps as the bus tablet: accept, on the way, arrived, completed.
// Signatures stay on the bus tablet.
const when = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return (sameDay ? "" : d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" }) + ", ") + d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
};
const STATUS = { scheduled: "Scheduled", on_the_way: "On the way", arrived: "Arrived" };

function nextSteps(job) {
  if (job.status === "scheduled") return job.driver_accepted_at ? [["on_the_way", "On my way"]] : [["accept", "Accept job"], ["on_the_way", "On my way"]];
  if (job.status === "on_the_way") return [["arrived", "Arrived at pickup"]];
  if (job.status === "arrived") return [["completed", "Job completed"]];
  return [];
}
function mapLink(lat, lng, address) {
  if (Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))) return `https://www.google.com/maps/dir/?api=1&destination=${Number(lat)},${Number(lng)}`;
  return address ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}` : "";
}

export default function PhoneJobs({ jobs, onStep, driving }) {
  const [busy, setBusy] = useState("");
  if (!jobs?.length) return null;
  const step = async (job, s) => {
    setBusy(job.id + s);
    try { await onStep(job, s); } finally { setBusy(""); }
  };
  return (
    <section className="rounded-2xl border border-border bg-card p-4" aria-label="Jobs">
      <h2 className="mb-3 flex items-center gap-2 text-title-sm font-bold"><Briefcase className="h-5 w-5 text-muted-foreground" aria-hidden="true" />Jobs</h2>
      <ul className="space-y-3">
        {jobs.map((job) => {
          const toDropoff = job.status === "arrived";
          const nav = toDropoff ? mapLink(job.dropoff_lat, job.dropoff_lng, job.dropoff_address || job.dropoff_name) : mapLink(job.pickup_lat, job.pickup_lng, job.pickup_address || job.pickup_name);
          const tel = telLink(job.passenger_phone);
          return (
            <li key={job.id} className="rounded-xl border border-border p-3" aria-label={`Job ${when(job.scheduled_time)}`}>
              <div className="flex items-start justify-between gap-2">
                <p className="font-bold tabular-nums">{when(job.scheduled_time) || "No time set"}</p>
                <span className="shrink-0 rounded-full bg-secondary px-2.5 py-0.5 text-caption font-semibold">{job.driver_accepted_at && job.status === "scheduled" ? "Accepted" : STATUS[job.status] || job.status}</span>
              </div>
              <p className="mt-1 font-semibold">{job.pickup_name || job.pickup_address || "Pickup"} → {job.dropoff_name || job.dropoff_address || "Drop-off"}</p>
              <p className="text-body-sm text-muted-foreground">
                {[job.passenger_name, job.client_name, job.guests ? `${job.guests} guest${job.guests === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ")}
              </p>
              {job.flight_number && <p className="mt-1 flex items-center gap-1.5 text-body-sm"><Plane className="h-4 w-4 text-muted-foreground" aria-hidden="true" />Flight {job.flight_number}{job.flight_time ? ` · ${when(job.flight_time)}` : ""}</p>}
              {job.notes && <p className="mt-1 text-body-sm">{job.notes}</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                {nextSteps(job).map(([s, label], i) => (
                  <button key={s} type="button" disabled={driving || !!busy} onClick={() => step(job, s)}
                    className={i === nextSteps(job).length - 1 ? "min-h-[48px] rounded-xl bg-primary px-4 font-bold text-primary-foreground disabled:opacity-50" : "min-h-[48px] rounded-xl border border-border px-4 font-semibold disabled:opacity-50"}>
                    {busy === job.id + s ? "Saving…" : label}
                  </button>
                ))}
                {nav && <a href={nav} target="_blank" rel="noreferrer" className="flex min-h-[48px] items-center gap-1.5 rounded-xl border border-border px-3 font-semibold"><Navigation className="h-4 w-4" aria-hidden="true" />{toDropoff ? "To drop-off" : "To pickup"}</a>}
                {tel && <a href={tel} className="flex min-h-[48px] items-center gap-1.5 rounded-xl border border-border px-3 font-semibold"><Phone className="h-4 w-4" aria-hidden="true" />Call guest</a>}
              </div>
              {driving && <p className="mt-2 flex items-center gap-1.5 text-caption text-muted-foreground"><Users className="h-3.5 w-3.5" aria-hidden="true" />Stop the bus to update the job.</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
