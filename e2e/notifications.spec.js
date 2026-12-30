import {withAdminBatch} from "./helpers/adminBatchMock.js";
import {test,expect} from '@playwright/test';

// Admin → Notifications: switch a kind off, untick people, save, and test.
const SHOTS=process.env.TT_SHOT_DIR||'';
const shot=async(page,name)=>{ if(SHOTS) await page.screenshot({path:`${SHOTS}/${name}.png`}); };
const ago=(min)=>new Date(Date.now()-min*60000).toISOString();

const TYPES=[
 {key:'sos',channel:'push',label:'SOS alert',when:'A driver holds the SOS button on the bus tablet.',audiences:['admin'],locked:true},
 {key:'chat_message',channel:'push',label:'Chat messages',when:'Someone posts in a bus chat.',audiences:['admin','company','passenger'],perCompany:true,selfService:true},
 {key:'crash_alert',channel:'email',label:'Crash alert',when:'A screen in the app crashes. At most five emails an hour.',audiences:['admin']},
 {key:'weekly_report',channel:'email',label:'Weekly report',when:'Once a week: trips, incidents, faults and maintenance.',audiences:['admin']},
 {key:'maintenance_due',channel:'email',label:'Maintenance due',when:'Servicing is due soon or overdue.',audiences:['admin','company','mechanic']},
];
const PEOPLE={
 admin:[{email:'admin@test.local',name:'Ada Admin',company:''},{email:'boss@test.local',name:'Ben Boss',company:''}],
 company:[{email:'manager@test.local',name:'Mia Manager',company:'Coyaba Transport',company_id:'a',opted_out:[]}],
 mechanic:[{email:'mech@test.local',name:'Mo Mechanic',company:''}],
 passenger:[{email:'pat@test.local',name:'Pat Passenger',company:'Coyaba Transport',company_id:'a',opted_out:['chat_message']},{email:'sam@test.local',name:'Sam Rider',company:'Spice Isle Buses',company_id:'b',opted_out:[]}],
 driver:[],
};
const RECENT=[
 {id:'l1',key:'chat_message',channel:'push',title:'Bus 12 · Dana Driver',status:'sent',recipients:['admin@test.local','pat@test.local'],recipient_count:2,sent:2,failed:0,skipped:0,error:'',sent_at:ago(4)},
 {id:'l2',key:'weekly_report',channel:'email',title:'TransitTrack weekly report',status:'partial',recipients:['admin@test.local','boss@test.local'],recipient_count:2,sent:1,failed:1,skipped:0,error:'Mailbox unavailable',sent_at:ago(90)},
 {id:'l3',key:'crash_alert',channel:'email',title:'TransitTrack crash alert: Cannot read properties of null',status:'held',recipients:[],recipient_count:0,sent:0,failed:0,skipped:2,error:'',sent_at:ago(300)},
];

async function admin(page,{allowance}={}){
 const calls=[];const state={settings:{crash_alert:{enabled:true,blocked_emails:['boss@test.local'],updated_by:'Ada Admin'}},recent:[...RECENT],allowance};
 await page.addInitScript(()=>{ localStorage.setItem('sb-localhost-auth-token',JSON.stringify({access_token:'mock-authenticated-session',refresh_token:'test-refresh-token',token_type:'bearer',expires_in:3600,expires_at:4102444800,user:{id:'test-user'}})); localStorage.setItem('tt-map-engine','basic'); });
 await page.route('https://api.mapbox.com/**',r=>r.fulfill({status:404,body:''}));
 await page.route('**/api/**',withAdminBatch(async route=>{
  const url=route.request().url();
  if(url.includes('/functions/v1/notificationSettings')) {
   const body=route.request().postDataJSON();calls.push(body);
   if(body.action==='overview') return route.fulfill({json:{types:TYPES,settings:state.settings,people:PEOPLE,companies:[{id:'a',name:'Coyaba Transport'},{id:'b',name:'Spice Isle Buses'}],recent:state.recent,allowance:state.allowance,me:'admin@test.local'}});
   if(body.action==='allowance'){ state.allowance={...state.allowance,limited:body.limited,holding:body.limited&&state.allowance.sent_today>=60}; return route.fulfill({json:{ok:true,allowance:state.allowance}}); }
   if(body.action==='save'){ state.settings[body.key]={enabled:body.enabled,blocked_emails:body.blocked_emails,blocked_company_ids:body.blocked_company_ids,updated_by:'Ada Admin'}; return route.fulfill({json:{ok:true,setting:state.settings[body.key]}}); }
   if(body.action==='test'){ state.recent.unshift({id:'t',key:'test',channel:'email',title:'TransitTrack test notification',status:'sent',recipients:['admin@test.local'],recipient_count:1,sent:1,failed:0,skipped:0,error:'',sent_at:new Date().toISOString()}); return route.fulfill({json:{ok:true,to:'admin@test.local'}}); }
   if(body.action==='recent') return route.fulfill({json:{recent:state.recent}});
  }
  if(url.includes('/functions/v1/entityAccess')) {
   const body=route.request().postDataJSON();
   const result=body.entity==='User'&&body.operation==='get'?{id:'admin',email:'admin@test.local',full_name:'Ada Admin',role:'admin',platform_owner:true}:[];
   return route.fulfill({json:{result}});
  }
  if(url.includes('/functions/v1/entityAccess')&&route.request().postDataJSON()?.entity==='User'&&route.request().postDataJSON()?.id==='me') return route.fulfill({json:{result:{id:'admin',role:'admin',platform_owner:true,email:'admin@test.local',full_name:'Ada Admin'}}});
  return route.fulfill({json:{id:'test-app',public_settings:{authentication_required:false}}});
 }));
 return {calls,state};
}

