import { describe, it, expect } from "vitest";
import { load, mock, request } from "../../../security-tests/helpers.js";

// Driver phone app: a signed-in person is a driver only when an admin put
// their email on a Driver record and switched the phone app on.
function phone({ role = "staff", access = true, email = "Caller@Test.invalid" } = {}) {
  const sdk = mock(role);
  sdk.tables.Driver = [
    { id: "drv", full_name: "Dana Driver", email, auth_user_id: "mock-auth-caller", phone: "+1 473 555 0100", company_id: "a", company_name: "A", phone_app_access: access },
  ];
  sdk.tables.Vehicle[0].driver_email = "caller@test.invalid";
  sdk.tables.Vehicle[0].route_id = "route-a";
  sdk.tables.Vehicle[1].driver_email = "caller@test.invalid"; // another company's bus
  sdk.tables.Route = [{ id: "route-a", company_id: "a", name: "Coastal", stops: [
    { name: "Grand Anse", lat: 12.0, lng: -61.78, order: 2 },
    { name: "Town", lat: 12.05, lng: -61.75, order: 0 },
  ] }];
  sdk.tables.User.push(
    { id: "p1", role: "staff", email: "p1@test.invalid", full_name: "Jane Rider", pickup_lat: 12.049, pickup_lng: -61.751, phone: "555" },
    { id: "p2", role: "staff", email: "p2@test.invalid", full_name: "Other Bus", pickup_lat: 12.0, pickup_lng: -61.78 },
    { id: "p3", role: "staff", email: "p3@test.invalid", full_name: "Sam", skip_pickup_today: true, skip_pickup_until: new Date(Date.now() + 3600e3).toISOString() },
  );
  sdk.tables.CompanyMembership.push(
    { id: "m1", user_id: "p1", company_id: "a", scope: "passenger", active: true, vehicle_id: "bus-a" },
    { id: "m2", user_id: "p2", company_id: "a", scope: "passenger", active: true, vehicle_id: "bus-other" },
    { id: "m3", user_id: "p3", company_id: "a", scope: "passenger", active: true },
  );
  sdk.tables.CompanyMembership[0].vehicle_id = "bus-other"; // the caller rides a different bus
  sdk.tables.Contact = [];
  sdk.tables.GroupMessage = [
    { id: "g1", vehicle_id: "bus-a", company_id: "a", channel: "dispatch", sender_role: "admin", sender_name: "Dispatch", text: "Road closed", created_date: "2026-10-07T08:00:00Z" },
    { id: "g2", vehicle_id: "bus-a", company_id: "a", channel: "staff", sender_role: "staff", sender_name: "Jane", text: "Passenger chat", created_date: "2026-10-07T08:01:00Z" },
    { id: "g3", vehicle_id: "bus-b", company_id: "b", channel: "dispatch", sender_role: "admin", text: "Other company", created_date: "2026-10-07T08:02:00Z" },
  ];
  sdk.tables.DriverDocument = [
    { id: "d1", driver_id: "drv", company_id: "a", kind: "license", file_uri: "private/licence.jpg", expiry_date: "2027-01-01" },
    { id: "d2", driver_id: "drv", company_id: "b", kind: "insurance", file_uri: "private/foreign.jpg" },
  ];
  sdk.tables.PushToken = [];
  const uploads = [];
  sdk.asServiceRole.integrations.Core.UploadPrivateFile = async ({ file }) => { uploads.push(file); return { file_uri: `private/${file.name}` }; };
  sdk.asServiceRole.integrations.Core.CreateFileSignedUrl = async ({ file_uri, expires_in }) => ({ signed_url: `https://signed.test/${file_uri}?ttl=${expires_in}` });
  const api = load("driverPhone", sdk, ["driverPhoneTokens"]);
  const send = async (body) => {
    const res = await api.default(request(body));
    return { status: res.status, body: await res.json() };
  };
  return { sdk, api, send, uploads };
}
const photo = (mime = "image/jpeg") => ({ data_base64: btoa("fake-image-bytes"), mime_type: mime });

