import { directionView } from "@/lib/driverDirection";
import TripDirectionControl from "@/components/driver/TripDirectionControl";
import BusArtwork from "@/components/BusArtwork";
import React, { useRef, useState, useMemo } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Bus, CircleCheck, ClipboardCheck, Clock, MapPin, Megaphone, MessageCircle, Phone, Play, Radio, Route as RouteIcon, Square, UserX, Users, FileText } from "lucide-react";
import { cn } from "@/lib/utils";
import { telLink, whatsappLink } from "@/lib/driverPhone";
import { MARKS, marksFor, rideText, rideTone } from "@/lib/rideMarks";
import { ridersElsewhere, useScheduledRun } from "@/lib/scheduledRun";
import { clockText } from "../../../base44/shared/staffSchedule.ts";
import { RunAlert, TodayRuns } from "@/components/driver/DriverTodayRuns";
import PhoneJobs from "@/components/driverPhone/PhoneJobs";
import { SosButton, SosSent } from "@/components/driverPhone/SosButton";
import { useOperator } from "@/hooks/useOperator";

const time = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "");
const day = (iso) => (iso ? new Date(iso).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" }) : "");
function duration(fromIso, toIso) {
  const mins = Math.max(0, Math.round((new Date(toIso || Date.now()) - new Date(fromIso)) / 60000));
  return mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${mins % 60} min`;
}

function Section({ title, icon: Icon, children, className }) {
  return (
    <section className={cn("rounded-2xl border border-border bg-card p-4", className)} aria-label={title}>
      <h2 className="mb-3 flex items-center gap-2 text-title-sm font-bold">
        {Icon && <Icon className="h-5 w-5 text-muted-foreground" aria-hidden="true" />} {title}
      </h2>
      {children}
    </section>
  );
}

function ContactRow({ label, phone }) {
  const tel = telLink(phone);
  const wa = whatsappLink(phone);
  if (!tel) return null;
  return (
    <li className="flex items-center gap-2">
      <span className="min-w-0 flex-1 truncate font-semibold">{label}</span>
      <a href={tel} className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-border px-3 font-semibold hover:bg-accent">
        <Phone className="h-4 w-4" aria-hidden="true" /> Call
      </a>
      {wa && (
        <a href={wa} target="_blank" rel="noreferrer" className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-border px-3 font-semibold hover:bg-accent">
          <MessageCircle className="h-4 w-4" aria-hidden="true" /> WhatsApp
        </a>
      )}
    </li>
  );
}

export default function TodayTab({ today, driverName, onPickBus, onStartShift, onEndShift, onWalkaround, backupSentAt, onMessages, onDocuments, onDirectionChange, onMark, onSos, onCancelSos, onJobStep, driving = false, markingRef = "" }) {
  const view = useMemo(() => directionView(today), [today]);
  // The office's own picture (Admin → Overview → Customise), above Today.
  const banner = useOperator().operator?.banner_url || "";
  const home = view?.trip_direction === "to_home";
  const { buses = [], bus, route, pickups = [], shift, last_shift: lastShift, notices = [], contacts, workplace, walkaround } = view || {};
  const [panel, setPanel] = useState(null);
  const panelButton = useRef(null);
  const openPanel = (name, event) => { panelButton.current = event.currentTarget; setPanel(name); };
  const stops = route?.stops || [];
  // Today's runs from Admin → Staff schedule: the run on now narrows the lists
  // to its shift's riders (people on no shift stay) and gives stop times.
  const scheduled = useScheduledRun(today?.schedule, view?.bus?.trip_direction || "to_work", bus ? onDirectionChange : null);
  const away = ridersElsewhere(scheduled.current, scheduled.runs);
  const planned = new Map((scheduled.current?.stops || []).map((s) => [s.key, s.minute]));
  const onRun = pickups.filter((p) => !away.has(p.ref));
  const riding = onRun.filter((p) => !p.skipping);
  const atStop = (name) => riding.filter((p) => p.stop === name);
  const skipping = onRun.filter((p) => p.skipping);
  // Who to pick up, in the order the bus reaches their stops (no stop last).
  const stopNumber = new Map(stops.map((s, i) => [s.name, i + 1]));
  const inOrder = [...riding].sort((a, b) => ((stopNumber.get(a.stop) ?? Infinity) - (stopNumber.get(b.stop) ?? Infinity)) || a.name.localeCompare(b.name));
  const hasContacts = telLink(contacts?.dispatch_phone) || telLink(contacts?.manager_phone);
  // From the passengers' own taps and the driver's marks (never GPS).
  const onBoardNow = onRun.filter((p) => p.ride?.state === "on_board").length;
  const noShows = onRun.filter((p) => p.ride?.state === "no_show").length;

  return (
    <div className="tt-phone-today flex flex-col gap-4">
      <header>
        <p className="text-body-sm text-muted-foreground">{new Date().toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}</p>
        <h1 className="text-headline">Today</h1>
      </header>

      {banner && <img src={banner} alt="" className="tt-phone-banner h-32 w-full rounded-2xl object-cover" decoding="async" />}

      {bus && today?.sos && <SosSent dispatchPhone={contacts?.dispatch_phone} onCancel={onCancelSos} />}

      {bus && <TripDirectionControl bus={bus} workplace={workplace} onChange={onDirectionChange} />}

      {bus && <RunAlert run={scheduled.alert} minute={scheduled.minute} />}

      {!bus ? (
        <Section title="No bus assigned" icon={Bus}>
          <p className="text-body text-muted-foreground">Your administrator hasn't assigned you a bus yet. Messages and reports still reach dispatch.</p>
        </Section>
      ) : (
        <section className="tt-driver-vehicle-hero rounded-2xl border border-border bg-card p-4" aria-label="Your bus">
          <BusArtwork vehicle={bus} width={280} className="w-full h-40 mb-4" />
          <div className="flex items-center gap-3">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-secondary" aria-hidden="true"><Bus className="h-6 w-6" /></span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-title font-bold">{bus.name}</p>
              <p className="truncate text-body-sm text-muted-foreground">
                {[bus.plate_number, bus.fleet_number && `No. ${bus.fleet_number}`].filter(Boolean).join(" · ") || "Your bus"}
              </p>
            </div>
          </div>
          {buses.length > 1 && (
            <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Choose a bus">
              {buses.map((b) => (
                <button key={b.id} type="button" onClick={() => onPickBus(b.id)} aria-pressed={b.id === bus.id}
                  className={cn("min-h-[40px] rounded-full border px-3 text-body-sm font-semibold", b.id === bus.id ? "border-primary bg-primary/12" : "border-border hover:bg-accent")}>
                  {b.name}
                </button>
              ))}
            </div>
          )}
          <div className="mt-3 rounded-xl bg-secondary p-3">
            {shift ? (
              <p className="flex items-center gap-2 font-semibold">
                <CircleCheck className="h-5 w-5 text-success" aria-hidden="true" />
                {shift.mine ? "On shift" : `${shift.driver_name || "Another driver"} is on shift`} since {time(shift.started_at)} · {duration(shift.started_at)}
              </p>
            ) : (
              <p className="flex items-center gap-2 font-semibold">
                <Clock className="h-5 w-5 text-muted-foreground" aria-hidden="true" /> Not on shift
              </p>
            )}
            {!shift && lastShift?.started_at && (
              <p className="mt-1 text-body-sm text-muted-foreground">
                Last shift: {day(lastShift.started_at)}, {time(lastShift.started_at)} to {time(lastShift.ended_at)} ({duration(lastShift.started_at, lastShift.ended_at)})
              </p>
            )}
            <p className="mt-1 flex items-center gap-2 text-body-sm text-muted-foreground">
              <ClipboardCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              {walkaround ? `Walk-around done at ${time(walkaround.created_date)}${walkaround.status === "failed" ? ", problems reported" : ""}` : "Walk-around not done today"}
              {!walkaround && onWalkaround && <button type="button" onClick={onWalkaround} className="ml-auto font-semibold text-foreground underline underline-offset-2">Do it now</button>}
            </p>
          </div>
          {!shift && onStartShift && (
            <button type="button" onClick={onStartShift} className="mt-3 flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl bg-primary text-title-sm font-bold text-primary-foreground">
              <Play className="h-5 w-5" aria-hidden="true" /> Start shift
            </button>
          )}
          {shift?.mine && onEndShift && (
            <button type="button" onClick={onEndShift} className="mt-3 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl border border-border font-semibold hover:bg-accent">
              <Square className="h-4 w-4" aria-hidden="true" /> End shift
            </button>
          )}
        </section>
      )}

      {bus && <TodayRuns runs={scheduled.runs} current={scheduled.current} next={scheduled.next} minute={scheduled.minute} />}

      {bus && onJobStep && <PhoneJobs jobs={today?.jobs} onStep={onJobStep} driving={driving} />}

      {bus && <><div className="tt-phone-trip-summary grid grid-cols-2 gap-3">
        <Section title={home ? "Home drop-offs today" : "Pickups today"}><p className="font-display text-3xl font-bold">{riding.length}</p><p className="text-body-sm text-muted-foreground">{skipping.length} skipping today{onBoardNow ? ` · ${onBoardNow} on board` : ""}{noShows ? ` · ${noShows} didn't show` : ""}</p></Section>
        <Section title="Your route"><p className="font-bold">{route?.name || "Not assigned"}</p><p className="text-body-sm text-muted-foreground">{stops.length} stops</p></Section>
      </div><div className="tt-phone-quick-actions grid grid-cols-2 gap-3" aria-label="Driver shortcuts">
        <button type="button" aria-haspopup="dialog" aria-expanded={panel === "stops"} onClick={(event) => openPanel("stops", event)}><RouteIcon aria-hidden="true" />Bus stops</button>
        <button type="button" aria-haspopup="dialog" aria-expanded={panel === "passengers"} onClick={(event) => openPanel("passengers", event)}><Users aria-hidden="true" />Passenger list</button>
        {onWalkaround && <button type="button" onClick={onWalkaround}><ClipboardCheck aria-hidden="true" />Inspection</button>}
        {onMessages && <button type="button" onClick={onMessages}><MessageCircle aria-hidden="true" />Messages</button>}
        {onDocuments && <button type="button" onClick={onDocuments}><FileText aria-hidden="true" />Documents</button>}
      </div></>}

      {today?.backup_gps && shift?.mine && (
        <section role="status" className="rounded-2xl border border-primary/60 bg-primary/10 p-4" aria-label="Backup GPS">
          <p className="flex items-center gap-2 text-title-sm font-bold"><Radio className="h-5 w-5 text-primary" aria-hidden="true" /> Backup GPS is on</p>
          <p className="mt-1 text-body-sm text-muted-foreground">
            Dispatch switched the bus position to this phone for your shift. Keep this app open and the phone on charge.
            {backupSentAt ? ` Last sent ${backupSentAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" })}.` : " Waiting for the phone's GPS…"}
          </p>
        </section>
      )}

      {notices.length > 0 && (
        <Section title="From dispatch" icon={Megaphone}>
          <ul className="space-y-3">
            {notices.map((n) => (
              <li key={n.id}>
                {n.title && <p className="font-semibold">{n.title}</p>}
                <p className="text-body-sm text-muted-foreground">{n.message}</p>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {bus && onSos && !today?.sos && <SosButton onSos={onSos} />}

      {bus && <Dialog open={panel !== null} onOpenChange={(open) => { if (!open) setPanel(null); }}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto rounded-2xl p-4 pt-10" aria-describedby={undefined} onCloseAutoFocus={(event) => { event.preventDefault(); panelButton.current?.focus(); }}>
          <DialogTitle className="sr-only">{panel === "stops" ? "Bus stops" : "Passenger list"}</DialogTitle>
      {panel === "passengers" && (
        <Section title={home ? "Who to drop off" : "Who to pick up"} icon={Users}>
          {inOrder.length === 0 ? (
            <p className="text-body text-muted-foreground">{home ? "No home drop-offs today." : "No pickups today."}</p>
          ) : (
            <>
            {onMark && driving && <p className="mb-2 text-body-sm text-muted-foreground" role="status">Stop the bus to mark passengers.</p>}
            <ul className="divide-y divide-border" aria-label={home ? "Passengers to drop off" : "Passengers to pick up"}>
              {inOrder.map((p, i) => {
                const n = stopNumber.get(p.stop);
                return (
                  <li key={`${p.name}-${i}`} className="flex min-h-[52px] items-center gap-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-body font-semibold">{p.name}</p>
                      {p.late && <p className="text-caption font-semibold text-warning">Running late</p>}
                      {rideText(p.ride) && <p className={cn("text-caption font-semibold", rideTone(p.ride))} role="status">{rideText(p.ride)}</p>}
                      {onMark && p.ref && (
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {marksFor(p.ride?.state).map((k) => (
                            <button key={k} type="button" disabled={driving || !!markingRef} onClick={() => onMark(p, k)} aria-label={`${MARKS[k].label}: ${p.name}`}
                              className="min-h-[40px] rounded-full border border-border px-3 text-caption font-semibold hover:bg-accent disabled:opacity-50">
                              {markingRef === p.ref ? "Saving…" : MARKS[k].label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    {p.stop ? (
                      <p className="flex min-w-0 max-w-[58%] items-center justify-end gap-1.5 text-right text-body-sm font-medium">
                        <MapPin className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                        <span className="truncate">{p.stop}</span>
                        {n && <span className="grid h-6 min-w-[1.5rem] shrink-0 place-items-center rounded-full bg-secondary px-1.5 text-caption font-bold" title={`Stop ${n}`}>{n}</span>}
                      </p>
                    ) : (
                      <p className="max-w-[58%] text-right text-body-sm text-muted-foreground">No pickup point set</p>
                    )}
                  </li>
                );
              })}
            </ul>
            </>
          )}
          {skipping.length > 0 && (
            <p className="mt-3 flex items-start gap-2 text-body-sm text-muted-foreground">
              <UserX className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              Not riding today: {skipping.map((p) => p.name).join(", ")}
            </p>
          )}
        </Section>
      )}

      {panel === "stops" && (
        <Section title={route?.name || "No route assigned"} icon={RouteIcon}>
          {!route ? (
            <p className="text-body text-muted-foreground">Ask dispatch to give this bus a route.</p>
          ) : (
            <>
              <p className="-mt-2 mb-3 text-body-sm text-muted-foreground">
                {stops.length} stop{stops.length === 1 ? "" : "s"} · {riding.length} {home ? "drop-off" : "pickup"}{riding.length === 1 ? "" : "s"} today
                {workplace?.name ? ` · ${home ? "pickup" : "drop-off"} at ${workplace.name}` : ""}
              </p>
              <ol className="relative space-y-0">
                {home && workplace && <li className="mb-3 rounded-xl bg-primary/10 p-3"><p className="font-semibold">{workplace.name}</p><p className="text-body-sm text-muted-foreground">Pickup · everyone boards here</p></li>}
                {stops.map((s, i) => {
                  const people = atStop(s.name);
                  return (
                    <li key={`${s.name}-${i}`} className="flex gap-3 pb-4 last:pb-0">
                      <span className="flex flex-col items-center">
                        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-border bg-secondary text-caption font-bold">{i + 1}</span>
                        {i < stops.length - 1 && <span className="mt-1 w-px flex-1 bg-border" aria-hidden="true" />}
                      </span>
                      <div className="min-w-0 flex-1 pt-0.5">
                        <p className="flex items-baseline justify-between gap-2 font-semibold"><span>{s.name}</span>{planned.has(s.key) && <span className="shrink-0 text-body-sm tabular-nums text-muted-foreground">{clockText(planned.get(s.key))}</span>}</p>
                        <p className="text-body-sm text-muted-foreground">
                          {s.fixed === false ? (home ? "Home drop-off · " : "Pickup stop · ") : ""}{people.length > 0 ? `${people.length} ${home ? "drop-off" : "pickup"}${people.length === 1 ? "" : "s"}` : home ? "No drop-offs" : "No pickups"}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </>
          )}
        </Section>
      )}

        </DialogContent>
      </Dialog>}

      {hasContacts && (
        <Section title="Call for help" icon={Phone}>
          <ul className="space-y-2">
            <ContactRow label="Dispatch" phone={contacts?.dispatch_phone} />
            <ContactRow label="Manager" phone={contacts?.manager_phone} />
          </ul>
        </Section>
      )}
    </div>
  );
}