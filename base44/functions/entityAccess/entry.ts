import { durableCreate } from '../../shared/durableOperation.ts';
import { validStoredValues } from '../../shared/customFields.ts';
import { ADMIN_READ_SPECS } from '../../shared/adminReadSpecs.ts';
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import { assignedAccessRole } from '../../shared/accessRoles.ts';
import { retry429 } from '../../shared/retry429.ts';
import { assignedBusId } from '../../shared/assignedBus.ts';
import { stopSharingLeftBus } from '../../shared/busLeft.ts';
import { hasMainAdminSwitch, isMainAdmin, otherMainAdmins, MAIN_ADMINS_ONLY } from '../../shared/mainAdmin.ts';
import { checkOperatorLinks, operatorOf, operatorPaused, OPERATOR_PAUSED, splitByOperator } from '../../shared/operators.ts';
const ENTITY_FIELDS = {"Company": ["name", "logo_url", "phone", "access_code", "service_types", "description", "boss_phone", "secretary_phone"], "AuditLog": ["actor_email", "actor_name", "actor_role", "action", "entity", "record_id", "summary", "changes", "page", "card_uid", "status"], "Vehicle": ["capacity", "company_id", "company_name", "current_lat", "current_lng", "current_odometer", "driver_email", "driver_name", "driver_pin", "entry_code", "heading", "image_url", "last_location_update", "last_ping_logged_at", "name", "near_stop_id", "plate_number", "remote_tracking_lock", "route_id", "speed", "status", "tracking_active", "trail", "type", "wired_gps_connected", "fleet_number", "make", "model", "year", "vin", "engine", "transmission", "hours", "fuel_type", "last_inspection_date", "in_service", "model_3d", "trip_direction", "return_pickup_state"], "Trip": ["vehicle_id", "vehicle_name", "plate_number", "route_id", "route_name", "company_id", "company_name", "driver_email", "driver_name", "passenger_name", "passenger_phone", "pickup_name", "pickup_lat", "pickup_lng", "dropoff_name", "dropoff_lat", "dropoff_lng", "scheduled_time", "status", "started_at", "arrived_at", "completed_at", "pickup_signature_url", "pickup_signed_by", "pickup_signed_at", "dropoff_signature_url", "dropoff_signed_by", "dropoff_signed_at"], "InspectionResult": ["vehicle_id", "vehicle_name", "company_id", "company_name", "inspection_name", "section_name", "inspection_item", "condition", "fault_found", "fault_description", "photo_url", "repair_required", "notes", "inspector_id", "inspector_name", "inspection_date"], "GroupMessage": ["vehicle_id", "vehicle_name", "company_id", "company_name", "channel", "sender_role", "sender_name", "text", "message_type", "media_url", "edited"], "MaintenanceSettings": ["auto_create_faults", "maintenance_reminder_days", "enable_photo_attachments", "inspection_reminder_days"], "Advertisement": ["title", "message", "image_url", "link", "active", "order"], "PushToken": ["token", "email", "device_id", "role", "company_id"], "LocationPing": ["company_id", "lat", "lng", "recorded_at", "speed", "vehicle_id"], "FrontDeskSignIns": ["full_name", "company_name", "reason", "signature_url", "signed_at"], "ClientError": ["message", "stack", "url", "user_email", "user_role", "user_agent", "source", "device_id", "emailed"], "Driver": ["full_name", "email", "phone", "photo_url", "company_id", "company_name", "employee_id", "nfc_card_uid"], "DriverShift": ["vehicle_id", "vehicle_name", "company_id", "company_name", "driver_name", "driver_email", "device_id", "started_at", "ended_at", "duration_minutes", "notes"], "NfcCard": ["card_uid", "card_type", "holder_type", "holder_source", "holder_id", "holder_name", "employee_id", "role", "assigned_vehicle", "company_id", "company_name", "access_level", "issue_date", "expiry_date", "issued_by", "is_active", "revoked_at", "revoked_by", "revoke_reason"], "Broadcast": ["type", "title", "message", "vehicle_name", "company_id", "company_name", "driver_name", "driver_email", "is_reply", "vehicle_id", "return_pickup"], "KioskDevice": ["company_id", "company_name", "device_info", "update_requested_at", "directory_sent_at", "app_health", "helper_health", "native_tracking_health", "kiosk_type", "label", "last_seen", "paired", "pairing_code", "status", "vehicle_id", "vehicle_name", "pairing_expires_at"], "Route": ["company_id", "company_name", "name", "type", "stops", "active", "path", "path_via", "pickup_merge_m"], "Inspection": ["driver_name", "driver_email", "vehicle_id", "vehicle_name", "company_id", "company_name", "date", "status", "checklist", "odometer_reading", "fuel_level", "needs_service", "service_notes", "template_id", "template_name", "trigger", "results"], "RouteTravelTimes": ["route_id", "route_name", "company_id", "legs", "dwells", "leg_samples", "pings_used", "vehicles_used", "days", "learned_at"], "Fault": ["vehicle_id", "vehicle_name", "company_id", "company_name", "title", "description", "source", "inspection_id", "severity", "status", "photo_url", "repair_required", "reported_by", "resolved_date"], "StaffCheckIn": ["staff_name", "staff_picture_url", "card_tag", "status", "boarded_at", "company_id", "company_name", "vehicle_id", "vehicle_name", "check_in_method"], "CardHolder": ["full_name", "employee_id", "role", "assigned_vehicle", "company_id", "company_name", "notes"], "DrivingEvent": ["company_id", "company_name", "driver_email", "driver_name", "lat", "lng", "occurred_at", "speed_after_kmh", "speed_before_kmh", "type", "vehicle_id", "vehicle_name"], "DriverDocument": ["driver_id", "driver_name", "company_id", "kind", "file_uri", "file_name", "document_number", "expiry_date", "notes"], "VehicleDocument": ["vehicle_id", "vehicle_name", "company_id", "kind", "file_uri", "file_name", "document_number", "expiry_date", "notes"], "Part": ["company_id", "company_name", "part_name", "oem_number", "aftermarket_number", "vehicle_compatibility", "category", "quantity_in_stock", "unit_price", "supplier", "photo_url"], "User": ["role", "company_id", "display_name", "phone", "photo_url", "home_lat", "home_lng", "home_address", "pickup_lat", "pickup_lng", "pickup_name", "pickup_route_id", "pickup_moved", "work_lat", "work_lng", "nfc_tag_id", "access_code", "one_time_code", "one_time_code_expires_at", "whatsapp_linked", "skip_pickup_today", "skip_pickup_until", "late_snooze_active", "late_until", "favorite_stop", "stop_alerts", "theme_accent", "employee_id"], "Workplace": ["name", "company_id", "company_name", "lat", "lng"], "Incident": ["vehicle_id", "vehicle_name", "company_id", "company_name", "driver_name", "driver_email", "type", "details", "occurred_at", "status"], "Contact": ["name", "phone", "email", "type", "nfc_card_tag", "access_code", "company_id", "company_name", "pickup_name", "pickup_lat", "pickup_lng", "dropoff_name", "dropoff_lat", "dropoff_lng", "employee_id", "vehicle_id", "vehicle_name"], "LostItemReport": ["company_id", "company_name", "reporter_name", "reporter_email", "contact", "vehicle_name", "description", "status", "admin_notes"], "InspectionTemplate": ["name", "category", "company_id", "company_name", "frequency_days", "audience", "driver_trigger", "driver_days", "driver_times", "driver_vehicle_ids", "xray_layout", "driver_from_time", "driver_required", "driver_sent_at", "sections"], "MaintenanceSchedule": ["vehicle_id", "vehicle_name", "company_id", "company_name", "service_type", "due_type", "interval_km", "interval_days", "last_service_mileage", "last_service_date", "status", "assigned_mechanic_id", "assigned_mechanic_name", "notes"]};
function randomAccessCode() {
 const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let code='';
 while(code.length<12){const byte=crypto.getRandomValues(new Uint8Array(1))[0];if(byte<Math.floor(256/alphabet.length)*alphabet.length)code+=alphabet[byte%alphabet.length];}
 return code;
}
async function uniqueAccessCode(db,entity,field) {
 // Sequential collision detection only. Concurrent uniqueness needs atomic storage.
 for(let i=0;i<50;i++) {const code=randomAccessCode();if(!(await db[entity].filter({[field]:code},'-created_date',1)).length)return code;}
 fail(503,'Could not allocate a unique code');
}
ENTITY_FIELDS.KioskDevice.push('display_layout');
// A driver's own phone (store app): belongs to a driver; the phone picks the bus.
ENTITY_FIELDS.KioskDevice.push('personal', 'driver_id', 'driver_name');
const MAINTENANCE = new Set(["Vehicle", "Fault", "Inspection", "InspectionResult", "InspectionTemplate", "Part", "MaintenanceSchedule", "MaintenanceSettings", "VehicleGuide", "GuideFact", "GuideDocument", "PartDiagram", "PartInterchange", "CatalogueGroup", "TorqueSpec", "WorkshopVehicle", "WorkshopJob", "WorkshopJobPart"]);