describe("driver phone sign-in", () => {
  it("refuses people who are not signed in", async () => {
    const { send } = phone({ role: null });
    expect((await send({ action: "me" })).status).toBe(401);
  });

  it("refuses a signed-in person with no driver record, whatever role they picked", async () => {
    const { sdk, send } = phone({ role: "driver" });
    sdk.tables.Driver = [];
    const res = await send({ action: "me" });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("NOT_A_DRIVER");
  });

  it("rejects an email-only match without the admin-linked Supabase identity", async () => {
    const { sdk, send } = phone();
    delete sdk.tables.Driver[0].auth_user_id;
    const result = await send({ action: "me" });
    expect(result.status).toBe(403);
    expect(result.body.code).toBe("NOT_A_DRIVER");
  });

  it("refuses a driver record whose phone app switch is off", async () => {
    const { send } = phone({ access: false });
    expect((await send({ action: "today" })).status).toBe(403);
  });

  it("refuses a Supabase auth account linked to two drivers", async () => {
    const { sdk, send } = phone();
    sdk.tables.Driver.push({ id: "drv-b", full_name: "Dana", email: "caller@test.invalid", auth_user_id: "mock-auth-caller", company_id: "b", phone_app_access: true });
    expect((await send({ action: "me" })).status).toBe(403);
  });

  it("matches the email without caring about case and lists only that company's assigned buses", async () => {
    const { send } = phone();
    const res = await send({ action: "me" });
    expect(res.status).toBe(200);
    expect(res.body.driver.name).toBe("Dana Driver");
    expect(res.body.buses.map((b) => b.id)).toEqual(["bus-a"]);
  });
});

describe("driver phone today", () => {
  it("shows the bus, ordered stops and who is picked up where, without addresses or numbers", async () => {
    const { send } = phone();
    const res = await send({ action: "today" });
    expect(res.status).toBe(200);
    expect(res.body.route.stops.map((s) => s.name)).toEqual(["Town", "Grand Anse"]);
    expect(res.body.pickups).toEqual([
      { ref: "p1", name: "Jane R.", stop: "Town", skipping: false, late: false, ride: { state: "not_yet" } },
      { ref: "p3", name: "Sam", stop: "", skipping: true, late: false, ride: { state: "not_yet" } },
    ]);
    expect(JSON.stringify(res.body.pickups)).not.toMatch(/555|12\.049|p1@/);
  });

  it("will not open another company's bus", async () => {
    const { send } = phone();
    expect((await send({ action: "today", vehicle_id: "bus-b" })).status).toBe(403);
    expect((await send({ action: "messages", vehicle_id: "bus-b" })).status).toBe(403);
  });
});

describe("driver phone messages", () => {
  it("shows dispatch, manager and passenger messages for the driver's own bus only", async () => {
    const { send } = phone();
    const res = await send({ action: "messages" });
    expect(res.body.messages.map((m) => [m.id, m.channel])).toEqual([["g1", "dispatch"], ["g2", "staff"]]);
    expect(res.body.messages[1]).toMatchObject({ sender_name: "Jane", text: "Passenger chat", mine: false });
  });

  it("sends as the driver, on dispatch unless another chat is chosen", async () => {
    const { sdk, send } = phone();
    const res = await send({ action: "send", channel: "mechanic", text: " Running <b>5</b> min late " });
    expect(res.status).toBe(200);
    expect(sdk.tables.GroupMessage.at(-1)).toMatchObject({
      vehicle_id: "bus-a", company_id: "a", channel: "dispatch", sender_role: "driver", sender_name: "Dana Driver", text: "Running b5/b min late",
    });
    expect(res.body.message.mine).toBe(true);
    expect((await send({ action: "send", text: "   " })).status).toBe(400);
  });

  it("replies to the bus's passengers and alerts the passengers riding it", async () => {
    const { sdk } = phone();
    sdk.testSecrets = { TT_ATOMIC_STORE_URL: "https://example.supabase.co", TT_ATOMIC_SERVICE_ROLE_KEY: "sb_secret_synthetic-test-key-never-real", FIREBASE_SERVICE_ACCOUNT: "{}" };
    const api = load("driverPhone", sdk); // push switched on
    const send = async (body) => { const r = await api.default(request(body)); return { status: r.status, body: await r.json() }; };
    sdk.tables.NotificationLog = [];
    sdk.tables.PushToken = [
      { email: "p1@test.invalid", token: "RIDER-THIS-BUS" },
      { email: "p2@test.invalid", token: "RIDER-OTHER-BUS" },
    ];
    const res = await send({ action: "send", channel: "staff", text: "Two minutes away" });
    expect(res.status).toBe(200);
    expect(sdk.tables.GroupMessage.at(-1)).toMatchObject({ vehicle_id: "bus-a", company_id: "a", channel: "staff", sender_role: "driver", text: "Two minutes away" });
    const told = sdk.tables.NotificationLog.flatMap((row) => row.recipients || []);
    expect(told).toContain("p1@test.invalid");
    expect(told).not.toContain("p2@test.invalid");
  });
});

