import React, { useMemo, useState, useEffect } from "react";
import { Navigation, Users, ChevronRight, MessageCircle, MapPinned } from "lucide-react";
import useDriverLandscape from "@/hooks/useDriverLandscape";
import DriverLandscapeDrive from "./DriverLandscapeDrive";
import LiteMap from "@/components/LiteMap";
import { clearNavTarget, getNavTarget, setNavTarget, onNavTarget } from "@/lib/navTarget";
import { Button } from "@/components/ui/button";
import { routeProgress } from "@/components/TripProgress";
import { roadStopsOf, busOnRoad, nextRoadStopIndex } from "@/lib/roadStops";
import { sortStops } from "@/components/passenger/passengerState";
import { StatusStrip } from "./cockpit/CockpitParts";
import SosButton from "./SosButton";

// Presentation only: existing session, shift and tracking handlers own all writes.
import { clockText, minutesNow } from "../../../base44/shared/staffSchedule.ts";
import { lateness } from "@/lib/scheduledRun";
const MAP_STYLE_KEY="tt-driver-map-style-v2";
export default function DriverPortraitDrive({session,vehicle,nav,sharing,shiftActive,directionControl,shiftControl,trackingButton,
 statusItems,attention,panelTop,panelBottom,mapOpen=false,navigationMap,onCloseNavigation,onOpenNavigation,onOpenPassengers,onOpenStops,onOpenMessages,onReportIncident,invoke}) {
 const landscape=useDriverLandscape();
 // Street by default (10 Dec 2026): satellite photos of Grenada are often
 // cloud-covered. A driver's own choice is kept; the key is new so every tablet
 // starts on Street once.
 const [mapStyle,setMapStyle]=useState(()=>{try{return localStorage.getItem(MAP_STYLE_KEY) || "streets";}catch{return "streets";}});
 const changeMapStyle=value=>{setMapStyle(value);try{localStorage.setItem(MAP_STYLE_KEY,value);}catch{/* storage optional */}};
 const [pickedStop,setPickedStop]=useState(null);
 const [choosing,setChoosing]=useState(false);
 const [target,setTarget]=useState(getNavTarget);
 useEffect(()=>onNavTarget(setTarget),[]);
 const home=session?.trip_direction==="to_home";
 const stops=useMemo(()=>{
  const raw=roadStopsOf(session) || sortStops(session?.route?.stops).filter(s=>s.lat!=null&&s.lng!=null);
  const wp=session?.workplace;
  if(home || wp?.lat==null || wp?.lng==null || raw.some(s=>Math.abs(s.lat-wp.lat)<.00001&&Math.abs(s.lng-wp.lng)<.00001))return raw;
  return [...raw,{...wp,key:"company-destination",fixed:true,riders:[],along:Math.max(0,...raw.map(s=>Number(s.along)||0))+500}];
 },[session?.route,session?.road_stops,session?.workplace,home]);
 const fresh=vehicle?.current_lat!=null && Date.now()-Date.parse(vehicle?.last_location_update || "")<120000;
 const index=useMemo(()=>{
  if(!sharing || !fresh)return 0;
  const roadIndex=nextRoadStopIndex(stops,busOnRoad(session?.route,vehicle.current_lat,vehicle.current_lng));
  return roadIndex ?? routeProgress(stops,vehicle.current_lat,vehicle.current_lng)?.nextIndex ?? 0;
 },[stops,session?.route,vehicle?.current_lat,vehicle?.current_lng,sharing,fresh]);
 const next=nav?.nextStop || stops[index] || null;
 const atWork=home && session?.workplace && !sharing;
 const targetStop=target && stops.find(s=>Math.abs(s.lat-target.lat)<.00001 && Math.abs(s.lng-target.lng)<.00001);
 const focus=target ? {...targetStop,...target} : (atWork?session.workplace:next);
 const stopIndex=focus ? stops.findIndex(s=>Math.abs(s.lat-focus.lat)<.00001 && Math.abs(s.lng-focus.lng)<.00001) : -1;
 const count=focus?.riders?.filter(r=>!session?.staff?.find(s=>s.id===r.ref)?.skip_pickup_today).length;
 // Navigate: a stop the driver chose, or the company (not a route stop), is
 // pinned as the destination. Otherwise the map takes the next stop from where
 // the bus really is, along the drawn road (a pinned stop would skip the road,
 // and the stop shown here is only a guess until tracking starts).
 const navigate=()=>{if(focus && (target || stopIndex<0))setNavTarget(focus);else clearNavTarget();onOpenNavigation(true);};
 const overviewMap = <section className={`dk-overview-map${mapOpen?" dk-inline-navigating":""}`} aria-label="Route overview">
    <div className="h-full" style={{display:mapOpen?"none":"block"}}><LiteMap vehicles={vehicle?.current_lat!=null?[landscape ? {...vehicle,image_url:vehicle.image_url || "/images/driver-minibus.svg",marker_plain:true,marker_size:52,marker_label:""} : vehicle]:[]} stops={landscape ? stops.map((s,i)=>({...s,number:i+1})) : stops} mapStyle={mapStyle} alwaysShowRecenter={landscape} showEngineLabel={!landscape} road={session?.route?.path?.map(p=>[p.lng,p.lat])} height="100%" fill followUser={vehicle?.current_lat!=null && vehicle?.current_lng!=null} userLocation={vehicle?.current_lat!=null && vehicle?.current_lng!=null ? {lat:vehicle.current_lat,lng:vehicle.current_lng} : null} showUserDot={false} autoRecenterMs={5000} onStopClick={stop=>{setPickedStop(stop);setChoosing(true);}}/></div>
    {navigationMap && <div className="absolute inset-0" aria-label="Driver navigation map" style={{display:mapOpen?"block":"none"}}>{navigationMap(mapStyle)}</div>}
    <div className="dk-map-style-controls" aria-label="Driver map style"><button type="button" aria-pressed={mapStyle==="streets"} onClick={()=>changeMapStyle("streets")}>Street</button><button type="button" aria-pressed={mapStyle==="satellite"} onClick={()=>changeMapStyle("satellite")}>Satellite</button>{mapOpen&&<button type="button" onClick={onCloseNavigation}>Back to journey</button>}</div>
    {!landscape && <span className="dk-map-hint">Tap a stop to choose it</span>}
   </section>;
 const stopChooser = choosing && <div className="dk-stop-sheet-backdrop" onClick={()=>setChoosing(false)}><section className="dk-stop-sheet" role="dialog" aria-modal="true" aria-label="Choose next stop" onClick={e=>e.stopPropagation()}>
  <h2>{pickedStop?.name || "Change stop"}</h2>
  {pickedStop ? <><p>Choose your next stop</p><Button onClick={()=>{setNavTarget(pickedStop,{navigate:false});setChoosing(false);}}>Make this my next stop</Button><Button variant="outline" onClick={()=>{setNavTarget(pickedStop);setChoosing(false);onOpenNavigation();}}><Navigation/>Navigate here</Button></> : <div className="dk-stop-options">{stops.length?stops.map((stop,i)=><Button key={stop.key || i} variant="outline" onClick={()=>setPickedStop(stop)}>{stop.name || "Stop "+(i+1)}</Button>):<p>No stops assigned to this bus.</p>}<Button variant="outline" onClick={()=>{setChoosing(false);onOpenStops();}}>All stops & pickup tools</Button></div>}
  <Button variant="ghost" onClick={()=>setChoosing(false)}>Cancel</Button>
 </section></div>;
 if(landscape) return <DriverLandscapeDrive session={session} vehicle={vehicle} focus={focus} count={count} stops={stops} stopIndex={stopIndex} map={overviewMap} stopChooser={stopChooser} home={home} atWork={atWork} target={target} sharing={sharing} shiftActive={shiftActive} directionControl={directionControl} shiftControl={shiftControl} trackingButton={trackingButton} statusItems={statusItems} attention={attention} panelTop={panelTop} panelBottom={panelBottom} onNavigate={navigate} onChangeStop={()=>{setPickedStop(null);setChoosing(true);}} onOpenPassengers={onOpenPassengers} onOpenStops={onOpenStops} onReportIncident={onReportIncident} invoke={invoke}/>;
 return <div className="dk-drive-frame"><div className="dk-drive-scroll">
  <div className="dk-content">
   <h1 className="sr-only">Your journey</h1>
   {directionControl}
   <section className="dk-simple-next" aria-label="Next stop">
    <small>{atWork && !target?"Company pickup":home?"Next drop-off":"Next pickup"}</small>
    <h2>{focus?.name || (stops.length?"Route complete":"No route assigned")}</h2>
    <p>{sharing && fresh && nav?.remainingS!=null && nav?.nextStop?.lat===focus?.lat && nav?.nextStop?.lng===focus?.lng ? Math.max(1,Math.round(nav.remainingS/60))+" min away" : target?"Selected next stop":count!=null?count+" assigned to this stop":focus?"Ready to navigate":"Ask dispatch to assign a route"}</p>
    {focus?.planned_minute!=null && !target && <p className="dk-planned">Planned {clockText(focus.planned_minute)} · {lateness(focus.planned_minute,minutesNow())}</p>}
    <div className="dk-next-actions"><Button onClick={navigate} disabled={!focus}><Navigation/>Navigate</Button><Button variant="outline" onClick={()=>{setPickedStop(null);setChoosing(true);}}><MapPinned/>Change stop</Button></div>
   </section>
   {overviewMap}
   <p className="dk-simple-shift">{shiftActive?"Shift active":"Off shift"} · {vehicle?.name}{sharing?" · Sharing location":""}</p>
   {(panelTop || attention.length>0) && <section className="dk-attention" aria-label="Needs attention">{attention}{panelTop}</section>}

   <details className="dk-details"><summary>Trip details<ChevronRight/></summary><div><p>{session?.occupancy ?? 0} on board{vehicle?.capacity?" · "+vehicle.capacity+" seats":""}</p><Button variant="outline" onClick={onOpenPassengers}><Users/>Passengers</Button><StatusStrip items={statusItems}/><Button variant="outline" onClick={onOpenStops}>All stops & pickup tools</Button>{panelBottom}<Button variant="outline" onClick={onReportIncident}>Report an incident</Button></div></details>
  </div></div><div className="dk-fixed-controls"><div className="dk-drive-controls" aria-label="Driving controls">{!shiftActive && shiftControl}{trackingButton}{shiftActive && shiftControl}</div>
   <div className="dk-drive-footer"><Button variant="ghost" onClick={onOpenMessages}><MessageCircle/>Messages</Button><SosButton vehicle={vehicle} invoke={invoke} emergencyContacts={session?.emergency_contacts} driverName={session?.driver_name} compact/></div>
  </div>
 {stopChooser}
 </div>;
}
