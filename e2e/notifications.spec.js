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
   const result=body.entity==='User'&&body.operation==='get'?{id:'admin',email:'admin@test.local',full_name:'Ada Admin',role:'admin'}:[];
   return route.fulfill({json:{result}});
  }
  if(url.includes('/functions/v1/entityAccess')&&route.request().postDataJSON()?.entity==='User'&&route.request().postDataJSON()?.id==='me') return route.fulfill({json:{result:{id:'admin',role:'admin',email:'admin@test.local',full_name:'Ada Admin'}}});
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

 test('shows the day\'s email allowance, and says when emails that can wait are held back',async({page})=>{
  const {calls}=await admin(page,{allowance:{limited:true,per_day:100,spare_from:60,sent_today:64,holding:true}});
  await page.goto('/admin/notifications');
  const panel=page.getByRole('region',{name:'Daily email allowance'});
  await expect(panel).toContainText('sign-up codes come out of the same 100');
  await expect(panel).toContainText('64 of 100 sent by the app today');
  await expect(panel.getByText('Holding back new-account alerts and welcome emails')).toBeVisible();
  await shot(page,'n-06-allowance');
  // After moving to a paid plan with no daily limit.
  await panel.getByRole('switch',{name:'My email account has a daily limit'}).click();
  await expect.poll(()=>calls.find(c=>c.action==='allowance')).toEqual({action:'allowance',limited:false});
  await expect(panel).toContainText('No daily limit: every email goes out.');
  await expect(panel.getByText(/Holding back/)).toHaveCount(0);
  await page.setViewportSize({width:390,height:844});
  await expect(panel).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
 });

 test('shows each email service\'s count when there are several',async({page})=>{
  await admin(page,{allowance:{limited:true,per_day:600,spare_from:535,sent_today:131,left:444,holding:false,services:[
   {id:'resend',label:'Resend',per_day:100,sent:95,configured:true,full:true},
   {id:'brevo',label:'Brevo',per_day:300,sent:36,configured:true,full:false},
   {id:'mailjet',label:'Mailjet',per_day:200,sent:0,configured:false,full:false},
  ]}});
  await page.goto('/admin/notifications');
  const panel=page.getByRole('region',{name:'Daily email allowance'});
  await expect(panel).toContainText('Emails go out through Resend, then Brevo, then Mailjet');
  const list=panel.getByRole('list',{name:'Email services'});
  await expect(list.getByRole('listitem').nth(0)).toContainText('Full for today');
  await expect(list.getByRole('listitem').nth(1)).toContainText('36 of 300 today');
  await expect(list.getByRole('listitem').nth(2)).toContainText('Not set up');
  await expect(panel).toContainText('131 of 600 used today');
  await expect(panel.getByText(/Holding back/)).toHaveCount(0);
  await shot(page,'n-07-services');
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
  await shot(page,'n-08-services-phone');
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
    return route.fulfill({json:{choices}});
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
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
 });
});