describe("driver phone problem reports", () => {
  it("stores photos privately and links them to the report", async () => {
    const { sdk, send, uploads } = phone();
    const res = await send({ action: "report", type: "breakdown", details: "Flat tyre", photos: [photo(), photo("image/png")] });
    expect(res.status).toBe(200);
    expect(uploads).toHaveLength(2);
    expect(sdk.tables.Incident.at(-1)).toMatchObject({
      vehicle_id: "bus-a", company_id: "a", type: "breakdown", details: "Flat tyre", source: "driver_phone", status: "open",
      // The driver's key (driverKey): how shifts and reports find them, in lower case.
      driver_email: "caller@test.invalid", photo_uris: [expect.stringMatching(/^private\/report-.*\.jpg$/), expect.stringMatching(/\.png$/)],
    });
  });

  it("refuses too many photos, other file types and empty reports", async () => {
    const { sdk, send } = phone();
    expect((await send({ action: "report", details: "x", photos: [photo(), photo(), photo(), photo()] })).status).toBe(400);
    expect((await send({ action: "report", details: "x", photos: [photo("text/html")] })).status).toBe(400);
    expect((await send({ action: "report", details: "  " })).status).toBe(400);
    expect(sdk.tables.Incident || []).toHaveLength(0);
  });
});

describe("driver phone documents and alerts", () => {
  it("returns only the driver's own company documents through short-lived links", async () => {
    const { send } = phone();
    const res = await send({ action: "documents" });
    expect(res.body.documents).toEqual([
      expect.objectContaining({ kind: "license", expiry_date: "2027-01-01", url: "https://signed.test/private/licence.jpg?ttl=120" }),
    ]);
  });

  it("reaches the phone only while the switch is on and the driver is on that bus", async () => {
    const { sdk, send, api } = phone();
    expect((await send({ action: "register_push", token: "PHONE-TOKEN-0123456789" })).status).toBe(200);
    expect(sdk.tables.PushToken).toEqual([expect.objectContaining({ token: "PHONE-TOKEN-0123456789", role: "driver_phone", company_id: "a" })]);
    const bus = () => sdk.tables.Vehicle[0];
    expect(await api.driverPhoneTokens(sdk, bus())).toEqual(["PHONE-TOKEN-0123456789"]);
    sdk.tables.Driver[0].phone_app_access = false;
    expect(await api.driverPhoneTokens(sdk, bus())).toEqual([]);
    sdk.tables.Driver[0].phone_app_access = true;
    bus().driver_email = "someone-else@test.invalid";
    expect(await api.driverPhoneTokens(sdk, bus())).toEqual([]);
  });

  it("never takes over another person's notification row", async () => {
    const { sdk, send } = phone();
    sdk.tables.PushToken = [{ id: "t-admin", token: "SHARED-TOKEN-0123456789", email: "admin@test.invalid", role: "admin" }];
    await send({ action: "register_push", token: "SHARED-TOKEN-0123456789" });
    expect(sdk.tables.PushToken.find((t) => t.id === "t-admin")).toMatchObject({ email: "admin@test.invalid", role: "admin" });
  });
});

