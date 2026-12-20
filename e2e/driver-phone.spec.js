import {withAdminBatch} from "./helpers/adminBatchMock.js";
import {test,expect} from '@playwright/test';

// The driver phone app at phone size, with every backend call mocked.
const SHOTS=process.env.TT_SHOT_DIR||'';
const shot=async(page,name)=>{ if(SHOTS) await page.screenshot({path:`${SHOTS}/${name}.png`}); };
test.use({viewport:{width:412,height:915},deviceScaleFactor:2,isMobile:true,hasTouch:true});

const TODAY={
 buses:[{id:'bus-a',name:'Bus 12',plate_number:'HA 1234',fleet_number:'12'}],
 bus:{id:'bus-a',name:'Bus 12',plate_number:'HA 1234',fleet_number:'12'},
 route:{id:'route-a',name:'Grand Anse morning',stops:[{name:'Town',order:0,lat:12.05,lng:-61.75},{name:'True Blue',order:1,lat:12.02,lng:-61.76},{name:'Grand Anse',order:2,lat:12.0,lng:-61.78}]},
 pickups:[{name:'Jane R.',stop:'Town',skipping:false,late:false},{name:'Marcus T.',stop:'Town',skipping:false,late:true},{name:'Keisha B.',stop:'True Blue',skipping:false,late:false},{name:'Sam',stop:'',skipping:true,late:false}],
 shift:null,
 last_shift:{started_at:'2026-10-06T10:40:00Z',ended_at:'2026-10-06T18:15:00Z'},
 notices:[{id:'n1',title:'Road works',message:'Use the bypass at Morne Rouge until Friday.',created_date:'2026-10-07T07:00:00Z'}],
 contacts:{dispatch_phone:'+1 473 555 0100',manager_phone:'+1 473 555 0199'},
 workplace:{name:'Coyaba Resort'},
};
const ME={driver:{name:'Dana Driver',email:'dana.driver@gmail.com',phone:'+1 473 555 0123'},company:{id:'a',name:'Coyaba Transport'},buses:[TODAY.bus]};
const MESSAGES=[
 {id:'g1',channel:'dispatch',sender_role:'admin',sender_name:'Dispatch',text:'Morning Dana, Bus 12 is fuelled and ready.',created_date:'2026-10-07T10:02:00Z',mine:false},
 {id:'g2',channel:'dispatch',sender_role:'driver',sender_name:'Dana Driver',text:'Thanks, heading out at 6:45.',created_date:'2026-10-07T10:05:00Z',mine:true},
];
const in20days=new Date(Date.now()+20*86400e3).toISOString().slice(0,10);