for(const name of ['InspectionResult','Fault']) ENTITY_FIELDS[name].push('client_request_id');
ENTITY_FIELDS.GroupMessage.push('sender_id','sender_email');
ENTITY_FIELDS.LostItemReport.push('reporter_id');
ENTITY_FIELDS.Company.push('access_code_expires_at');
ENTITY_FIELDS.Advertisement.push('company_id');
// Driver phone app: the access switch, and the private photos a driver sends
// with a problem report (written only by the driverPhone function).
ENTITY_FIELDS.Driver.push('phone_app_access','username','auth_user_id','must_change_password');
ENTITY_FIELDS.Incident.push('photo_uris','source');
// Admin lists: hide a record without deleting it (administrators only, below).
const HIDEABLE=['Fault','Incident','Trip','InspectionResult','Broadcast','LostItemReport'];
for(const name of HIDEABLE) ENTITY_FIELDS[name].push('hidden_at');
// The operator's own fields on jobs and passengers (shared/customFields.ts).
for(const name of ['Trip','Contact']) ENTITY_FIELDS[name].push('custom_values');
ENTITY_FIELDS.DriverShift.push('started_with','ended_with');
ENTITY_FIELDS.Vehicle.push('backup_gps_driver_email','backup_gps_since','road_next_stop','driver_id');
// The latest Wi-Fi/hotspot command's status for Admin → Kiosk tablets (never the command itself, which can hold a Wi-Fi password).
ENTITY_FIELDS.KioskDevice.push('network_status');
ENTITY_FIELDS.KioskDevice.push('control_status');
// Boarding tablets: what the reader records, and whether taps need an open shift.
ENTITY_FIELDS.KioskDevice.push('reader_mode','require_active_trip','nfc_spot');
// Driver tablets: GPS module or the tablet's own GPS, chosen in Admin → Kiosk tablets.
ENTITY_FIELDS.KioskDevice.push('gps_source');
// A tap's person, run and review flag (written by kioskCheckIn only).
ENTITY_FIELDS.StaffCheckIn.push('person_key','run_key','shift_id','review_reason','saved_offline');
// Why a card is or isn't working (active, suspended, lost, revoked, replaced).
ENTITY_FIELDS.NfcCard.push('status');
// Help a passenger asks for when boarding, shown to their driver.
ENTITY_FIELDS.User.push('boarding_note');
// Admin → App errors: what happened before an error, and marking it fixed.
ENTITY_FIELDS.ClientError.push('area','context','breadcrumbs','status','resolved_at','resolved_by');
// Jobs dispatch gives a bus. The signatures (and where and by how many guests
// they were given) come from the driver tablet only, and the invoice a job is
// on from billing only.
const JOB_SIGNATURE_FIELDS=['pickup_signature_uri','pickup_signed_role','pickup_signed_guests','pickup_signed_lat','pickup_signed_lng','pickup_signature_request_id','dropoff_signature_uri','dropoff_signed_role','dropoff_signed_guests','dropoff_signed_lat','dropoff_signed_lng','dropoff_signature_request_id'];
ENTITY_FIELDS.Trip.push('job_type','client_id','client_name','pickup_address','dropoff_address','flight_number','flight_time','guests','luggage','notes','stops','end_time','price','currency','cancelled_at','invoice_id','invoice_number',...JOB_SIGNATURE_FIELDS);
// A job dispatch shows in the bus company's portal (see busSharing below).
ENTITY_FIELDS.Trip.push('shared_with_company');
// Saved places, clients and invoices for jobs. None is a company list, so only
// an administrator can read or change them.
ENTITY_FIELDS.Place=['company_id','name','kind','address','lat','lng','notes','favorite'];
ENTITY_FIELDS.Client=['company_id','name','kind','contact_name','email','phone','address','currency','notes','prices'];
// Rides asked for on the public website. Only an administrator reads them;
// they change only through the bookingRequest function, which emails the customer.
ENTITY_FIELDS.BookingRequest=['service','requested_time','pickup','dropoff','guests','luggage','flight_number','name','phone','email','notes','status','trip_id','decline_reason','handled_by','handled_at','tracking_sent_at','company_id','company_name','requested_by_id'];
ENTITY_FIELDS.Invoice=['company_id','company_name','client_id','client_name','client_email','client_address','number','period_start','period_end','issued_at','due_date','lines','total','currency','status','sent_at','paid_at','voided_at','notes'];
// Bus library (Admin → Bus library): fleet-wide pages per bus model, their
// facts and manuals. No company owns them: administrators and mechanics only
// (they are in MAINTENANCE), and only administrators delete.
ENTITY_FIELDS.VehicleGuide=['make','model','generation','year_from','year_to','engines','market','summary','starter_key'];
ENTITY_FIELDS.GuideFact=['guide_id','section','label','value','detail','applies_to','interval_km','interval_months','source_name','source_link','status','checked_by','checked_at','sort_order'];
ENTITY_FIELDS.GuideDocument=['guide_id','title','kind','file_uri','file_name','notes'];
// Parts catalogue: pictures of a model's parts with numbered pins (shown on
// its library page), other numbers that can replace a part, and on each part
// the models it fits, when to warn of low stock and where it is kept.
ENTITY_FIELDS.PartDiagram=['guide_id','title','system','image_url','drawing_key','catalogue_link','notes','pins','sort_order','catalogue_group_id'];
ENTITY_FIELDS.PartInterchange=['part_number','alt_number','alt_brand','kind','applies_to','notes','source_name','source_link','status','checked_by','checked_at'];
ENTITY_FIELDS.Part.push('guide_ids','min_stock','bin_location');
// The maker's catalogue: a diagram's parts as listed by Toyota or Nissan,
// pasted in from Partsouq (the drawing itself is not kept; link opens it).
ENTITY_FIELDS.CatalogueGroup=['guide_id','vehicle_id','model_code','category','code','title','detail','link','parts','notes','sort_order'];
// The Workshop app: how tight each bolt goes on a model, and the vehicles
// the workshop looks after that aren't fleet buses (the owner's cars), kept
// apart from Vehicle so they never reach the fleet, kiosk or company screens.
ENTITY_FIELDS.TorqueSpec=['guide_id','system','item','size','nm','stages','sequence','new_bolt','thread_lock','applies_to','source_name','source_link','status','checked_by','checked_at','sort_order'];
ENTITY_FIELDS.WorkshopVehicle=['name','make','model','year','engine','transmission','vin','plate_number','notes'];
// Workshop jobs: the work done on a bus or workshop car, and the parts used.
// The database takes a part from the shelf off its stock as it is saved, and
// puts it back when removed (supabase/migrations/*_workshop_job_stock.sql).
ENTITY_FIELDS.WorkshopJob=['vehicle_kind','vehicle_id','vehicle_name','guide_id','title','symptom','fault_codes','fault_id','status','steps','fix','notes','odometer','done_at','done_by'];
ENTITY_FIELDS.WorkshopJobPart=['job_id','part_id','part_name','part_number','qty','from_stock'];
const ADMIN_ONLY_FIELDS={Driver:new Set(['phone_app_access']),Vehicle:new Set(['driver_id']),Trip:new Set(['client_id','client_name','price','currency','shared_with_company'])};
for(const name of HIDEABLE) (ADMIN_ONLY_FIELDS[name] ||= new Set()).add('hidden_at');
const SERVER_ONLY_FIELDS={StaffCheckIn:new Set(['person_key','run_key','shift_id','review_reason','saved_offline']),Driver:new Set(['username','auth_user_id','must_change_password']),Incident:new Set(['photo_uris','source']),KioskDevice:new Set(['recordings_request','support_request','network_status', 'control_status']),Trip:new Set([...JOB_SIGNATURE_FIELDS,'invoice_id','invoice_number'])};
const JOB_TYPES=new Set(['airport_pickup','airport_dropoff','hotel_tour','staff_run','transfer']);
const CURRENCIES=new Set(['XCD','USD']);
const text=(data,field,max)=>{ if(!Object.hasOwn(data,field)||data[field]===null) return; if(typeof data[field]!=='string'||data[field].length>max) fail(400,'Invalid '+field.replace(/_/g,' ')); data[field]=data[field].trim(); };
const wholeNumber=(data,field,max)=>{ if(!Object.hasOwn(data,field)) return; if(data[field]===null||data[field]==='') { data[field]=null; return; } const n=Number(data[field]); if(!Number.isInteger(n)||n<0||n>max) fail(400,'Invalid '+field.replace(/_/g,' ')); data[field]=n; };
const when=(data,field)=>{ if(!Object.hasOwn(data,field)) return; if(data[field]===null||data[field]==='') { data[field]=null; return; } if(typeof data[field]!=='string'||!Number.isFinite(Date.parse(data[field]))) fail(400,'Invalid '+field.replace(/_/g,' ')); };
const point=(lat,lng,what)=>{ if(lat==null&&lng==null) return; const a=Number(lat),b=Number(lng); if(lat==null||lng==null||!Number.isFinite(a)||!Number.isFinite(b)||Math.abs(a)>90||Math.abs(b)>180) fail(400,'Invalid '+what+' location'); };
function cleanJob(data) {
 if(Object.hasOwn(data,'job_type')&&data.job_type!==null&&!JOB_TYPES.has(data.job_type)) fail(400,'Invalid job type');
 for(const [field,max] of [['client_id',100],['client_name',120],['pickup_address',300],['dropoff_address',300],['flight_number',20],['notes',2000]]) text(data,field,max);
 for(const [field,max] of [['guests',500],['luggage',500]]) wholeNumber(data,field,max);
 for(const field of ['flight_time','end_time','cancelled_at']) when(data,field);
 point(data.pickup_lat,data.pickup_lng,'pickup');point(data.dropoff_lat,data.dropoff_lng,'drop-off');
 if(Object.hasOwn(data,'price')&&data.price!==null&&data.price!=='') {
  const price=Number(data.price);
  if(!Number.isFinite(price)||price<0||price>10_000_000) fail(400,'Invalid price');
  data.price=Math.round(price*100)/100;
 } else if(Object.hasOwn(data,'price')) data.price=null;
 if(Object.hasOwn(data,'currency')&&data.currency!==null&&!CURRENCIES.has(data.currency)) fail(400,'Invalid currency');
 if(Object.hasOwn(data,'stops')) {
  const stops=data.stops??[];
  if(!Array.isArray(stops)||stops.length>30) fail(400,'A tour can have up to 30 stops');
  data.stops=stops.map(s=>{
   if(!s||typeof s!=='object'||typeof s.name!=='string'||!s.name.trim()||s.name.length>120||(s.address!=null&&(typeof s.address!=='string'||s.address.length>300))) fail(400,'Invalid tour stop');
   point(s.lat,s.lng,'tour stop');
   const stop={name:s.name.trim(),address:s.address||'',lat:s.lat==null?null:Number(s.lat),lng:s.lng==null?null:Number(s.lng)};
   if(typeof s.reached_at==='string'&&Number.isFinite(Date.parse(s.reached_at))) stop.reached_at=s.reached_at;
   return stop;
  });
 }
}
function cleanPlace(data,existing) {
 if(!existing&&(typeof data.name!=='string'||!data.name.trim())) fail(400,'A place needs a name');
 for(const [field,max] of [['name',120],['address',300],['notes',1000]]) text(data,field,max);
 if(Object.hasOwn(data,'kind')&&!['airport','hotel','taxi_stand','attraction','business','other'].includes(data.kind)) fail(400,'Invalid kind of place');
 if(Object.hasOwn(data,'lat')!==Object.hasOwn(data,'lng')) fail(400,'Place coordinates must be supplied together');
 point(data.lat,data.lng,'place');
 if(Object.hasOwn(data,'favorite') && typeof data.favorite !== 'boolean') fail(400,'Invalid favourite setting');
}
function cleanClient(data,existing) {
 if(!existing&&(typeof data.name!=='string'||!data.name.trim())) fail(400,'A client needs a name');
 for(const [field,max] of [['name',120],['contact_name',120],['email',200],['phone',40],['address',300],['notes',2000]]) text(data,field,max);
 if(data.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) fail(400,'Invalid email');
 if(Object.hasOwn(data,'kind')&&!['hotel','company','tour_operator','person','other'].includes(data.kind)) fail(400,'Invalid kind of client');
 if(Object.hasOwn(data,'currency')&&!CURRENCIES.has(data.currency)) fail(400,'Invalid currency');
 // Price list: a price per kind of job, 0 to 100,000, two decimals.
 if(Object.hasOwn(data,'prices')) {
  const p=data.prices;
  if(p!==null&&(typeof p!=='object'||Array.isArray(p))) fail(400,'Invalid price list');
  const out={};
  for(const [k,v] of Object.entries(p||{})) {
   if(!JOB_TYPES.has(k)) fail(400,'Invalid price list');
   if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>100000) fail(400,'Invalid price');
   out[k]=Math.round(v*100)/100;
  }
  data.prices=out;
 }
}
// Bus library. Text is bounded, a source is an https address or nothing, and
// a manual is a private file uploaded in the app (as the upload's reply gave
// it: the stored reference or its signed link). Who checked a fact, and when,
// is the server's to say: marking it checked or wrong records the person, and
// a fact whose answer changes goes back to unchecked unless the same save says
// otherwise.
const GUIDE_SECTIONS=new Set(['specs','fluids','service','tyres','electrical','filters','torque','problems','recalls','notes']);
const FACT_STATUSES=new Set(['unchecked','checked','wrong']);
const DOCUMENT_KINDS=new Set(['owners_manual','workshop_manual','parts_list','bulletin','other']);
const FACT_ANSWER=['label','value','detail','applies_to','interval_km','interval_months'];
const TORQUE_SYSTEMS=new Set(['wheels_brakes','suspension_steering','engine','cooling','fuel','gearbox_axle','body_electrical']);
const TORQUE_ANSWER=['item','size','nm','stages','sequence','new_bolt','thread_lock','applies_to'];
const UPLOAD_PATH='uploads/\\d{4}-\\d{2}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.[a-z0-9]{1,8}';
const UPLOADED_REF=new RegExp('^storage://private/'+UPLOAD_PATH+'$');
const UPLOADED_LINK=new RegExp('^https://[a-z0-9-]+\\.supabase\\.co/storage/v1/object/sign/private/'+UPLOAD_PATH+'\\?[^\\s]+$');
function guideYear(data,field) {
 if(!Object.hasOwn(data,field)) return;
 if(data[field]===null||data[field]==='') { data[field]=null; return; }
 const n=Number(data[field]);
 if(!Number.isInteger(n)||n<1950||n>2100) fail(400,'Invalid '+field.replace(/_/g,' '));
 data[field]=n;
}
function guideAmount(data,field,max) {
 if(!Object.hasOwn(data,field)) return;
 if(data[field]===null||data[field]==='') { data[field]=null; return; }
 const n=Number(data[field]);
 if(!Number.isFinite(n)||n<0||n>max) fail(400,'Invalid '+field.replace(/_/g,' '));
 data[field]=n;
}
// Marking a record checked or wrong records who and when; a record whose
// answer changes goes back to unchecked unless the same save says otherwise.
function stampChecked(data,existing,user,answer) {
 if(Object.hasOwn(data,'status')&&!FACT_STATUSES.has(data.status)) fail(400,'Invalid status');
 delete data.checked_by;delete data.checked_at;
 const before=existing?.status||'unchecked';
 const answerChanged=!!existing&&answer.some(f=>Object.hasOwn(data,f)&&(data[f]??'')!==(existing[f]??''));
 const status=Object.hasOwn(data,'status')?data.status:answerChanged?'unchecked':before;
 if(existing&&status===before&&!answerChanged) return;
 data.status=status;
 if(status==='unchecked') { data.checked_by='';data.checked_at=null; }
 else { data.checked_by=user.full_name||user.email||'';data.checked_at=new Date().toISOString(); }
}
function httpsLink(data,field) {
 text(data,field,2000);
 if(data[field]&&!/^https:\/\/\S+$/i.test(data[field])) fail(400,'Links must start with https://');
}
// A library page that exists, looked up once per request (a batch of facts).
async function guideExists(db,ctx,id) {
 if(typeof id!=='string'||!id) return false;
 if(!ctx.guides) ctx.guides=new Map();
 if(!ctx.guides.has(id)) ctx.guides.set(id,db.VehicleGuide.get(id).catch(()=>null));
 return !!(await ctx.guides.get(id));
}
const partKey=(value)=>String(value??'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const INTERCHANGE_KINDS=new Set(['newer_genuine','older_genuine','aftermarket']);
// The guide drawings built into the app (src/assets/diagrams).
const GUIDE_DRAWINGS=new Set(['oil-filter','fuel-filter','air-filter','front-brakes','rear-brakes','front-suspension','cooling','drive-belt']);
async function cleanGuideRecord(db,ctx,name,data,existing) {
 const user=ctx.user;
 if(name==='VehicleGuide') {
  for(const field of ['make','model']) {
   if((!existing||Object.hasOwn(data,field))&&(typeof data[field]!=='string'||!data[field].trim())) fail(400,'A library page needs a make and model');
  }
  for(const [field,max] of [['make',60],['model',60],['generation',120],['engines',300],['market',120],['summary',4000],['starter_key',60]]) text(data,field,max);
  guideYear(data,'year_from');guideYear(data,'year_to');
  const from=Object.hasOwn(data,'year_from')?data.year_from:existing?.year_from;
  const to=Object.hasOwn(data,'year_to')?data.year_to:existing?.year_to;
  if(from!=null&&to!=null&&from>to) fail(400,'The first year must come before the last');
  if(data.starter_key&&!/^[a-z0-9-]{1,60}$/.test(data.starter_key)) fail(400,'Invalid starter key');
  return;
 }
 if(name==='PartInterchange') {
  for(const field of ['part_number','alt_number']) {
   if((!existing||Object.hasOwn(data,field))&&(typeof data[field]!=='string'||!partKey(data[field]))) fail(400,'Give both part numbers');
  }
  for(const [field,max] of [['part_number',60],['alt_number',60],['alt_brand',60],['applies_to',200],['notes',1000],['source_name',200]]) text(data,field,max);
  httpsLink(data,'source_link');
  if(Object.hasOwn(data,'kind')&&!INTERCHANGE_KINDS.has(data.kind)) fail(400,'Invalid kind of replacement');
  const a=Object.hasOwn(data,'part_number')?data.part_number:existing?.part_number, b=Object.hasOwn(data,'alt_number')?data.alt_number:existing?.alt_number;
  if(partKey(a)===partKey(b)) fail(400,'A part cannot replace itself');
  stampChecked(data,existing,user,['part_number','alt_number','alt_brand','kind','applies_to']);
  return;
 }
 if(name==='WorkshopVehicle') {
  for(const field of ['name','make','model']) {
   if((!existing||Object.hasOwn(data,field))&&(typeof data[field]!=='string'||!data[field].trim())) fail(400,'A workshop vehicle needs a name, make and model');
  }
  for(const [field,max] of [['name',80],['make',60],['model',60],['engine',120],['transmission',60],['vin',40],['plate_number',20],['notes',2000]]) text(data,field,max);
  guideYear(data,'year');
  return;
 }
 // Facts, manuals and part pictures sit on a library page that exists.
 if(!existing||Object.hasOwn(data,'guide_id')) {
  // One look-up per page for a batch of facts (the starter import).
  if(!(await guideExists(db,ctx,data.guide_id))) fail(400,'Library page not found');
 }
 if(name==='GuideFact') {
  if((!existing||Object.hasOwn(data,'label'))&&(typeof data.label!=='string'||!data.label.trim())) fail(400,'A fact needs a label');
  if((!existing||Object.hasOwn(data,'section'))&&!GUIDE_SECTIONS.has(data.section)) fail(400,'Invalid library section');
  for(const [field,max] of [['label',200],['value',500],['detail',4000],['applies_to',200],['source_name',200],['source_link',2000]]) text(data,field,max);
  if(data.source_link&&!/^https:\/\/\S+$/i.test(data.source_link)) fail(400,'A source link must start with https://');
  guideAmount(data,'interval_km',1_000_000);guideAmount(data,'interval_months',240);
  if(Object.hasOwn(data,'sort_order')&&data.sort_order!==null&&!Number.isFinite(Number(data.sort_order))) fail(400,'Invalid order');
  if(Object.hasOwn(data,'status')&&!FACT_STATUSES.has(data.status)) fail(400,'Invalid fact status');
  stampChecked(data,existing,user,FACT_ANSWER);
  return;
 }
 if(name==='PartDiagram') {
  if((!existing||Object.hasOwn(data,'title'))&&(typeof data.title!=='string'||!data.title.trim())) fail(400,'A picture needs a title');
  for(const [field,max] of [['title',120],['system',60],['notes',2000]]) text(data,field,max);
  httpsLink(data,'catalogue_link');
  if(Object.hasOwn(data,'sort_order')&&data.sort_order!==null&&!Number.isFinite(Number(data.sort_order))) fail(400,'Invalid order');
  if(Object.hasOwn(data,'drawing_key')) {
   if(data.drawing_key===null||data.drawing_key==='') data.drawing_key=null;
   else if(!GUIDE_DRAWINGS.has(data.drawing_key)) fail(400,'Unknown guide drawing');
  }
  const guideId=Object.hasOwn(data,'guide_id')?data.guide_id:existing?.guide_id;
  // A photo of one of the maker's catalogue diagrams, on the same model page.
  if(Object.hasOwn(data,'catalogue_group_id')) {
   if(data.catalogue_group_id===null||data.catalogue_group_id==='') data.catalogue_group_id='';
   else {
    if(typeof data.catalogue_group_id!=='string'||data.catalogue_group_id.length>64) fail(400,'Invalid catalogue diagram');
    const group=(await db.CatalogueGroup.filter({id:data.catalogue_group_id},'-created_date',1))[0];
    if(!group||group.guide_id!==guideId) fail(400,'That catalogue diagram is not on this model page');
   }
  }
  if(Object.hasOwn(data,'pins')) data.pins=await cleanPins(db,data.pins,guideId);
  return;
 }
 if(name==='TorqueSpec') {
  if((!existing||Object.hasOwn(data,'item'))&&(typeof data.item!=='string'||!data.item.trim())) fail(400,'Say which bolt it is');
  if((!existing||Object.hasOwn(data,'system'))&&!TORQUE_SYSTEMS.has(data.system)) fail(400,'Invalid part of the vehicle');
  for(const [field,max] of [['item',120],['size',40],['stages',300],['sequence',300],['thread_lock',120],['applies_to',200],['source_name',200]]) text(data,field,max);
  httpsLink(data,'source_link');
  guideAmount(data,'nm',2000);
  if(Object.hasOwn(data,'new_bolt')&&data.new_bolt!==null&&typeof data.new_bolt!=='boolean') fail(400,'Invalid new bolt');
  if(Object.hasOwn(data,'sort_order')&&data.sort_order!==null&&!Number.isFinite(Number(data.sort_order))) fail(400,'Invalid order');
  stampChecked(data,existing,user,TORQUE_ANSWER);
  return;
 }
 if(name==='CatalogueGroup') {
  for(const field of ['code','title']) {
   if((!existing||Object.hasOwn(data,field))&&(typeof data[field]!=='string'||!data[field].trim())) fail(400,'A catalogue diagram needs its number and title');
  }
  for(const [field,max] of [['vehicle_id',64],['model_code',60],['category',120],['code',40],['title',200],['detail',300],['notes',2000]]) text(data,field,max);
  httpsLink(data,'link');
  if(Object.hasOwn(data,'sort_order')&&data.sort_order!==null&&!Number.isFinite(Number(data.sort_order))) fail(400,'Invalid order');
  if(Object.hasOwn(data,'parts')) data.parts=cleanCatalogueParts(data.parts);
  return;
 }
 if(name==='GuideDocument') {
  if((!existing||Object.hasOwn(data,'title'))&&(typeof data.title!=='string'||!data.title.trim())) fail(400,'A document needs a title');
  for(const [field,max] of [['title',200],['file_name',200],['notes',4000]]) text(data,field,max);
  if(Object.hasOwn(data,'kind')&&!DOCUMENT_KINDS.has(data.kind)) fail(400,'Invalid kind of document');
  if(existing&&Object.hasOwn(data,'file_uri')) fail(400,'Add a new file as a new document');
  if(!existing&&!(typeof data.file_uri==='string'&&(UPLOADED_REF.test(data.file_uri)||UPLOADED_LINK.test(data.file_uri)))) fail(400,'Upload the document in the app');
 }
}
// Pins on a part picture: a number, a place on the picture (0 to 1 across
// and down), the part it points at and/or the bolt's torque (one on the same
// model page), and the number it has on the maker's diagram (ref). A pin
// whose part or torque has since been deleted keeps its place and label,
// pointing at nothing.
async function cleanPins(db,pins,guideId) {
 if(pins===null) return [];
 if(!Array.isArray(pins)||pins.length>80) fail(400,'A picture can have up to 80 pins');
 const out=pins.map(pin=>{
  if(!pin||typeof pin!=='object'||Array.isArray(pin)) fail(400,'Invalid pin');
  const n=Number(pin.n), x=Number(pin.x), y=Number(pin.y);
  if(!Number.isInteger(n)||n<1||n>999||!Number.isFinite(x)||!Number.isFinite(y)||x<0||x>1||y<0||y>1) fail(400,'Invalid pin');
  if(pin.part_id!=null&&(typeof pin.part_id!=='string'||pin.part_id.length>64)) fail(400,'Invalid pin');
  if(pin.label!=null&&(typeof pin.label!=='string'||pin.label.length>80)) fail(400,'Invalid pin label');
  if(pin.torque_id!=null&&(typeof pin.torque_id!=='string'||pin.torque_id.length>64)) fail(400,'Invalid pin');
  if(pin.ref!=null&&(typeof pin.ref!=='string'||pin.ref.length>20)) fail(400,'Invalid pin');
  return {n,x:Math.round(x*10000)/10000,y:Math.round(y*10000)/10000,part_id:pin.part_id||'',torque_id:pin.torque_id||'',ref:(pin.ref||'').trim(),label:(pin.label||'').trim()};
 });
 const ids=[...new Set(out.map(p=>p.part_id).filter(Boolean))];
 if(ids.length) {
  const found=new Set((await db.Part.filter({id:{$in:ids}},'-created_date',ids.length)).map(p=>p.id));
  for(const pin of out) if(pin.part_id&&!found.has(pin.part_id)) pin.part_id='';
 }
 const torques=[...new Set(out.map(p=>p.torque_id).filter(Boolean))];
 if(torques.length) {
  const found=new Set((await db.TorqueSpec.filter({id:{$in:torques}},'-created_date',torques.length)).filter(t=>t.guide_id===guideId).map(t=>t.id));
  for(const pin of out) if(pin.torque_id&&!found.has(pin.torque_id)) pin.torque_id='';
 }
 return out;
}
// A catalogue diagram's parts: text only, each field trimmed and capped,
// anything else on a row dropped.
const CATALOGUE_PART_FIELDS=[['ref',20],['number',60],['name',200],['qty',20],['info',300]];
function cleanCatalogueParts(parts) {
 if(parts===null) return [];
 if(!Array.isArray(parts)||parts.length>400) fail(400,'A catalogue diagram can have up to 400 parts');
 return parts.map(row=>{
  if(!row||typeof row!=='object'||Array.isArray(row)) fail(400,'Invalid catalogue part');
  const out={};
  for(const [field,max] of CATALOGUE_PART_FIELDS) {
   const value=row[field]??'';
   if(typeof value!=='string'&&typeof value!=='number') fail(400,'Invalid catalogue part');
   out[field]=String(value).trim().slice(0,max);
  }
  if(!partKey(out.number)&&!out.name) fail(400,'A catalogue part needs a number or a name');
  return out;
 });
}
// A part's models, low-stock level and shelf. Only administrators and
// mechanics see the library, so only they say which models a part fits.
async function cleanPartFields(db,ctx,data) {
 if(Object.hasOwn(data,'guide_ids')) {
  if(!['admin','mechanic'].includes(ctx.user.role)) fail(403,'Administrators and mechanics only');
  const ids=data.guide_ids??[];
  if(!Array.isArray(ids)||ids.length>20||ids.some(id=>typeof id!=='string')) fail(400,'Invalid bus models');
  data.guide_ids=[...new Set(ids)];
  for(const id of data.guide_ids) if(!(await guideExists(db,ctx,id))) fail(400,'Library page not found');
 }
 guideAmount(data,'min_stock',100_000);
 text(data,'bin_location',60);
}
// A fault reported in the app (the Workshop's Report a fault): it needs a bus
// and words; the server copies the bus's name and its company's name and
// says who reported it. (Walk-around faults are written by driverPhone.)
const FAULT_SEVERITIES=new Set(['low','medium','high','critical']);
async function cleanNewFault(db,ctx,data) {
 if(typeof data.vehicle_id!=='string'||!data.vehicle_id) fail(400,'Choose the bus');
 const bus=await db.Vehicle.get(data.vehicle_id).catch(()=>null);
 if(!bus) fail(400,'Bus not found');
 if(typeof data.title!=='string'||!data.title.trim()) fail(400,'Say what the fault is');
 for(const [field,max] of [['title',120],['description',2000]]) text(data,field,max);
 if(Object.hasOwn(data,'severity')&&!FAULT_SEVERITIES.has(data.severity)) fail(400,'Invalid severity');
 const company=bus.company_id?await db.Company.get(bus.company_id).catch(()=>null):null;
 data.vehicle_name=String(bus.name||'').slice(0,120);
 data.company_name=String(company?.name||bus.company_name||'').slice(0,120);
 data.reported_by=String(ctx.user.full_name||ctx.user.email||'').slice(0,120);
}
// A job stays on the vehicle it was started on, and the server copies that
// vehicle's name. Who marked it done, and when, is the server's to say.
const JOB_KINDS=new Set(['bus','car']);
const JOB_STATUSES=new Set(['open','done']);
async function cleanWorkshopJob(db,ctx,data,existing) {
 const user=ctx.user;
 for(const field of ['vehicle_kind','vehicle_id']) if(existing&&Object.hasOwn(data,field)&&data[field]!==existing[field]) fail(400,'A job stays on its vehicle');
 delete data.vehicle_name;delete data.done_at;delete data.done_by;
 const kind=existing?.vehicle_kind??data.vehicle_kind, vehicleId=existing?.vehicle_id??data.vehicle_id;
 if(!existing) {
  if(!JOB_KINDS.has(kind)) fail(400,'Say whether the job is on a bus or a car');
  if(typeof vehicleId!=='string'||!vehicleId) fail(400,'Choose the vehicle');
  const vehicle=await db[kind==='bus'?'Vehicle':'WorkshopVehicle'].get(vehicleId).catch(()=>null);
  if(!vehicle) fail(400,'Vehicle not found');
  data.vehicle_name=String(vehicle.name||'').slice(0,120);
 }
 if((!existing||Object.hasOwn(data,'title'))&&(typeof data.title!=='string'||!data.title.trim())) fail(400,'Say what the job is');
 for(const [field,max] of [['title',120],['symptom',2000],['fault_codes',200],['fix',4000],['notes',4000]]) text(data,field,max);
 wholeNumber(data,'odometer',5_000_000);
 if(Object.hasOwn(data,'guide_id')) {
  if(data.guide_id===null||data.guide_id==='') data.guide_id='';
  else if(!(await guideExists(db,ctx,data.guide_id))) fail(400,'Library page not found');
 }
 if(Object.hasOwn(data,'fault_id')) {
  if(data.fault_id===null||data.fault_id==='') data.fault_id='';
  else {
   const fault=kind==='bus'&&typeof data.fault_id==='string'?await db.Fault.get(data.fault_id).catch(()=>null):null;
   if(!fault||fault.vehicle_id!==vehicleId) fail(400,'That fault is not on this bus');
  }
 }
 if(Object.hasOwn(data,'steps')) {
  const steps=data.steps??[];
  if(!Array.isArray(steps)||steps.length>60) fail(400,'A job can have up to 60 steps');
  data.steps=steps.map(s=>{
   if(!s||typeof s!=='object'||typeof s.text!=='string'||!s.text.trim()||s.text.length>300) fail(400,'Each step needs words, up to 300 characters');
   if(s.done!==undefined&&typeof s.done!=='boolean') fail(400,'Invalid step');
   if(s.torque_id!==undefined&&s.torque_id!==null&&s.torque_id!==''&&(typeof s.torque_id!=='string'||s.torque_id.length>64)) fail(400,'Invalid step');
   return s.torque_id?{text:s.text.trim(),done:s.done===true,torque_id:s.torque_id}:{text:s.text.trim(),done:s.done===true};
  });
  // A step's torque value is one of the job's model's. One from another model,
  // or one since deleted, is dropped (as bolt pins do), so ticking still saves.
  const torques=[...new Set(data.steps.map(s=>s.torque_id).filter(Boolean))];
  if(torques.length) {
   const guideId=Object.hasOwn(data,'guide_id')?data.guide_id:existing?.guide_id;
   const found=guideId?new Set((await db.TorqueSpec.filter({id:{$in:torques}},'-created_date',torques.length)).filter(t=>t.guide_id===guideId).map(t=>t.id)):new Set();
   data.steps=data.steps.map(s=>s.torque_id&&!found.has(s.torque_id)?{text:s.text,done:s.done}:s);
  }
 }
 if(Object.hasOwn(data,'status')&&!JOB_STATUSES.has(data.status)) fail(400,'Invalid job status');
 const before=existing?.status||'open';
 const status=Object.hasOwn(data,'status')?data.status:before;
 if(!existing||status!==before) {
  data.status=status;
  if(status==='done') { data.done_at=new Date().toISOString(); data.done_by=user.full_name||user.email||''; }
  else if(existing) { data.done_at=null; data.done_by=''; }
 }
}
// A part used on a job. While its job is open it can be added, changed or
// removed (a mechanic may remove one too); a done job's parts stay as they
// were until the job is reopened. A part from the shelf must be on the parts
// list and the server copies its name and number; one bought for the job can
// be written in. The stock itself moves in the database.
async function cleanJobPart(db,ctx,data,existing) {
 for(const field of ['job_id','part_id']) if(existing&&Object.hasOwn(data,field)&&(data[field]||'')!==(existing[field]||'')) fail(400,'To use a different part, remove this one and add the right one');
 const jobId=existing?.job_id??data.job_id;
 if(typeof jobId!=='string'||!jobId) fail(400,'Choose the job');
 const job=await db.WorkshopJob.get(jobId).catch(()=>null);
 if(!job) fail(400,'Job not found');
 if(job.status==='done') fail(409,'This job is done. Reopen it to change its parts');
 if(Object.hasOwn(data,'from_stock')&&typeof data.from_stock!=='boolean') fail(400,'Say whether it came from the shelf');
 if(!existing||Object.hasOwn(data,'qty')) {
  const n=Number(data.qty);
  if(data.qty===null||data.qty===''||!Number.isFinite(n)||n<=0||n>10000) fail(400,'How many? More than 0, up to 10,000');
  data.qty=Math.round(n*100)/100;
 }
 const fromStock=Object.hasOwn(data,'from_stock')?data.from_stock:existing?existing.from_stock!==false:true;
 const listed=existing?!!existing.part_id:!!data.part_id;
 if(!existing&&listed) {
  const part=typeof data.part_id==='string'?await db.Part.get(data.part_id).catch(()=>null):null;
  if(!part) fail(400,'That part is no longer in your parts list');
  data.part_name=String(part.part_name||'Part').slice(0,200);
  data.part_number=String(part.oem_number||part.aftermarket_number||'').slice(0,60);
  return;
 }
 if(listed) { delete data.part_name;delete data.part_number;return; }
 delete data.part_id;
 if(fromStock) fail(400,'Choose the part from your parts list, or mark it bought for this job');
 if((!existing||Object.hasOwn(data,'part_name'))&&(typeof data.part_name!=='string'||!data.part_name.trim())) fail(400,'Name the part');
 for(const [field,max] of [['part_name',200],['part_number',60]]) text(data,field,max);
}
const GUIDE_ENTITIES=new Set(['VehicleGuide','GuideFact','GuideDocument','PartDiagram','PartInterchange','CatalogueGroup','TorqueSpec','WorkshopVehicle']);
const SECURITY_FIELDS={Company:new Set(['access_code','access_code_expires_at']),KioskDevice:new Set(['pairing_code','pairing_expires_at','paired','status'])};
const META = ['id','created_date','updated_date','created_by','created_by_id'];
const CREDENTIALS = new Set(['driver_pin','entry_code','access_code','one_time_code','one_time_code_expires_at','nfc_tag_id','nfc_card_tag','nfc_card_uid','card_uid','card_tag','pairing_code','token','token_hash','salt','pin_hash','password','device_token','driver_grant','verification_grant']);
const COMPANY_ENTITIES = new Set(['Vehicle','Trip','InspectionResult','GroupMessage','LocationPing','Driver','DriverShift','NfcCard','Broadcast','KioskDevice','Route','Inspection','RouteTravelTimes','Fault','StaffCheckIn','CardHolder','DrivingEvent','DriverDocument','VehicleDocument','Part','Workplace','Incident','Contact','LostItemReport','InspectionTemplate','MaintenanceSchedule']);
const PASSENGER_READ = new Set(['Company','Vehicle','Route','RouteTravelTimes','Broadcast','Trip','GroupMessage','Workplace','Advertisement']);
const COMPANY_READ = new Set([...COMPANY_ENTITIES, 'Company','Advertisement']);
// Main admins only (shared/mainAdmin.ts): the app's errors, the audit log and
// front-desk sign-ins (only the Data manager shows them) are read only by them, and kiosk tablets are set up only by them. Other
// admins see the tablets' status; anyone signed in still writes audit entries.
const MAIN_ADMIN_READS = new Set(['ClientError','AuditLog','FrontDeskSignIns']);
const MAIN_ADMIN_WRITES = new Set(['KioskDevice','ClientError']);
// Transport operators (docs/operators.md, shared/operators.ts): admins and
// mechanics see and change only their own operator's records, and what they
// create is their operator's. Company managers and passengers are already
// limited to their companies, which each belong to one operator.
const operatorScoped = (ctx, name) => Boolean(ctx?.operatorId) && Object.hasOwn(ENTITY_FIELDS, name) && splitByOperator(name);
const PROFILE_FIELDS = new Set(['boarding_note','full_name','display_name','phone','photo_url','home_lat','home_lng','home_address','pickup_lat','pickup_lng','pickup_name','pickup_route_id','work_lat','work_lng','whatsapp_linked','skip_pickup_today','skip_pickup_until','late_snooze_active','late_until','favorite_stop','stop_alerts','theme_accent']);
// The longest a person's own text may be: a name or note thousands of words
// long would flood every screen that shows it (the boarding note is on the
// driver's route list). Well above anything saved so far.
const PROFILE_TEXT_LIMITS = {full_name:[120,'Name'],display_name:[120,'Name'],phone:[40,'Phone'],home_address:[300,'Home address'],pickup_name:[300,'Pickup place'],boarding_note:[500,'Note for the driver']};
function fail(status, message) { throw Object.assign(new Error(message), { status }); }
// Photos, voice notes, logos and the like are files uploaded through the app,
// so anyone but an administrator may only point these fields at the app's own
// file storage. That stops a chat "photo" that is really a link to another
// site (which would see who opened it) or a script link. An upload hands back
// a signed link to the private area; saving it into a field stores the file
// itself (public fields get a copy in the public area), so that link counts too.
function appStorageUrl(value) {
 try {
  const url = new URL(value);
  if (url.protocol !== 'https:') return false;
  const host = url.hostname;
  return host.endsWith('.supabase.co') && (url.pathname.startsWith('/storage/v1/object/public/') || url.pathname.startsWith('/storage/v1/object/sign/private/'));
 } catch { return false; }
}
function checkLinks(user, data) {
 for (const [key, value] of Object.entries(data)) {
  if (!/_url$/.test(key) || value === '' || value === null) continue;
  if (typeof value !== 'string' || value.length > 2000) fail(400, 'Invalid link: ' + key);
  if (user.role === 'admin' ? !/^https:\/\//i.test(value) : !appStorageUrl(value)) fail(400, 'Use a file uploaded in the app for ' + key);
 }
 if (data.link !== undefined && data.link !== '' && data.link !== null && (typeof data.link !== 'string' || !/^https?:\/\//i.test(data.link))) fail(400, 'Links must start with https://');
 if (data.message_type !== undefined && !['text', 'image', 'audio'].includes(data.message_type)) fail(400, 'Invalid message type');
}
function pick(row, fields) { return Object.fromEntries(fields.filter(k => row[k] !== undefined).map(k => [k,row[k]])); }
function scrub(value, allowCodes=false) {
 if (Array.isArray(value)) return value.map(v=>scrub(v,allowCodes));
 if (!value || typeof value !== 'object') return value;
 return Object.fromEntries(Object.entries(value).filter(([k]) => !CREDENTIALS.has(k) || (allowCodes && ['access_code','pairing_code'].includes(k))).map(([k,v])=>[k,scrub(v,allowCodes)]));
}

async function liveMembership(db, row, companyReads = new Map()) {
 if (!row.expires_at && !row.code_hash) return true; // Explicit admin approval.
 if (!row.code_hash || (row.scope !== 'passenger' && !(Date.parse(row.expires_at) > Date.now()))) return false;
 if (!companyReads.has(row.company_id)) companyReads.set(row.company_id,
  db.Company.get(row.company_id).catch(error => {
   if ((error.status ?? error.response?.status) === 404) return null;
   throw error;
  }));
 const company=await companyReads.get(row.company_id);
 if(!company) return false;
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(company.access_code || ''));
 const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
 return row.code_hash===hash;
}

async function memberships(db, user, ctx = {}) {
 const rows = ctx.membershipRows?.get(user.id) ?? await db.CompanyMembership.filter({ user_id:user.id, active:true }, '-updated_date', 100);
 const approved=[];
 for(const row of rows) if(row.scope === (user.role === 'company' ? 'manager' : 'passenger') && await liveMembership(db,row,ctx.companyReads)) approved.push(row);
 return approved;
}
async function context(base44) {
 const session = await base44.auth.me();
 if (!session) return { user:null, companies:[] };
 const user = await base44.asServiceRole.entities.User.get(session.id);
 if (!user || user.id !== session.id) fail(401,'Sign in required');
 const companies = user.role === 'admin' || user.role === 'mechanic' ? [] : (await memberships(base44.asServiceRole.entities,user)).map(m=>m.company_id);
 return {user,companies,operatorId:operatorOf(user),parents:new Map(),companyReads:new Map()};
}
async function tenantOf(db, name, row, parents = new Map()) {
  if (name === 'Company') return row.id;
  const parent = row.vehicle_id ? ['Vehicle', row.vehicle_id] : row.driver_id ? ['Driver', row.driver_id] : null;
  if (!parent) return row.company_id || null;
  const key = parent.join(':');
  // Request-local only: a page of trips/messages often shares the same bus.
  if (!parents.has(key)) parents.set(key, db[parent[0]].get(parent[1]).catch(error => {
    if (error.status === 404) return null;
    throw error;
  }));
  const record = await parents.get(key);
  if (!record || (row.company_id && row.company_id !== record.company_id)) return null;
  return record.company_id;
}
async function visible(db, ctx, name, row) {
 const {user,companies} = ctx;
 if (name === 'Advertisement') return true;
 if (!user) return false;
 if (MAIN_ADMIN_READS.has(name)) return isMainAdmin(user);
 // Another operator's record, to an admin or mechanic: as if it isn't there.
 if (operatorScoped(ctx, name) && row.operator_id && row.operator_id !== ctx.operatorId) return false;
 if (user.role === 'admin') return true;
 if (name === 'User') return row.id === user.id;
 if (name === 'PushToken') return row.email === user.email;
 if(name==='LostItemReport' && user.role!=='company') return row.reporter_id===user.id && companies.includes(row.company_id);
 if(name==='Broadcast' && !row.company_id) return true;
 if (user.role === 'mechanic') return MAINTENANCE.has(name) || name === 'Company' || (name === 'GroupMessage' && row.channel === 'mechanic');
 const tenant = await tenantOf(db,name,row,ctx.parents);
 if (!tenant || !companies.includes(tenant)) return false;
 if (name === 'Broadcast' && row.return_pickup && !['company','admin'].includes(user.role)) {
  if (!row.vehicle_id) return false;
  return (await memberships(db,user,ctx)).some(m=>m.scope==='passenger' && m.company_id===tenant && m.vehicle_id===row.vehicle_id);
 }
 if (user.role === 'company') {
  // No location history for a company: only where a bus is now, and only
  // while it is shared (busSharing). Jobs only when dispatch shares them.
  if (COMPANY_NO_HISTORY.has(name)) return false;
  if (name === 'Trip' && row.job_type && row.shared_with_company !== true) return false;
  return COMPANY_READ.has(name);
 }
 if (!PASSENGER_READ.has(name)) return false;
 if (name === 'GroupMessage' && row.channel !== 'staff') return false;
 // Passengers see their company's staff runs, never dispatch jobs: those are
 // hotel guests' and website customers' rides (places and times).
 if (name === 'Trip' && row.job_type) return false;
 return true;
}
function project(ctx,name,row) {
 if (!row) return row;
 const role=ctx.user?.role;
 let fields=[...META,...(ENTITY_FIELDS[name] || [])];
 if (name === 'User') fields=[...META,'email','full_name','role','company_id','platform_owner',...PROFILE_FIELDS];
 if (name === 'Driver' && role !== 'admin') fields=fields.filter(f=>!['username','auth_user_id','must_change_password'].includes(f));
 if (name === 'Company' && !['admin','company'].includes(role)) fields=[...META,'name','phone','logo_url','service_types','description'];
 if (!['admin','company','mechanic'].includes(role) && name === 'Vehicle') fields=[...META,'name','type','company_id','company_name','capacity','route_id','current_lat','current_lng','speed','heading','status','driver_name','image_url','model_3d','tracking_active','last_location_update','trip_direction','return_pickup_state','road_next_stop'];
 if (!['admin','company'].includes(role) && name === 'Trip') fields=[...META,'company_id','vehicle_id','vehicle_name','route_id','route_name','pickup_name','dropoff_name','scheduled_time','status','started_at','arrived_at','completed_at'];
 // Company join codes for admins and the company's managers; tablet pairing codes for main admins.
 const allowCodes=name==='Company' ? ['admin','company'].includes(role) : name==='KioskDevice' && isMainAdmin(ctx.user);
 const out=scrub(pick(row,fields),allowCodes);
 if(name==='GroupMessage' && row.sender_email) out.created_by=row.sender_email;
 if (name==='User' && row.id===ctx.user?.id) out.company_id=ctx.companies[0] || '';
 return out;
}
// A company sees where one of its buses is only while a driver's shift is
// open on it, or while a job dispatch shared with the company is under way
// on it. Otherwise the bus comes back without a position.
const COMPANY_NO_HISTORY=new Set(['LocationPing','DrivingEvent']);
const BUS_LOCATION_FIELDS=['current_lat','current_lng','trail','speed','heading','last_location_update','last_ping_logged_at','near_stop_id','road_next_stop'];
const JOB_UNDER_WAY=['on_the_way','arrived'];
// A shift shares its bus's position only while it is plausibly still being
// driven: a shift nobody ended (one has been left open for two weeks) would
// otherwise show where the bus is parked, day and night. 18 hours covers a
// working day from first pickup to last drop-off.
const SHIFT_SHARES_MS=18*3600_000;
function shiftShares(shift,now=Date.now()) {
 const started=Date.parse(shift?.started_at);
 return !shift?.ended_at && Number.isFinite(started) && now-started<SHIFT_SHARES_MS && started-now<10*60_000;
}
async function busSharing(db,ctx,ids) {
 if(!ctx.busSharing) ctx.busSharing=new Map();
 const missing=[...new Set(ids)].filter(id=>typeof id==='string' && id && !ctx.busSharing.has(id));
 if(missing.length) {
  const lookup=(async()=>{
   const [shifts,jobs]=await Promise.all([
    // An open shift is its bus's latest one; the newest shifts are enough.
    retry429(()=>db.DriverShift.filter({vehicle_id:{$in:missing}},'-started_at',300)),
    retry429(()=>db.Trip.filter({vehicle_id:{$in:missing},status:{$in:JOB_UNDER_WAY}},'-scheduled_time',500)),
   ]);
   const out=new Map(missing.map(id=>[id,'']));
   for(const job of jobs) if(job.shared_with_company===true && job.job_type && JOB_UNDER_WAY.includes(job.status) && ctx.companies.includes(job.company_id) && out.has(job.vehicle_id)) out.set(job.vehicle_id,'job');
   const now=Date.now();
   for(const shift of shifts) if(shiftShares(shift,now) && out.has(shift.vehicle_id)) out.set(shift.vehicle_id,'shift');
   return out;
  })();
  for(const id of missing) ctx.busSharing.set(id,lookup.then(found=>found.get(id)||''));
 }
 return Promise.all(ids.map(id=>ctx.busSharing.get(id) || ''));
}
// A passenger sees where a bus is only for their own bus (the one the office
// set for them, the app's "my bus"), and only while a shift is out on it.
// Never a bus's path, never where it is parked, never another bus: a bus's
// moves show where it stopped for other passengers.
async function ownBuses(db,ctx) {
 ctx.ownBuses ||= (async()=>{
  const ids=new Set();
  for(const companyId of new Set(ctx.companies)) {
   const id=await assignedBusId(db,ctx.user,companyId);
   if(id) ids.add(id);
  }
  return ids;
 })();
 return ctx.ownBuses;
}
async function busOnShift(db,ctx,id) {
 if(!ctx.busOnShift) ctx.busOnShift=new Map();
 if(!ctx.busOnShift.has(id)) ctx.busOnShift.set(id,retry429(()=>db.DriverShift.filter({vehicle_id:id},'-started_at',20))
  .then(shifts=>{const now=Date.now();return shifts.some(s=>s.vehicle_id===id && shiftShares(s,now));}));
 return ctx.busOnShift.get(id);
}
async function passengerView(db,ctx,name,row,out) {
 if(name!=='Vehicle') return out;
 const shown=(await ownBuses(db,ctx)).has(row.id) && await busOnShift(db,ctx,row.id);
 if(!shown) for(const field of BUS_LOCATION_FIELDS) if(Object.hasOwn(out,field)) out[field]=null;
 return out;
}
async function companyView(db,ctx,name,row,out) {
 if(name==='Vehicle') {
  const [shared]=await busSharing(db,ctx,[row.id]);
  if(!shared) for(const field of BUS_LOCATION_FIELDS) if(Object.hasOwn(out,field)) out[field]=null;
  out.location_shared=shared;
 }
 // The bus's tablet reports its last GPS fix with its health.
 if(name==='KioskDevice' && out.app_health && typeof out.app_health==='object') {
  const health={...out.app_health};
  delete health.lat;delete health.lng;
  out.app_health=health;
 }
 return out;
}
// A paired tablet's pass (its device credential), for Admin: only how it
// stands and when it ends, never the pass itself. Passes last 90 days and
// are renewed only by giving the tablet a new pairing code (by design, see
// security-tests/tablet-repairing-plan.md), so Admin is warned 30 days ahead.
// "moved": the tablet's company, bus or type changed after it was paired,
// so its pass no longer matches and it needs a new pairing code.
const PASS_WARN_MS=30*86400_000;
async function prefetchPasses(db,ctx,rows) {
 const ids=rows.filter(r=>r?.paired && r.status==='active').map(r=>r.id);
 if(!ids.length) return;
 try {
  const creds=await db.DeviceCredential.filter({device_id:{$in:ids}},'-issued_at',5000);
  ctx.passes=new Map(ids.map(id=>[id,null]));
  for(const c of creds) if(ctx.passes.has(c.device_id) && !ctx.passes.get(c.device_id)) ctx.passes.set(c.device_id,c);
 } catch { ctx.passes=null; }
}
async function devicePass(db,ctx,row,now=Date.now()) {
 if(!row?.paired || row.status!=='active') return null;
 let cred;
 if(ctx.passes?.has(row.id)) cred=ctx.passes.get(row.id);
 else {
  try { cred=(await db.DeviceCredential.filter({device_id:row.id},'-issued_at',1))[0] || null; }
  catch { return null; } // can't tell: say nothing rather than raise a false alarm
 }
 if(!cred) return {state:'none'};
 const ends=Date.parse(cred.expires_at);
 const expires_at=Number.isFinite(ends) ? new Date(ends).toISOString() : null;
 if(cred.company_id!==row.company_id || (cred.vehicle_id||'')!==(row.vehicle_id||'') || cred.kiosk_type!==row.kiosk_type) return {state:'moved',expires_at};
 if(!(ends>now)) return {state:'expired',expires_at};
 return {state:ends-now<PASS_WARN_MS?'expiring':'ok',expires_at};
}
async function projectRecord(db,ctx,name,row) {
 const out=project(ctx,name,row);
 if(name==='KioskDevice' && row && ctx.user?.role==='admin') out.pass=await devicePass(db,ctx,row);
 if(ctx.user?.role==='company' && row) await companyView(db,ctx,name,row,out);
 else if(ctx.user && !['admin','mechanic'].includes(ctx.user.role) && row) await passengerView(db,ctx,name,row,out);
 if(name==='User' && row?.id===ctx.user?.id) out.access_role=await assignedAccessRole(db,ctx.user);
 if(name==='User' && ctx.user?.role==='admin') out.access_role_id=row?.access_role_id || '';
 if(name==='User' && row && ctx.user?.role==='admin') {
  const approved=await memberships(db,row,ctx);
  out.company_id=approved[0]?.company_id || '';
  out.company_membership_approved=approved.length>0;
 }
 return out;
}
function cleanQuery(name,query,role) {
 if (!query || typeof query!=='object' || Array.isArray(query)) fail(400,'Invalid query');
 const encoded=JSON.stringify(query);
 if (encoded.length>8000) fail(400,'Query too large');
 for(const key of Object.keys(query)) {
  if (['$or','$and'].includes(key)) {
   if (!Array.isArray(query[key]) || query[key].length>20) fail(400,'Invalid query');
   query[key].forEach(q=>cleanQuery(name,q,role));
  } else if (![...META,...ENTITY_FIELDS[name], 'email','full_name'].includes(key) || CREDENTIALS.has(key)) fail(400,'Unsupported query field');
 }
 return query;
}
async function prepare(db,ctx,name,input,existing=null) {
 const user=ctx.user;
 if (!user) fail(401,'Sign in required');
 if (!input || typeof input!=='object' || Array.isArray(input)) fail(400,'Invalid data');
 const allowed=new Set(ENTITY_FIELDS[name]);
 if(name==='User') ['full_name','email'].forEach(k=>allowed.add(k));
 for (const key of Object.keys(input)) {
  if(name==='User' && key==='access_role_id') fail(403,'Use custom role assignment');
  if(name==='User' && key==='platform_owner') fail(403,'Use the main admin switch');
  if(SECURITY_FIELDS[name]?.has(key)) fail(403,'Use server access-code management');
  if(SERVER_ONLY_FIELDS[name]?.has(key)) fail(403,'Set by the driver app only');
  if(ADMIN_ONLY_FIELDS[name]?.has(key) && user.role!=='admin') fail(403,'Administrators only');
  if (!allowed.has(key)) fail(400,'Unsupported field: '+key);
  if (CREDENTIALS.has(key) && !(name==='Company' && key==='access_code') && !(name==='KioskDevice' && key==='pairing_code') && !(name==='PushToken' && key==='token')) fail(403,'Use the protected credential workflow');
 }
 checkLinks(user, input);
 if(input.client_request_id!==undefined && (existing || typeof input.client_request_id!=='string' || !/^[a-zA-Z0-9_-]{8,100}$/.test(input.client_request_id))) fail(400,'Invalid immutable request ID');
 const data={...input};
 // An admin's or mechanic's records stay within their operator: links only to
 // that operator's records, and what they create is that operator's.
 if(operatorScoped(ctx,name)) {
  await checkOperatorLinks(db,ctx.operatorId,data);
  if(!existing) data.operator_id=ctx.operatorId;
 }
 if(data.custom_values!==undefined && !validStoredValues(data.custom_values)) fail(400,'Invalid custom field answers');
 if(name==='KioskDevice' && data.display_layout!==undefined && !['auto','tablet','phone','validator','info'].includes(data.display_layout)) fail(400,'Invalid kiosk layout');
 if(name==='KioskDevice' && data.nfc_spot!==undefined && !['auto','above_screen','back_top','back_middle','external'].includes(data.nfc_spot)) fail(400,'Invalid card reader position');
 if(name==='KioskDevice' && data.reader_mode!==undefined && !['both','boarding','exit'].includes(data.reader_mode)) fail(400,'Invalid reader mode');
 if(name==='KioskDevice' && data.require_active_trip!==undefined && typeof data.require_active_trip!=='boolean') fail(400,'Invalid trip setting');
 if(name==='KioskDevice' && data.gps_source!==undefined && data.gps_source!==null && !['usb','tablet'].includes(data.gps_source)) fail(400,'Invalid GPS choice');
 if(name==='Invoice') fail(403,'Invoices are made and changed in Completed & billing');
 if(name==='BookingRequest') fail(403,'Booking requests are answered from Jobs → Requests');
 if(name==='Trip') {
  cleanJob(data);
  if(data.client_id) {
   const client=await db.Client.get(data.client_id).catch(()=>null);
   if(!client) fail(400,'Client not found');
   data.client_name=client.name;
  } else if(Object.hasOwn(data,'client_id')) data.client_name='';
 }
 if(name==='Place') cleanPlace(data,existing);
 if(name==='Client') cleanClient(data,existing);
 // A drawn road is a list of map points only, of a sane size.
 if(name==='Route' && Object.hasOwn(data,'pickup_merge_m') && data.pickup_merge_m!==null) {
  const m=Number(data.pickup_merge_m);
  if(!Number.isFinite(m)||m<0||m>500) fail(400,'Pickup merge distance must be 0 to 500 metres');
  data.pickup_merge_m=Math.round(m);
 }
 if(name==='Route') for(const [field,max] of [['path',5000],['path_via',200]]) {
  if(!Object.hasOwn(data,field)) continue;
  const points=data[field]??[];
  if(!Array.isArray(points)||points.length>max) fail(400,'Invalid route road');
  data[field]=points.map(p=>{
   const lat=Number(p?.lat), lng=Number(p?.lng);
   if(!Number.isFinite(lat)||!Number.isFinite(lng)||lat<-90||lat>90||lng<-180||lng>180) fail(400,'Invalid route road');
   return {lat,lng};
  });
 }
 if(name==='Advertisement') {
  if(!['admin','company'].includes(user.role))fail(403,'Advertisement management forbidden');
  if(user.role==='admin' && !isMainAdmin(user))fail(403,MAIN_ADMINS_ONLY);
  if(user.role==='company') {
   if(existing&&(!existing.company_id||!ctx.companies.includes(existing.company_id)))fail(403,'Own company advertisements only');
   if(!existing&&!data.company_id&&ctx.companies.length===1)data.company_id=ctx.companies[0];
   const owner=data.company_id||existing?.company_id;
   if(!owner||!ctx.companies.includes(owner))fail(403,'Approved company assignment required');
   if(existing&&data.company_id&&data.company_id!==existing.company_id)fail(403,'Advertisement ownership cannot be changed');
   if(!(await db.Company.get(owner).catch(()=>null)))fail(400,'Company not found');
  }else if(data.company_id&&!(await db.Company.get(data.company_id).catch(()=>null)))fail(400,'Company not found');
 }
 if (user.role==='company' && !ctx.companies.length) fail(403,'Approved company membership required');
 if (name==='User') {
  for(const [field,min,max] of [['pickup_lat',-90,90],['pickup_lng',-180,180]]) {
   if(Object.hasOwn(data,field) && (!Number.isFinite(data[field]) || data[field]<min || data[field]>max))fail(400,'Invalid pickup coordinate');
  }
  if(Object.hasOwn(data,'pickup_lat')!==Object.hasOwn(data,'pickup_lng'))fail(400,'Pickup coordinates must be supplied together');
  for(const [field,[max,label]] of Object.entries(PROFILE_TEXT_LIMITS)) {
   if(typeof data[field]==='string' && data[field].length>max) fail(400,`${label} is too long: up to ${max} characters`);
  }
  if(data.pickup_route_id) {
   const route=await db.Route.get(data.pickup_route_id).catch(()=>null);
   if(!route || (user.role!=='admin'&&!ctx.companies.includes(route.company_id)))fail(403,'Approved company route required');
  }
  if (user.role !== 'admin') {
   if (!existing || existing.id!==user.id || Object.keys(data).some(k=>!PROFILE_FIELDS.has(k))) fail(403,'Profile fields only');
  } else if(data.role && !['admin','company','mechanic','driver','staff','passenger'].includes(data.role)) fail(400,'Invalid role');
  return data;
 }
 if (name==='AuditLog') return {...data, actor_email:user.email,actor_name:user.full_name||'',actor_role:user.role};
 if (name==='ClientError') {
  // Errors are written by reportClientError; an administrator may only mark them fixed (or not).
  if (user.role!=='admin' || !existing || Object.keys(data).some(k=>!['status','resolved_at','resolved_by'].includes(k)) || (data.status!==undefined && !['new','resolved'].includes(data.status))) fail(403,'Use reportClientError');
  return {...data, resolved_by: data.status==='resolved' ? (user.full_name||user.email) : '', resolved_at: data.status==='resolved' ? new Date().toISOString() : null};
 }
 if (name==='PushToken') return {...data,email:user.email,role:user.role,company_id:ctx.companies[0]||''};
 if (user.role !== 'admin') {
  if(user.role==='mechanic') {
   if (!(MAINTENANCE.has(name) || (name==='GroupMessage' && (data.channel||existing?.channel)==='mechanic'))) fail(403,'Forbidden');
   if(name==='Vehicle' && Object.keys(data).some(k=>!['current_odometer','last_inspection_date','in_service','hours','status'].includes(k))) fail(403,'Maintenance vehicle fields only');
  } else if(user.role==='company') {
   if(!COMPANY_READ.has(name) || (name==='Company' && !existing) || COMPANY_NO_HISTORY.has(name)) fail(403,'Forbidden');
   // A company sees its buses and routes; McSween Transport adds, changes and removes them.
   if(name==='Vehicle' || name==='Route') fail(403,'Buses and routes are view only. Ask McSween Transport to change them.');
   // Jobs are asked for (bookingRequest company_request); dispatch makes and changes them.
   if(name==='Trip' && (existing?.job_type || data.job_type)) fail(403,'Ask for a job from Jobs → Request a job');
  } else if (name!=='GroupMessage' && name!=='LostItemReport') fail(403,'Forbidden');
 }
 if(GUIDE_ENTITIES.has(name)) await cleanGuideRecord(db,ctx,name,data,existing);
 if(name==='Part') await cleanPartFields(db,ctx,data);
 if(name==='Fault'&&!existing) await cleanNewFault(db,ctx,data);
 if(name==='WorkshopJob') await cleanWorkshopJob(db,ctx,data,existing);
 if(name==='WorkshopJobPart') await cleanJobPart(db,ctx,data,existing);
 if(name==='LostItemReport' && user.role!=='admin' && user.role!=='company') {
  if(existing && existing.reporter_id!==user.id) fail(403,'Own reports only');
  data.reporter_id=user.id;data.reporter_email=user.email;data.reporter_name=user.full_name||user.email;
 }
 if (name==='GroupMessage') {
  const channel=data.channel||existing?.channel||'staff';
  if(user.role!=='admin') {
   if(user.role==='mechanic' ? channel!=='mechanic' : user.role==='company' ? !['company','staff','dispatch'].includes(channel) : channel!=='staff') fail(403,'Forbidden channel');
   if(existing && existing.sender_id!==user.id) fail(403,'Own messages only');
  }
  data.sender_role=user.role;data.sender_name=user.full_name||user.email;data.sender_id=user.id;data.sender_email=user.email;
 }
 if(name==='Company' && !existing && user.role==='admin') return {...data,access_code:await uniqueAccessCode(db,'Company','access_code'),};
 if(COMPANY_ENTITIES.has(name) && !existing && !data.company_id && !data.vehicle_id && ctx.companies.length===1) data.company_id=ctx.companies[0];
 const combined={...existing,...data};
 let tenant=await tenantOf(db,name,combined);
 if(COMPANY_ENTITIES.has(name) || name==='Company') {
  // An administrator can delete a record whose company is gone: left behind
  // by a deleted company, or whose bus or driver has no company any more.
  if(ctx.adminDelete && (!tenant || !(await db.Company.get(tenant).catch(()=>null)))) return data;
  if(!tenant && ['InspectionTemplate','Part'].includes(name) && ['admin','mechanic'].includes(user.role)) return data;
  if(!tenant && name==='Broadcast' && user.role==='admin') return data;
  if(!tenant && ctx.user.role==='admin' && ['Vehicle','Route','Driver'].includes(name)) {
   if(combined.vehicle_id || combined.route_id || combined.driver_id) fail(400,'Assign a company before linking records');
   return {...data,company_id:null,company_name:''};
  }
  if(!tenant) fail(400,'Company assignment required');
  if(user.role!=='admin' && user.role!=='mechanic' && !ctx.companies.includes(tenant)) fail(403,'Company access denied');
  if(existing && existing.company_id && data.company_id && data.company_id!==existing.company_id) fail(403,'Company assignment cannot be changed here');
  if(name!=='Company') data.company_id=tenant;
  if(name!=='Company' && !(await db.Company.get(tenant).catch(()=>null))) fail(400,'Company not found');
 }
 for(const [field,parent] of [['route_id','Route'],['inspection_id','Inspection'],['driver_id','Driver'],['template_id','InspectionTemplate']]) {
  if(data[field]) { const row=await db[parent].get(data[field]).catch(()=>null); const parentTenant=row ? await tenantOf(db,parent,row) : null; if(!row || (tenant && parentTenant!==tenant && !(parent==='InspectionTemplate' && !parentTenant && !row.company_id))) fail(403,'Related record belongs to another company'); }
 }
 if(name==='KioskDevice') {
  // A driver's own phone: added for a driver, never a kiosk, and only the
  // phone itself picks its bus (driverSession choose_bus, which moves its
  // credential with it). The name is copied from the driver here.
  const personal=existing ? existing.personal===true : data.personal===true;
  delete data.driver_name;
  if(existing && data.personal!==undefined && (data.personal===true)!==personal) fail(400,'A driver\'s own phone stays one; add a new device instead');
  if(personal) {
   if(combined.kiosk_type!=='driver') fail(400,'A driver\'s own phone is a driver device');
   if(!combined.driver_id) fail(400,'Choose the driver whose phone this is');
   if(existing && data.driver_id!==undefined && data.driver_id!==existing.driver_id) fail(400,'Add a new device for another driver');
   if(data.vehicle_id!==undefined && (data.vehicle_id||'')!==(existing?.vehicle_id||'')) fail(400,'The driver picks the bus on their phone');
   if(!existing) {
    const driver=await db.Driver.get(combined.driver_id).catch(()=>null);
    if(!driver) fail(404,'Driver not found');
    data.personal=true;data.vehicle_id='';data.vehicle_name='';
    data.driver_name=driver.full_name||driver.username||'Driver';
   }
  } else if(data.driver_id!==undefined) fail(400,'Only a driver\'s own phone belongs to a driver');
 }
 if(name==='KioskDevice'&&combined.personal!==true&&!existing?.personal&&['driver','bus_boarding','job_signing'].includes(combined.kiosk_type)&&!combined.vehicle_id) fail(400,'Vehicle assignment required');
 // A driver's own phone gets 7 days: the driver installs the store app first.
 if(name==='KioskDevice'&&!existing) return {...data,status:'active',paired:false,pairing_code:await uniqueAccessCode(db,'KioskDevice','pairing_code'),pairing_expires_at:new Date(Date.now()+(data.personal===true?7*86400_000:15*60_000)).toISOString()};
 return data;
}
// A signing tablet or a bus's driver tablet moved to another bus in Admin
// keeps working: its credential moves with it, as a driver's own phone's does
// when it picks a bus. A driver tablet's old pass belongs to the old bus, so
// it then asks for the new bus's PIN. Other tablets still need a new pairing
// code after a move.
const KEEP_PAIRED_ON_MOVE=['job_signing','driver'];
async function moveBusTablet(db,before,after) {
 if(before.personal===true || after.personal===true || !KEEP_PAIRED_ON_MOVE.includes(before.kiosk_type) || after.kiosk_type!==before.kiosk_type || !before.paired) return;
 if((after.vehicle_id||'')===(before.vehicle_id||'')) return;
 const [credential]=await db.DeviceCredential.filter({device_id:before.id},'-issued_at',1);
 if(!credential || credential.kiosk_type!==before.kiosk_type || credential.company_id!==after.company_id || credential.vehicle_id!==(before.vehicle_id||'')) return;
 try { await db.DeviceCredential.update(credential.id,{vehicle_id:after.vehicle_id||''}); }
 catch(error) { await db.KioskDevice.update(before.id,{vehicle_id:before.vehicle_id||'',vehicle_name:before.vehicle_name||''}); throw error; }
}
// A bus's driver tablet moved off it in Admin (to another bus, or made into
// another kind of tablet): the old bus stops showing as live, unless
// something else still shares its position (see shared/busLeft.ts).
async function leftBusInAdmin(db,before,after) {
 if(before.personal===true || before.kiosk_type!=='driver' || !before.vehicle_id) return;
 if((after.vehicle_id||'')===before.vehicle_id && after.kiosk_type==='driver') return;
 const bus=await db.Vehicle.get(before.vehicle_id).catch(()=>null);
 if(bus && bus.company_id===before.company_id) await stopSharingLeftBus(db,bus,before.id).catch(()=>{});
}
async function approveMembership(db,target,companyId) {
 if (companyId && !(await db.Company.get(companyId).catch(()=>null))) fail(400,'Company not found');
 const rows=await db.CompanyMembership.filter({user_id:target.id},'-updated_date',100);
 for(const row of rows) await db.CompanyMembership.update(row.id,{active:false});
 if(companyId) await db.CompanyMembership.create({user_id:target.id,company_id:companyId,scope:target.role==='company'?'manager':'passenger',active:true});
}
async function replayCreate(db,ctx,name,data) {
 if(!data.client_request_id) return db[name].create(data);
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(data)));
 const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
 const prior=(await db[name].filter({client_request_id:data.client_request_id,request_actor_id:ctx.user.id},'-created_date',1))[0];
 if(prior) { if(prior.request_hash!==hash) fail(409,'Request ID reused with different data'); return prior; }
 return durableCreate(JSON.stringify(['entity',name,ctx.user.id,data.client_request_id]),hash,
  ()=>db[name].create({...data,request_hash:hash,request_actor_id:ctx.user.id}),id=>db[name].get(id));
}
// A page of trips or messages usually covers several buses. Reading those
// buses one by one cost one database call each, on every refresh of every
// screen; one batched read fills the same request-local cache instead.
async function prefetchParents(db, rows, parents) {
 const ids = { Vehicle: new Set(), Driver: new Set() };
 for (const row of rows) {
  if (row?.vehicle_id) ids.Vehicle.add(row.vehicle_id);
  else if (row?.driver_id) ids.Driver.add(row.driver_id);
 }
 for (const [entity, wanted] of Object.entries(ids)) {
  const missing = [...wanted].filter(id => typeof id === 'string' && !parents.has(entity + ':' + id));
  if (missing.length < 2) continue;
  for (let i = 0; i < missing.length; i += 100) {
   const chunk = missing.slice(i, i + 100);
   const found = await retry429(() => db[entity].filter({ id: { $in: chunk } }, '-created_date', chunk.length, 0));
   const byId = new Map(found.map(row => [row.id, row]));
   for (const id of chunk) parents.set(entity + ':' + id, Promise.resolve(byId.get(id) || null));
  }
 }
}

async function listRows(db, ctx, name, operation, body) {
 if(!Object.hasOwn(ENTITY_FIELDS,name)) fail(403,'Entity access denied');
 if(!ctx.user && name!=='Advertisement') fail(401,'Sign in required');
 if(MAIN_ADMIN_READS.has(name) && !isMainAdmin(ctx.user)) fail(403,MAIN_ADMINS_ONLY);
 const query=cleanQuery(name,operation==='filter' ? body.query||{} : {},ctx.user?.role);
 if(operatorScoped(ctx,name)) query.operator_id=ctx.operatorId;
 if(name==='Company' && ctx.user && !['admin','mechanic'].includes(ctx.user.role)) query.id={$in:ctx.companies};
 else if(COMPANY_ENTITIES.has(name) && ctx.user && !['admin','mechanic'].includes(ctx.user.role)) query.company_id={$in:ctx.companies};
 else if(name==='User' && ctx.user?.role!=='admin') query.id=ctx.user.id;
 else if(name==='PushToken' && ctx.user?.role!=='admin') query.email=ctx.user.email;
 if(name==='LostItemReport' && ctx.user?.role!=='admin' && ctx.user?.role!=='company') { delete query.created_by_id; query.reporter_id=ctx.user.id; }
 const limit=Math.min(Math.max(Number(body.limit)||1000,1),5000), skip=Math.max(Number(body.skip)||0,0);
 if(body.sort && !/^-?[A-Za-z_]+$/.test(body.sort)) fail(400,'Invalid sort');
 const rows=await db[name].filter(query,body.sort||'-created_date',limit,skip);
 if (name === 'User' && ctx.user?.role === 'admin' && rows.length) {
  const membershipRows = await db.CompanyMembership.filter(
   {user_id:{$in:rows.map(row=>row.id)},active:true}, '-updated_date', 5000);
  // A capped batch may be incomplete: fall back to the original per-user
  // query at the cap. Below it, keep the same sorted 100-row user limit.
  if (membershipRows.length < 5000) ctx.membershipRows = new Map(
   rows.map(row=>[row.id,membershipRows.filter(m=>m.user_id===row.id).slice(0,100)]));
 }
 if (ctx.user && !['admin','mechanic'].includes(ctx.user.role)) await prefetchParents(db, rows, ctx.parents);
 // One look-up for the whole page of buses instead of one per bus.
 if (name==='Vehicle' && ctx.user?.role==='company' && rows.length) await busSharing(db,ctx,rows.map(row=>row.id));
 if (name==='KioskDevice' && ctx.user?.role==='admin') await prefetchPasses(db,ctx,rows);
 const result=[];
 for(const row of rows) if(await visible(db,ctx,name,row)) result.push(await projectRecord(db,ctx,name,row));
 return result;
}

export default async function(req) {
 let failureStage='request';
 try {
  const base44=createClientFromRequest(req), db=base44.asServiceRole.entities;
  const body=await req.json(), name=body.entity, operation=body.operation;
  // Refuse unknown or protected entities before looking anything up.
  if(!['Bootstrap','AdminBootstrap','LiveLists'].includes(name) && !Object.hasOwn(ENTITY_FIELDS,name)) fail(403,'Entity access denied');
  failureStage='authentication';
  const ctx=await context(base44);
  failureStage='entity_operation';
  // A paused operator's admins and mechanics wait until it is switched back on;
  // their own account still loads, so the app can say so.
  if(!(name==='User' && operation==='get' && body.id==='me') && await operatorPaused(base44.asServiceRole.entities,ctx.user))fail(403,OPERATOR_PAUSED);
  if(ctx.user?.role!=='admin' && ctx.user?.access_role_id) {
   const ownProfile=name==='User' && (operation==='get' && (body.id==='me' || body.id===ctx.user.id) || operation==='update' && body.id===ctx.user.id);
   const ownPush=name==='PushToken' && operation==='register';
   if(!ownProfile && !ownPush)fail(403,'Use your assigned role workspace');
  }
  if(name==='AdminBootstrap') {
   if(!ctx.user) fail(401,'Sign in required');
   if(ctx.user.role!=='admin') fail(403,'Administrators only');
   if(operation!=='list') fail(400,'Read-only operation required');
   if(!Array.isArray(body.datasets) || !body.datasets.length || body.datasets.length>16 ||
      body.datasets.some(k=>typeof k!=='string' || !Object.hasOwn(ADMIN_READ_SPECS,k))) fail(400,'Invalid admin datasets');
   const datasets={},errors={};
   // Sequential storage reads avoid replacing the browser burst with a server burst.
   // Authentication and projection context are reused only inside this request.
   for(const key of new Set(body.datasets)) {
    const spec=ADMIN_READ_SPECS[key];
    try {
     const query=operatorScoped(ctx,spec.entity) ? {...spec.query,operator_id:ctx.operatorId} : spec.query;
     const rows=await retry429(()=>db[spec.entity].filter(query,spec.sort,spec.limit,0));
     if(spec.entity==='User' && rows.length) {
      const memberRows=await retry429(()=>db.CompanyMembership.filter({user_id:{$in:rows.map(r=>r.id)},active:true},'-updated_date',5000));
      if(memberRows.length<5000)ctx.membershipRows=new Map(rows.map(r=>[r.id,memberRows.filter(m=>m.user_id===r.id).slice(0,100)]));
     }
     if(spec.entity==='KioskDevice') await prefetchPasses(db,ctx,rows);
     const out=[];
     for(const row of rows)if(await visible(db,ctx,spec.entity,row))out.push(await projectRecord(db,ctx,spec.entity,row));
     datasets[key]=out;
    } catch(error) {
     const status=error?.status ?? error?.response?.status ?? error?.originalError?.response?.status ?? 500;
     errors[key]={status,error:'Could not load '+key};
     console.error(JSON.stringify({event:'admin_dataset_failed',dataset:key,status}));
    }
   }
   return Response.json({result:{datasets,errors}});
  }
  // Push tokens are credentials: register through this authenticated action,
  // never through client-side credential searches or client-supplied identity.
  if(name==='PushToken' && operation==='register') {
   if(!ctx.user) fail(401,'Sign in required');
   const token=body.data?.token;
   if(typeof token!=='string' || token.length<20 || token.length>4096 || /\s/.test(token)) fail(400,'Invalid notification token');
   const rows=await retry429(()=>db.PushToken.filter({token},'-updated_date',100));
   const data={token,email:ctx.user.email,role:ctx.user.role,company_id:ctx.companies[0]||'',device_id:''};
   // Refresh identity and approved company after sign-in/company changes.
   // A browser token must not keep receiving its previous account's alerts.
   if(rows[0]) {
    await retry429(()=>db.PushToken.update(rows[0].id,data));
    for(const duplicate of rows.slice(1)) await retry429(()=>db.PushToken.delete(duplicate.id));
   } else await retry429(()=>db.PushToken.create(data));
   return Response.json({ok:true});
  }


  // One call for the passenger home: the company's workplace, vehicles, routes
  // and the rides still to come. It used to be four separate calls, and on a
  // phone each one could hit the app's rate limit and then sit waiting to be
  // retried — which is what made the passenger app slow to open.
  if(name==='Bootstrap') {
   if(operation!=='list') fail(400,'Unsupported operation');
   if(!ctx.user) fail(401,'Sign in required');
   const companyId=typeof body.company_id==='string'?body.company_id:'';
   if(!companyId) fail(400,'Company required');
   const [workplaceRows,vehicleRows,routeRows,tripRows]=await Promise.all([
    retry429(()=>db.Workplace.filter({company_id:companyId},'-created_date',50)),
    retry429(()=>db.Vehicle.filter({company_id:companyId},'name',200)),
    retry429(()=>db.Route.filter({company_id:companyId},'name',200)),
    retry429(()=>db.Trip.filter({company_id:companyId,status:{$nin:['completed','cancelled']}},'-scheduled_time',500)),
   ]);
   // The trips' buses were just read above: reuse them instead of one read per trip's bus.
   for(const row of vehicleRows) ctx.parents.set('Vehicle:'+row.id,Promise.resolve(row));
   if(ctx.user.role==='company' && vehicleRows.length) await busSharing(db,ctx,vehicleRows.map(row=>row.id));
   const projected=async(entity,rows)=>{const out=[];for(const row of rows) if(await visible(db,ctx,entity,row)) out.push(await projectRecord(db,ctx,entity,row));return out;};
   const [workplaces,vehicles,routes,trips]=await Promise.all([
    projected('Workplace',workplaceRows),projected('Vehicle',vehicleRows),projected('Route',routeRows),projected('Trip',tripRows),
   ]);
   return Response.json({result:{workplace:workplaces.find(w=>w.lat!=null&&w.lng!=null)||workplaces[0]||null,vehicles,routes,trips}});
  }
  // Live lists: every list a device is watching, refreshed in one call. Each
  // list goes through exactly the same checks as its own call; only the
  // sign-in and membership lookups are shared, and they were most of the
  // database calls behind every refresh.
  if(name==='LiveLists') {
   if(operation!=='list') fail(400,'Read-only operation required');
   if(!ctx.user) fail(401,'Sign in required');
   const names=body.entities;
   if(!Array.isArray(names) || !names.length || names.length>16 ||
      names.some(n=>typeof n!=='string' || !Object.hasOwn(ENTITY_FIELDS,n))) fail(400,'Invalid lists');
   const lists={},errors={};
   for(const entity of new Set(names)) {
    try { lists[entity]=await listRows(db,ctx,entity,'list',{limit:body.limit}); }
    catch(error) {
     const status=Number(error?.status ?? error?.response?.status ?? error?.originalError?.response?.status) || 500;
     // A busy database: the whole refresh backs off together.
     if(status===429) throw error;
     errors[entity]={status,error:status<500 && error?.message ? error.message : 'Could not load '+entity};
    }
   }
   // The server's time: devices with a wrong clock correct bus ages with it.
   return Response.json({result:{lists,errors,now:Date.now()}});
  }
  if(!Object.hasOwn(ENTITY_FIELDS,name)) fail(403,'Entity access denied');
  if(!ctx.user && !(name==='Advertisement' && ['list','filter','get'].includes(operation))) fail(401,'Sign in required');
  if(operation==='get') {
   const row=name==='User' && body.id==='me' ? ctx.user : await db[name].get(body.id);
   if(!row || !(await visible(db,ctx,name,row))) fail(404,'Record not found');
   return Response.json({result:await projectRecord(db,ctx,name,row)});
  }
  if(['list','filter'].includes(operation)) return Response.json({result:await listRows(db,ctx,name,operation,body)});
  if(!['create','update','delete','bulkCreate'].includes(operation)) fail(400,'Unsupported operation');
  if(!ctx.user) fail(401,'Sign in required');
  if(name==='User' && ['create','delete','bulkCreate'].includes(operation) && ctx.user.role!=='admin') fail(403,'Admins only');
  if((MAIN_ADMIN_WRITES.has(name) || name==='AuditLog' && operation!=='create') && !isMainAdmin(ctx.user)) fail(403,MAIN_ADMINS_ONLY);
  if(operation==='bulkCreate') {
   if(!Array.isArray(body.data) || body.data.length>500) fail(400,'Invalid batch');
   const data=[];
   for(const input of body.data) data.push(await prepare(db,ctx,name,input));
   const result=[];
   for(const item of data) result.push(await projectRecord(db,ctx,name,await replayCreate(db,ctx,name,item)));
   return Response.json({result});
  }
  let existing=null;
  if(['update','delete'].includes(operation)) {
   existing=await db[name].get(body.id);
   if(!existing || !(await visible(db,ctx,name,existing))) fail(404,'Record not found');
   // A main admin's account is changed or removed only by a main admin, stays
   // an admin while the switch is on, and the last main admin is never removed.
   if(name==='User' && hasMainAdminSwitch(existing)) {
    if(!isMainAdmin(ctx.user)) fail(403,'Only a main admin can change a main admin');
    if(operation==='update' && Object.hasOwn(body.data||{},'role') && body.data.role!=='admin') fail(409,'Switch off main admin first, then change the role');
    if(operation==='delete' && isMainAdmin(existing) && !(await otherMainAdmins(db,existing.id)).length) fail(409,'Keep at least one main admin');
   }
  }
  if(operation==='delete') {
   if(name==='Company') fail(409,'Use the protected company deletion workflow');
   // A mechanic may take a part back off an open job (cleanJobPart checks it is open).
   if(ctx.user.role!=='admin'&&MAINTENANCE.has(name)&&!(ctx.user.role==='mechanic'&&name==='WorkshopJobPart'))fail(403,'Maintenance deletion is admin-only');
   if(ctx.user.role!=='admin' && !(ctx.user.role==='company' && COMPANY_READ.has(name) && name!=='Company') && !(ctx.user.role==='mechanic' && MAINTENANCE.has(name) && name!=='Vehicle') && !(name==='GroupMessage' && existing.sender_id===ctx.user.id)) fail(403,'Delete forbidden');
   // Deleting an old schedule does not need its now-removed vehicle/company
   // to pass create/update validation. Visibility and admin checks ran above.
   // Other deletes keep their rules (invoices, for one), except that an
   // administrator's delete does not need the record's company to still exist.
   if(name!=='MaintenanceSchedule') await prepare(db,{...ctx,adminDelete:ctx.user.role==='admin'},name,{},existing);
   await db[name].delete(body.id);
   return Response.json({result:{ok:true}});
  }
  const data=await prepare(db,ctx,name,body.data,existing);
  if(name==='User' && ctx.user.role==='admin' && Object.hasOwn(data,'company_id')) {
   await approveMembership(db,{...existing,...data},data.company_id);
  }
  if(name==='User' && operation==='update' && existing.id===ctx.user.id
     && (Object.hasOwn(data,'display_name') || Object.hasOwn(data,'full_name'))) {
   const row=await base44.asServiceRole.updateUserProfile(ctx.user.id,data);
   return Response.json({result:await projectRecord(db,ctx,name,row)});
  }
  const row=operation==='create' ? await replayCreate(db,ctx,name,data) : await db[name].update(body.id,data);
  if(name==='KioskDevice' && operation==='update') {
   await moveBusTablet(db,existing,{...existing,...row});
   await leftBusInAdmin(db,existing,{...existing,...row});
  }
  return Response.json({result:await projectRecord(db,ctx,name,row)});
 } catch(error) {
  // SDK transport errors may carry their status on response rather than directly.
  // Preserve throttling so clients back off instead of treating it as a server crash.
  const raw=Number(error?.status ?? error?.response?.status ?? error?.originalError?.response?.status);
  const status=Number.isInteger(raw)&&raw>=400&&raw<=599?raw:500;
  if(status===429||status>=500)console.error(JSON.stringify({event:'entity_request_failed',stage:failureStage,status}));
  return Response.json({error:status===429?'Service busy. Please try again shortly.':error.status ? error.message : 'Entity request failed'},
   {status,headers:status===429?{'Retry-After':'30'}:{}});
 }
}