describe("driver phone fields in admin screens", () => {
  const call = (sdk, body) => load("entityAccess", sdk).default(request(body));
  it("lets only administrators switch the phone app on", async () => {
    const manager = mock("company");
    manager.tables.Driver = [{ id: "drv", full_name: "Dana", company_id: "a" }];
    expect((await call(manager, { entity: "Driver", operation: "update", id: "drv", data: { phone_app_access: true } })).status).toBe(403);
    const admin = mock("admin");
    admin.tables.Driver = [{ id: "drv", full_name: "Dana", company_id: "a" }];
    expect((await call(admin, { entity: "Driver", operation: "update", id: "drv", data: { phone_app_access: true } })).status).toBe(200);
    expect(admin.tables.Driver[0].phone_app_access).toBe(true);
  });

  it("never lets the app write report photo links directly", async () => {
    const admin = mock("admin");
    admin.tables.Incident = [{ id: "inc", company_id: "a", type: "other" }];
    expect((await call(admin, { entity: "Incident", operation: "update", id: "inc", data: { photo_uris: ["private/licence.jpg"] } })).status).toBe(403);
  });
});

describe("passenger messages reach the driver phone", () => {
  it("alerts the bus's driver when a passenger writes in the bus chat", async () => {
    const sdk = mock("staff");
    sdk.testSecrets = { TT_ATOMIC_STORE_URL: "https://example.supabase.co", TT_ATOMIC_SERVICE_ROLE_KEY: "sb_secret_synthetic-test-key-never-real", FIREBASE_SERVICE_ACCOUNT: "{}" };
    sdk.tables.Driver = [{ id: "drv", full_name: "Dana Driver", email: "dana@test.invalid", company_id: "a", phone_app_access: true }];
    sdk.tables.Vehicle[0].driver_email = "dana@test.invalid";
    sdk.tables.CompanyMembership[0].vehicle_id = "bus-a";
    sdk.tables.GroupMessage = [{ id: "m1", sender_id: "caller", vehicle_id: "bus-a", company_id: "a", channel: "staff", sender_role: "staff", text: "Are you close?" }];
    sdk.tables.PushToken = [{ email: "dana@test.invalid", role: "driver_phone", company_id: "a", token: "DANA-PHONE" }];
    sdk.tables.NotificationLog = [];
    const res = await load("notifyAdminMessage", sdk).default(request({ message_id: "m1" }));
    expect(res.status).toBe(200);
    expect(sdk.tables.NotificationLog.flatMap((row) => row.recipients || [])).toContain("dana@test.invalid");
  });
});

describe("driver trip direction", () => {
  it("saves only direction on the assigned bus and returns it after reload", async () => {
    const {sdk,send}=phone();
    const original=structuredClone(sdk.tables.Vehicle[0]);
    expect((await send({action:"set_direction",vehicle_id:"bus-a",direction:"to_home",company_id:"b",driver_email:"other"})).status).toBe(200);
    expect(sdk.tables.Vehicle[0]).toMatchObject({...original,trip_direction:"to_home",return_pickup_state:"pending"});
    expect((await send({action:"today",vehicle_id:"bus-a"})).body.bus.trip_direction).toBe("to_home");
    expect((await send({action:"set_direction",vehicle_id:"bus-a",direction:"to_work"})).status).toBe(200);
    expect(sdk.tables.Vehicle[0].trip_direction).toBe("to_work");
  });
  it("refuses invalid directions, foreign buses and non-drivers", async () => {
    const {sdk,send}=phone();
    expect((await send({action:"set_direction",vehicle_id:"bus-a",direction:"elsewhere"})).status).toBe(400);
    expect((await send({action:"set_direction",vehicle_id:"bus-b",direction:"to_home"})).status).toBe(403);
    sdk.tables.Driver=[];
    expect((await send({action:"set_direction",vehicle_id:"bus-a",direction:"to_home"})).status).toBe(403);
    expect(sdk.tables.Vehicle.every(v=>!v.trip_direction)).toBe(true);
  });
});