test.describe('admin notifications',()=>{
 test.use({viewport:{width:1280,height:900}});

 test('shows every kind, unticks a person and switches a kind off',async({page})=>{
  const {calls}=await admin(page);
  await page.goto('/admin/notifications');
  const kinds=page.getByRole('list',{name:'Notifications'});
  await expect(kinds.getByRole('button',{name:/SOS alert/})).toContainText('Always on');
  await expect(kinds.getByRole('button',{name:/Crash alert/})).toContainText('1 of 2 people');
  await expect(page.getByText('Mailbox unavailable').first()).toBeVisible();
  await shot(page,'n-01-overview');

  // SOS can't be switched off.
  await expect(page.getByRole('switch')).toHaveCount(0);
  await kinds.getByRole('button',{name:/Weekly report/}).click();
  await page.getByRole('checkbox',{name:/Ben Boss/}).click();
  await expect(page.getByText('Unsaved changes')).toBeVisible();
  await page.getByRole('button',{name:'Save',exact:true}).click();
  await expect.poll(()=>calls.find(c=>c.action==='save')).toMatchObject({key:'weekly_report',enabled:true,blocked_emails:['boss@test.local']});
  await expect(kinds.getByRole('button',{name:/Weekly report/})).toContainText('1 of 2 people');

  await kinds.getByRole('button',{name:/Maintenance due/}).click();
  await page.getByRole('textbox',{name:'Search people'}).fill('mia');
  await expect(page.getByRole('checkbox')).toHaveCount(1);
  await page.getByRole('textbox',{name:'Search people'}).fill('');
  await page.getByRole('switch',{name:'Send Maintenance due'}).click();
  await expect(page.getByText(/Switched off: nobody gets this email/)).toBeVisible();
  await shot(page,'n-02-switched-off');
  await page.getByRole('button',{name:'Save',exact:true}).click();
  await expect.poll(()=>calls.filter(c=>c.action==='save').at(-1)).toMatchObject({key:'maintenance_due',enabled:false});
  await expect(kinds.getByRole('button',{name:/Maintenance due/})).toContainText('Off');
 });

 test('shows Resend-managed usage without an app-level daily cap',async({page})=>{
  await admin(page,{allowance:{limited:false,quota_managed:true,per_day:null,spare_from:null,sent_today:64,holding:false,services:[
   {id:'resend',label:'Resend',per_day:null,sent:64,configured:true,full:false},
  ]}});
  await page.goto('/admin/notifications');
  const panel=page.getByRole('region',{name:'Daily email allowance'});
  await expect(panel).toContainText('The app does not set a daily cap');
  await expect(panel).toContainText('64 sent today');
  await expect(panel.getByRole('switch')).toHaveCount(0);
  await shot(page,'n-06-allowance');
  await page.setViewportSize({width:390,height:844});
  await expect(panel).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
 });

 test('sends a test email to the admin',async({page})=>{
  await admin(page);
  await page.goto('/admin/notifications');
  await page.getByRole('button',{name:'Test email to me'}).click();
  await expect(page.getByText('Test email sent',{exact:true})).toBeVisible();
  await expect(page.getByText('Test · TransitTrack test notification').first()).toBeVisible();
 });

 test('fits a phone screen',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await admin(page);
  await page.goto('/admin/notifications');
  await page.getByRole('list',{name:'Notifications'}).getByRole('button',{name:/Chat messages/}).click();
  await expect(page.getByRole('checkbox',{name:/Pat Passenger/})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
  await shot(page,'n-03-phone-list');
  await page.getByRole('heading',{name:/Who gets it/}).evaluate(el=>el.scrollIntoView({block:'start'}));
  await shot(page,'n-04-phone-people');
 });

 test('switches chat messages off for one company and shows passengers who turned it off',async({page})=>{
  const {calls}=await admin(page);
  await page.goto('/admin/notifications');
  await page.getByRole('list',{name:'Notifications'}).getByRole('button',{name:/Chat messages/}).click();
  await expect(page.getByRole('checkbox',{name:/Pat Passenger/})).toBeDisabled();
  await expect(page.getByText('Turned off in their app')).toBeVisible();
  await page.getByRole('switch',{name:'Chat messages for Spice Isle Buses'}).click();
  await expect(page.getByText('Off for their company')).toBeVisible();
  await page.getByRole('combobox',{name:'Company'}).selectOption({label:'Spice Isle Buses'});
  await expect(page.getByRole('checkbox')).toHaveCount(1);
  await page.getByRole('combobox',{name:'Company'}).selectOption({label:'All companies'});
  await page.getByRole('heading',{name:/Companies/}).evaluate(el=>el.scrollIntoView({block:'start'}));
  await page.mouse.wheel(0,-120);
  await shot(page,'n-05-companies');
  await page.getByRole('button',{name:'Save',exact:true}).click();
  await expect.poll(()=>calls.filter(c=>c.action==='save').at(-1)).toMatchObject({key:'chat_message',blocked_company_ids:['b']});
 });
});