async function phone(page,{refuse=false,failDirection=false,today=TODAY,messages=MESSAGES,user={id:'u1',email:'dana.driver@gmail.com',full_name:'Dana Driver',role:'user'}}={}) {
 const calls=[];
 let currentToday=structuredClone(today);
 let directionFailed=false;
 await page.addInitScript(()=>{ localStorage.setItem('sb-localhost-auth-token',JSON.stringify({access_token:'mock-authenticated-session',refresh_token:'test-refresh-token',token_type:'bearer',expires_in:3600,expires_at:4102444800,user:{id:'test-user'}})); });
 await page.route('https://api.mapbox.com/**',r=>r.fulfill({status:404,body:''}));
 await page.route('**/api/**',withAdminBatch(async route=>{
  const url=route.request().url();
  if(url.includes('/functions/v1/driverPhone')) {
   const body=route.request().postDataJSON();calls.push(body);
   if(refuse) return route.fulfill({status:403,json:{error:'Ask your administrator to put this email on your driver record and switch on "Can use the phone app".',code:'NOT_A_DRIVER'}});
   if(body.action==='set_direction') {
     if(failDirection && !directionFailed) {directionFailed=true;return route.fulfill({status:503,json:{error:"Couldn't save direction. Try again."}});}

     currentToday.bus.trip_direction=body.direction;
     return route.fulfill({json:{ok:true,direction:body.direction}});
   }
   const reply={me:ME,today:currentToday,messages:{messages},documents:{documents:[
     {id:'d1',kind:'license',document_number:'GD-55821',expiry_date:in20days,file_name:'licence.jpg',url:'https://files.test/licence.jpg'},
     {id:'d2',kind:'insurance',document_number:'',expiry_date:'2027-08-31',file_name:'insurance.pdf',url:'https://files.test/ins.pdf'}]},
    send:{message:{id:'g3',channel:body.channel,sender_role:'driver',sender_name:'Dana Driver',text:body.text,created_date:new Date().toISOString(),mine:true}},
    report:{ok:true,incident:{id:'inc1',type:body.type,photos:(body.photos||[]).length}},register_push:{ok:true},
    ride_mark:{ok:true,ref:body.ref,ride:body.kind==='no_show'?{state:'no_show',at:new Date().toISOString(),id:'x1'}:body.kind==='got_on'?{state:'on_board',at:new Date().toISOString(),by_driver:true}:{state:'not_yet'}}}[body.action];
   return route.fulfill({json:reply||{error:'Unknown action'}});
  }
  if(url.includes('/functions/v1/companyAccess')) return route.fulfill({status:401,json:{error:'Company code required',code:'COMPANY_ACCESS_REQUIRED'}});
  if(url.includes('/functions/v1/entityAccess')) {
   const body=route.request().postDataJSON();
   if(body.entity==='User' && body.operation==='get') return route.fulfill({json:{result:user}});
   return route.fulfill({json:{result:[]}});
  }
  if(url.includes('/functions/v1/entityAccess')&&route.request().postDataJSON()?.entity==='User'&&route.request().postDataJSON()?.id==='me') return route.fulfill({json:{result:user}});
  return route.fulfill({json:{id:'test-app',public_settings:{authentication_required:false}}});
 }));
 return calls;
}