describe("driver phone passenger marks", () => {
  const rider = (sdk) => {
    sdk.tables.StaffCheckIn = [];
    sdk.tables.RideException = [];
    sdk.tables.AuditLog = [];
    sdk.tables.DriverShift = [{ id: "sh1", vehicle_id: "bus-a", company_id: "a", started_at: new Date(Date.now() - 3600e3).toISOString() }];
    sdk.tables.NfcCard = [{ id: "c1", company_id: "a", holder_source: "user", holder_id: "p1", card_uid: "04AABBCC", is_active: true }];
  };

  it("shows a passenger on board from their own card tap, without sending the card number", async () => {
    const { sdk, send } = phone();
    rider(sdk);
    sdk.tables.StaffCheckIn.push({ id: "t1", company_id: "a", vehicle_id: "bus-a", card_tag: "04AABBCC", status: "boarded", boarded_at: new Date(Date.now() - 600e3).toISOString() });
    const res = await send({ action: "today" });
    const jane = res.body.pickups.find((p) => p.ref === "p1");
    expect(jane.ride.state).toBe("on_board");
    expect(JSON.stringify(res.body)).not.toContain("04AABBCC");
  });

  it("marks a no-show with the driver's name, then takes it back", async () => {
    const { sdk, send } = phone();
    rider(sdk);
    const res = await send({ action: "ride_mark", ref: "p1", kind: "no_show", note: "Waited 2 minutes" });
    expect(res.status).toBe(200);
    expect(res.body.ride.state).toBe("no_show");
    expect(sdk.tables.RideException[0]).toMatchObject({ kind: "no_show", person_ref: "p1", recorded_by: "Dana Driver", run_key: "shift:sh1", vehicle_id: "bus-a" });
    expect(sdk.tables.AuditLog[0]).toMatchObject({ actor_role: "driver", entity: "RideException", page: "/driver-phone" });
    expect((await send({ action: "today" })).body.pickups.find((p) => p.ref === "p1").ride.state).toBe("no_show");
    expect((await send({ action: "ride_mark", ref: "p1", kind: "undo_no_show" })).body.ride.state).toBe("not_yet");
  });

  it("records got on without a tap as a boarding marked for review", async () => {
    const { sdk, send } = phone();
    rider(sdk);
    const res = await send({ action: "ride_mark", ref: "p1", kind: "got_on" });
    expect(res.body.ride).toMatchObject({ state: "on_board", by_driver: true });
    expect(sdk.tables.StaffCheckIn[0]).toMatchObject({ status: "boarded", review_reason: "driver_correction", check_in_method: "manual", person_key: "user:p1", card_tag: "04AABBCC" });
    expect((await send({ action: "ride_mark", ref: "p1", kind: "no_show" })).status).toBe(409);
  });

  it("won't mark someone who doesn't ride this bus, or on another company's bus", async () => {
    const { sdk, send } = phone();
    rider(sdk);
    expect((await send({ action: "ride_mark", ref: "p2", kind: "no_show" })).status).toBe(404);
    expect((await send({ action: "ride_mark", ref: "p1", kind: "no_show", vehicle_id: "bus-b" })).status).toBe(403);
    expect((await send({ action: "ride_mark", ref: "p1", kind: "delete" })).status).toBe(400);
    expect(sdk.tables.RideException).toEqual([]);
  });
});

describe("driver phone and regular days off", () => {
  it("lists a passenger as not riding on a day the office approved, in that direction only", async () => {
    const { sdk, send } = phone();
    const weekday = new Date(new Date().toLocaleDateString("en-CA", { timeZone: "America/Grenada" }) + "T12:00:00Z").getUTCDay();
    sdk.tables.User.find((u) => u.id === "p1").ride_pattern = { days: [weekday], direction: "to_home", from: "2020-01-01", until: "" };
    sdk.tables.Vehicle[0].trip_direction = "to_home";
    expect((await send({ action: "today" })).body.pickups.find((p) => p.ref === "p1").skipping).toBe(true);
    sdk.tables.Vehicle[0].trip_direction = "to_work";
    expect((await send({ action: "today" })).body.pickups.find((p) => p.ref === "p1").skipping).toBe(false);
  });
});