test.describe('passenger account',()=>{
 test.use({viewport:{width:390,height:844}});
 test('a passenger turns off chat alerts for themselves',async({page})=>{
  const saved=[];
  let quiet={on:false,from:'22:00',to:'06:00',days:[0,1,2,3,4,5,6]};
  let choices=[
   {key:'chat_message',channel:'push',label:'Messages in my bus chat',when:"A phone alert when someone posts in your bus's chat.",on:true,available:true},
   {key:'bus_approaching_push',channel:'push',label:'My bus is approaching',when:'A phone alert when the office or driver says your bus is near.',on:true,available:true},
   {key:'bus_approaching_email',channel:'email',label:'My bus is approaching (email)',when:'An email when the office or driver says your bus is near.',on:true,available:false},
  ];
  await page.addInitScript(()=>{ localStorage.setItem('sb-localhost-auth-token',JSON.stringify({access_token:'mock-authenticated-session',refresh_token:'test-refresh-token',token_type:'bearer',expires_in:3600,expires_at:4102444800,user:{id:'test-user'}})); localStorage.setItem('tt-map-engine','basic'); localStorage.setItem('tt_company_access_grant','a'.repeat(64)); });
  await page.route('https://api.mapbox.com/**',r=>r.fulfill({status:404,body:''}));
  await page.route('**/api/**',withAdminBatch(async route=>{
   const url=route.request().url();
   if(url.includes('/functions/v1/myNotifications')){
    const body=route.request().postDataJSON();
    if(body.action==='set'){ saved.push(body); choices=choices.map(c=>c.key===body.key?{...c,on:body.on}:c); }
    if(body.action==='set_quiet'){ saved.push(body); quiet=body.quiet_hours; return route.fulfill({json:{quiet_hours:quiet}}); }
    return route.fulfill({json:{choices,quiet_hours:quiet}});
   }
   if(url.includes('/functions/v1/companyAccess')) return route.fulfill({json:{company:{id:'a',name:'Coyaba Transport'}}});
   if(url.includes('/functions/v1/entityAccess')){
    const body=route.request().postDataJSON();
    const result=body.entity==='User'?{id:'p',email:'pat@test.local',full_name:'Pat Passenger',role:'passenger',company_id:'a'}:[];
    return route.fulfill({json:{result}});
   }
   if(url.includes('/functions/v1/entityAccess')&&route.request().postDataJSON()?.entity==='User'&&route.request().postDataJSON()?.id==='me') return route.fulfill({json:{result:{id:'p',role:'passenger',email:'pat@test.local',full_name:'Pat Passenger'}}});
   return route.fulfill({json:{id:'test-app',public_settings:{authentication_required:false}}});
  }));
  await page.goto('/account');
  const card=page.getByRole('list',{name:'Notifications'});
  await expect(card.getByText('Messages in my bus chat')).toBeVisible();
  await expect(card.getByText('Switched off by your transport company')).toBeVisible();
  await expect(card.getByRole('switch').nth(2)).toBeDisabled();
  await card.getByRole('switch').first().click();
  await expect.poll(()=>saved).toEqual([{action:'set',key:'chat_message',on:false}]);
  await expect(card.getByRole('switch').first()).not.toBeChecked();
  await card.evaluate(el=>el.scrollIntoView({block:'center'}));
  await shot(page,'n-06-passenger');
  // Quiet hours: switch on, drop Sunday, save.
  await page.getByRole('switch',{name:/Quiet hours/}).click();
  await expect.poll(()=>saved.at(-1)).toEqual({action:'set_quiet',quiet_hours:{on:true,from:'22:00',to:'06:00',days:[0,1,2,3,4,5,6]}});
  await page.getByRole('group',{name:'Quiet days'}).getByRole('button',{name:'Sun'}).click();
  await page.getByLabel('From').fill('21:30');
  await page.getByRole('button',{name:'Save quiet hours'}).click();
  await expect.poll(()=>saved.at(-1)).toEqual({action:'set_quiet',quiet_hours:{on:true,from:'21:30',to:'06:00',days:[1,2,3,4,5,6]}});
  await expect(page.getByRole('button',{name:'Save quiet hours'})).toHaveCount(0);
  await page.getByRole('switch',{name:/Quiet hours/}).evaluate(el=>el.scrollIntoView({block:'center'}));
  await shot(page,'n-07-quiet-hours');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
 });
});