test('a driver opens stops and pickups from buttons on Today',async({page})=>{
 await phone(page);
 await page.goto('/staff');
 await expect(page).toHaveURL(/\/driver-phone$/);
 await expect(page.getByRole('heading',{name:'Today',exact:true})).toBeVisible();
 await expect(page.getByText('Bus 12',{exact:true})).toBeVisible();
 await expect(page.getByText('Not on shift',{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Start shift'})).toBeVisible();
 await expect(page.getByRole('list',{name:'Passengers to pick up'})).toHaveCount(0);
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await expect(page.getByText('Town',{exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Passenger list',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'Passenger list',exact:true})).toBeVisible();
 // Who to pick up: name, with the stop beside it, in the order the bus reaches the stops.
 const rows=page.getByRole('list',{name:'Passengers to pick up'}).getByRole('listitem');
 await expect(rows).toHaveCount(3);
 await expect(rows.nth(0)).toContainText('Jane R.');await expect(rows.nth(0)).toContainText('Town');
 await expect(rows.nth(1)).toContainText('Marcus T.');await expect(rows.nth(1)).toContainText('Running late');await expect(rows.nth(1)).toContainText('Town');
 await expect(rows.nth(2)).toContainText('Keisha B.');await expect(rows.nth(2)).toContainText('True Blue');
 await expect(page.getByText('Not riding today: Sam')).toBeVisible();
 await shot(page,'01-today-passengers');
 await page.getByRole('button',{name:'Close',exact:true}).click();
 await expect(page.getByRole('list',{name:'Passengers to pick up'})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Passenger list',exact:true})).toBeFocused();
 await page.getByRole('button',{name:'Bus stops',exact:true}).click();
 const stops=page.getByRole('dialog',{name:'Bus stops',exact:true});
 await expect(stops).toBeVisible();
 await expect(stops.getByRole('listitem')).toHaveCount(3);
 await expect(stops.getByRole('listitem').nth(0)).toContainText('Town');
 await expect(stops.getByRole('listitem').nth(1)).toContainText('True Blue');
 await expect(stops.getByRole('listitem').nth(2)).toContainText('Grand Anse');
 await shot(page,'02-today-stops');
 await page.keyboard.press('Escape');
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Bus stops',exact:true})).toBeFocused();
 await expect(page.getByRole('link',{name:'Call'}).first()).toHaveAttribute('href','tel:+14735550100');
});

test('messages from dispatch show and the driver can reply',async({page})=>{
 const calls=await phone(page);
 await page.goto('/driver-phone/messages');
 await expect(page.getByText('Morning Dana, Bus 12 is fuelled and ready.')).toBeVisible();
 await page.getByLabel('Message',{exact:true}).fill('Flat tyre at True Blue, waiting for help');
 await page.getByRole('button',{name:'Send message'}).click();
 await expect(page.getByRole('list',{name:'Messages'}).getByText('Flat tyre at True Blue, waiting for help')).toBeVisible();
 expect(calls.find(c=>c.action==='send')).toMatchObject({channel:'dispatch',vehicle_id:'bus-a',text:'Flat tyre at True Blue, waiting for help'});
 await shot(page,'03-messages');
});

test('passenger messages show on the phone and the driver can reply to them',async({page})=>{
 const fromRider={id:'g9',channel:'staff',sender_role:'staff',sender_name:'Jane R.',text:'Are you close to Town?',created_date:'2026-10-07T10:10:00Z',mine:false};
 const calls=await phone(page,{messages:[...MESSAGES,fromRider]});
 await page.goto('/driver-phone/messages');
 // Opens on the conversation with the newest message.
 await expect(page.getByRole('tab',{name:/^Passengers/})).toHaveAttribute('aria-selected','true');
 await expect(page.getByText('Are you close to Town?')).toBeVisible();
 await expect(page.getByText('Jane R.',{exact:true})).toBeVisible();
 await expect(page.getByText('Morning Dana, Bus 12 is fuelled and ready.')).toHaveCount(0);
 await expect(page.getByRole('tab',{name:'Dispatch (new)'})).toBeVisible();
 await page.getByLabel('Message',{exact:true}).fill('Two minutes away');
 await page.getByRole('button',{name:'Send message'}).click();
 // The message joins the conversation and the box empties for the next one.
 await expect(page.getByRole('list',{name:'Messages'}).getByText('Two minutes away')).toBeVisible();
 await expect(page.getByLabel('Message',{exact:true})).toHaveValue('');
 expect(calls.find(c=>c.action==='send')).toMatchObject({channel:'staff',vehicle_id:'bus-a',text:'Two minutes away'});
 await shot(page,'03b-passenger-messages');
 await page.getByRole('tab',{name:'Dispatch (new)'}).click();
 await expect(page.getByText('Morning Dana, Bus 12 is fuelled and ready.')).toBeVisible();
 await expect(page.getByRole('tab',{name:'Dispatch',exact:true})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
});

test('a problem report goes out with its photo',async({page})=>{
 const calls=await phone(page);
 await page.goto('/driver-phone/report');
 await page.getByRole('button',{name:'Breakdown'}).click();
 await page.getByLabel('Details').fill('Engine light on, pulled over at Morne Rouge.');
 // A real 1x1 PNG, shrunk to JPEG on the phone before sending.
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
 await page.locator('input[type=file]').setInputFiles({name:'engine.png',mimeType:'image/png',buffer:png});
 await expect(page.getByRole('img',{name:'Photo 1'})).toBeVisible();
 await shot(page,'04-report');
 await page.getByRole('button',{name:'Send report'}).click();
 await expect(page.getByRole('heading',{name:'Report sent to dispatch'})).toBeVisible();
 const sent=calls.find(c=>c.action==='report');
 expect(sent).toMatchObject({type:'breakdown',details:'Engine light on, pulled over at Morne Rouge.',vehicle_id:'bus-a'});
 expect(sent.photos).toHaveLength(1);
 expect(sent.photos[0].mime_type).toBe('image/jpeg');
 expect(sent.photos[0]).not.toHaveProperty('preview');
 await shot(page,'05-report-sent');
});

test('Me shows documents with their expiry',async({page})=>{
 await phone(page);
 await page.goto('/driver-phone/me');
 await expect(page.getByText(/^Expires in 2\d days/)).toBeVisible();
 await expect(page.getByText(/^Valid until/)).toBeVisible();
 await expect(page.getByRole('button',{name:'Turn on notifications'})).toBeVisible();
 await shot(page,'06-me');
});

test('Me has a Delete account button that asks first and does nothing on Cancel',async({page})=>{
 await phone(page);
 let deletes=0;
 await page.route('**/functions/v1/deleteAccount',r=>{deletes++;return r.fulfill({json:{ok:true}});});
 await page.goto('/driver-phone/me');
 await page.getByRole('button',{name:'Delete account'}).click();
 const box=page.getByRole('alertdialog');
 await expect(box).toContainText('Delete your account?');
 await box.getByRole('button',{name:'Cancel'}).click();
 await expect(box).toBeHidden();
 expect(deletes).toBe(0);
});
test('an account that is not a driver is refused with a way out',async({page})=>{
 await phone(page,{refuse:true});
 await page.goto('/driver-phone');
 await expect(page.getByRole('heading',{name:"This account isn't set up for the driver app"})).toBeVisible();
 await expect(page.getByText('dana.driver@gmail.com')).toBeVisible();
 // A driver who tried Gmail is pointed to their username.
 await expect(page.getByText('not with Google or an email address',{exact:false})).toBeVisible();
 await expect(page.getByRole('button',{name:'Sign out and use my username'})).toBeVisible();
 await shot(page,'07-refused');
});

test('a passenger with no company still gets the company code screen',async({page})=>{
 await phone(page,{refuse:true});
 await page.goto('/staff');
 await expect(page).toHaveURL(/\/staff$/);
 await expect(page.getByText('Enter your company code')).toBeVisible();
});

test('while the bus moves the app shows only the Driving screen and sends no location',async({page})=>{
 await page.addInitScript(()=>{
  let speed=0;
  window.__setSpeed=v=>{speed=v;};
  navigator.geolocation.watchPosition=(ok)=>{ const id=setInterval(()=>ok({coords:{latitude:12.01,longitude:-61.76,speed,accuracy:5},timestamp:Date.now()}),200); return id; };
  navigator.geolocation.clearWatch=id=>clearInterval(id);
 });
 const calls=await phone(page,{today:{...TODAY,shift:{mine:true,started_at:new Date(Date.now()-3600e3).toISOString()}}});
 await page.goto('/driver-phone');
 await expect(page.getByText(/^On shift since/)).toBeVisible();
 await page.evaluate(()=>window.__setSpeed(12));
 await expect(page.getByRole('alertdialog')).toBeVisible();
 await expect(page.getByRole('heading',{name:'Driving'})).toBeVisible();
 await shot(page,'08-driving');
 await page.evaluate(()=>window.__setSpeed(0));
 await expect(page.getByRole('alertdialog')).toBeHidden({timeout:15000});
 expect(JSON.stringify(calls)).not.toMatch(/latitude|longitude|-61\.76|"lat"|"lng"/);
});

test('admin provisions phone login without toggling access through the Driver record',async({page})=>{
 const saves=[];
 const issued={ok:true,username:'dana.driver',temporary_password:'SomeTempPass12345!',must_change_password:true};
 await page.addInitScript(()=>{ localStorage.setItem('sb-localhost-auth-token',JSON.stringify({access_token:'mock-authenticated-session',refresh_token:'test-refresh-token',token_type:'bearer',expires_in:3600,expires_at:4102444800,user:{id:'test-user'}})); });
 await page.route('https://api.mapbox.com/**',r=>r.fulfill({status:404,body:''}));
 const driver={id:'drv',full_name:'Dana Driver',email:'dana.driver@gmail.com',phone:'+1 473 555 0123',company_id:'a',company_name:'Coyaba Transport',phone_app_access:false};
 await page.route('**/api/**',withAdminBatch(async route=>{
  const url=route.request().url();
  if(url.includes('/functions/v1/driverAccounts')){
   saves.push(route.request().postDataJSON());
   return route.fulfill({json:issued});
  }
  if(url.includes('/functions/v1/entityAccess')) {
   const body=route.request().postDataJSON();let result=[];
   if(body.entity==='User' && body.operation==='get') result={id:'admin',email:'admin@test.local',full_name:'Admin',role:'admin'};
   else if(body.entity==='Driver') result=[driver];
   else if(body.entity==='Company') result=[{id:'a',name:'Coyaba Transport'}];
   else if(body.entity==='Vehicle') result=[{id:'bus-a',name:'Bus 12',company_id:'a',driver_email:'dana.driver@gmail.com',driver_name:'Dana Driver',status:'idle'}];
   return route.fulfill({json:{result}});
  }
  if(url.includes('/functions/v1/entityAccess')&&route.request().postDataJSON()?.entity==='User'&&route.request().postDataJSON()?.id==='me') return route.fulfill({json:{result:{id:'admin',role:'admin',email:'admin@test.local'}}});
  return route.fulfill({json:{id:'test-app',public_settings:{authentication_required:false}}});
 }));
 await page.setViewportSize({width:1280,height:900});
 await page.goto('/admin/drivers');
 await page.getByRole('button',{name:'Manage phone account for Dana Driver'}).click();
 await expect(page.getByText('Drivers sign in to the phone app with a username and password. No email needed.')).toBeVisible();
 await page.getByLabel('Driver username').fill('Dana.Driver');
 await shot(page,'09-admin-phone-account');
 await page.getByRole('button',{name:'Create phone login'}).click();
 await expect(page.getByText('Account credentials issued.',{exact:false})).toBeVisible();
 await expect(page.getByText('dana.driver',{exact:true})).toBeVisible();
 await expect.poll(()=>saves.length).toBe(1);
 expect(saves[0]).toMatchObject({action:'provision',driver_id:'drv',username:'dana.driver'});
 // Radix Dialog intentionally hides background links from the accessibility tree.
 await page.getByRole('button',{name:"I've saved the details"}).click();
 await expect(page.getByRole('link',{name:'WhatsApp'})).toHaveAttribute('href','https://wa.me/14735550123');
});

test('phone loading follows real requests, displays bus artwork, and respects reduced motion',async({page})=>{
 await page.emulateMedia({reducedMotion:'reduce'});
 await phone(page,{today:{...TODAY,bus:{...TODAY.bus,image_url:'/images/transit-bus-3d.webp'}}});
 let release;const pending=new Promise(resolve=>{release=resolve});
 await page.route('**/functions/v1/driverPhone',async r=>{
  if(r.request().postDataJSON().action==='messages')await pending;
  return r.fallback();
 });
 await page.goto('/driver-phone');
 const loading=page.getByRole('region',{name:'McSween Transport loading screen'});
 await expect(loading).toBeVisible();
 await expect(loading.getByText('Coyaba Transport',{exact:true})).toBeVisible();
 await expect(loading.getByRole('status')).toHaveText('Loading your bus and pickups…');
 await expect(loading.locator('.tt-loading-bus')).toHaveAttribute('src','/images/transit-bus-3d.webp');
 expect(await loading.locator('.tt-loading-progress span').evaluate(el=>getComputedStyle(el).animationName)).toBe('none');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 const bus=await loading.locator('.tt-loading-bus').boundingBox();
 const title=await loading.getByRole('heading').boundingBox();
 expect(bus.y+bus.height).toBeLessThanOrEqual(title.y);
 await page.screenshot({path:'/tmp/tt-loading-phone.png'});
 release();
 await expect(loading).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Start shift',exact:true})).toBeVisible();
});

test('trip direction changes the phone stop order and survives a reload',async({page})=>{
 const calls=await phone(page);
 await page.goto('/driver-phone');
 await page.getByRole('button',{name:'To home',exact:true}).click();
 await expect(page.getByRole('button',{name:'To home',exact:true})).toHaveAttribute('aria-pressed','true');
 await expect(page.getByText('Coyaba Resort → home pickup spots',{exact:true})).toBeVisible();
 expect(calls.some(c=>c.action==='set_direction'&&c.vehicle_id==='bus-a'&&c.direction==='to_home')).toBe(true);
 await page.getByRole('button',{name:'Bus stops',exact:true}).click();
 const stops=page.getByRole('dialog').getByRole('listitem');
 await expect(stops).toHaveText([/Coyaba Resort/,/Grand Anse/,/True Blue/,/Town/]);
 await page.getByRole('button',{name:'Close',exact:true}).click();
 await page.reload();
 await expect(page.getByRole('button',{name:'To home',exact:true})).toHaveAttribute('aria-pressed','true');
 await page.getByRole('button',{name:'To work',exact:true}).click();
 await expect(page.getByRole('button',{name:'To work',exact:true})).toHaveAttribute('aria-pressed','true');
});

test('trip direction keeps the old selection after a failed save and allows retry',async({page})=>{
 await phone(page,{failDirection:true});
 await page.goto('/driver-phone');
 await page.getByRole('button',{name:'To home',exact:true}).click();
 await expect(page.getByRole('alert').filter({hasText:"Couldn't save direction"})).toBeVisible();
 await expect(page.getByRole('button',{name:'To work',exact:true})).toHaveAttribute('aria-pressed','true');
 await page.getByRole('button',{name:'To home',exact:true}).click();
 await expect(page.getByRole('button',{name:'To home',exact:true})).toHaveAttribute('aria-pressed','true');
 await expect(page.getByRole('alert').filter({hasText:"Couldn't save direction"})).toHaveCount(0);
});

test('the phone passenger list shows who is on board and marks a no-show',async({page})=>{
 const at=new Date(Date.now()-15*60e3).toISOString();
 const today={...TODAY,pickups:[
  {ref:'p1',name:'Jane R.',stop:'Town',skipping:false,late:false,ride:{state:'on_board',at}},
  {ref:'p2',name:'Marcus T.',stop:'Town',skipping:false,late:false,ride:{state:'not_yet'}},
  {ref:'p3',name:'Keisha B.',stop:'True Blue',skipping:false,late:false,ride:{state:'not_yet'}},
 ]};
 const calls=await phone(page,{today});
 await page.goto('/driver-phone');
 await expect(page.getByText('1 on board',{exact:false})).toBeVisible();
 await page.getByRole('button',{name:'Passenger list',exact:true}).click();
 const rows=page.getByRole('list',{name:'Passengers to pick up'}).getByRole('listitem');
 await expect(rows.nth(0)).toContainText('On board since');
 await expect(rows.nth(0).getByRole('button',{name:'Got off (no tap): Jane R.'})).toBeVisible();
 await rows.nth(1).getByRole('button',{name:"Didn't show: Marcus T."}).click();
 await expect(page.getByRole('alertdialog')).toContainText('Mark Marcus T. as not at the pickup?');
 await page.getByRole('alertdialog').getByRole('button',{name:"Didn't show"}).click();
 await expect(rows.nth(1)).toContainText("Didn't show at the pickup");
 await expect(rows.nth(1).getByRole('button',{name:'Undo no-show: Marcus T.'})).toBeVisible();
 expect(calls.find(c=>c.action==='ride_mark')).toMatchObject({ref:'p2',kind:'no_show',vehicle_id:'bus-a'});
 await shot(page,'driver-phone-marks');
});