describe("driver phone: what the bus tablet has", () => {
  it("gets today's staff schedule runs and this bus's open jobs", async () => {
    const { sdk, send } = phone();
    const allDays = { weekday: { pickup: "05:00", dropoff: "19:30" }, holiday: { pickup: "05:00", dropoff: "19:30" } };
    sdk.tables.StaffShift = [{ id: "s1", company_id: "a", name: "Early", active: true, times: allDays, runs: { to_work: { vehicle_id: "bus-a", adjust: {} }, to_home: { vehicle_id: "bus-a", adjust: {} } } }];
    sdk.tables.StaffShiftAssignment = [];
    sdk.tables.ScheduleHoliday = [];
    sdk.tables.Trip = [
      { id: "t1", company_id: "a", vehicle_id: "bus-a", status: "scheduled", scheduled_time: "2026-12-14T14:00:00Z", pickup_name: "Airport", dropoff_name: "Hotel", price: 120 },
      { id: "t2", company_id: "a", vehicle_id: "bus-a", status: "completed", scheduled_time: "2026-12-13T14:00:00Z" },
      { id: "t3", company_id: "b", vehicle_id: "bus-b", status: "scheduled" },
    ];
    const r = await send({ action: "today" });
    expect(r.status).toBe(200);
    expect(r.body.schedule.runs.map((x) => x.direction)).toEqual(["to_work", "to_home"]);
    expect(r.body.jobs.map((j) => j.id)).toEqual(["t1"]);
    expect(r.body.jobs[0].price).toBeUndefined();
    expect(r.body.sos).toBe(false);
  });

  it("sends an SOS for the driver's bus, and cancels it", async () => {
    const { sdk, send } = phone();
    const r = await send({ action: "sos" });
    expect(r.status).toBe(200);
    expect(sdk.tables.Vehicle[0].status).toBe("emergency");
    expect(sdk.tables.Incident.at(-1)).toMatchObject({ type: "emergency", vehicle_id: "bus-a", company_id: "a", source: "driver_phone" });
    expect((await send({ action: "today" })).body.sos).toBe(true);
    expect((await send({ action: "cancel_sos" })).status).toBe(200);
    expect(sdk.tables.Vehicle[0].status).toBe("on_trip");
    expect((await send({ action: "sos", vehicle_id: "bus-b" })).status).toBe(403);
  });

  it("takes a job through its steps, only on the driver's own bus", async () => {
    const { sdk, send } = phone();
    sdk.tables.Trip = [
      { id: "t1", company_id: "a", vehicle_id: "bus-a", status: "scheduled", scheduled_time: "2026-12-14T14:00:00Z" },
      { id: "t9", company_id: "a", vehicle_id: "bus-other", status: "scheduled" },
    ];
    expect((await send({ action: "job_step", trip_id: "t1", step: "accept" })).body.trip.driver_accepted_at).toBeTruthy();
    expect((await send({ action: "job_step", trip_id: "t1", step: "on_the_way" })).body.trip.status).toBe("on_the_way");
    expect(sdk.tables.Vehicle[0].status).toBe("on_trip");
    expect((await send({ action: "job_step", trip_id: "t1", step: "arrived" })).body.trip.status).toBe("arrived");
    expect((await send({ action: "job_step", trip_id: "t1", step: "completed" })).body.trip.status).toBe("completed");
    expect(sdk.tables.Vehicle[0].status).toBe("idle");
    // Sent again: nothing changes.
    expect((await send({ action: "job_step", trip_id: "t1", step: "arrived" })).body.trip.status).toBe("completed");
    expect((await send({ action: "job_step", trip_id: "t9", step: "accept" })).status).toBe(403);
    expect((await send({ action: "job_step", trip_id: "t1", step: "cancel" })).status).toBe(400);
  });
});
