const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createPermissionMemory}=require('./permission-memory.cjs');

function memFs(start={}){
 const files={...start};
 return {files,readFileSync(f){if(!(f in files))throw new Error('ENOENT');return files[f];},writeFileSync(f,d){files[f]=d;},rmSync(f){delete files[f];}};
}

test('answers are remembered across restarts, and can be forgotten',()=>{
 const fs=memFs();
 const a=createPermissionMemory({fs,file:'/data/permissions.json'});
 assert.equal(a.get('geolocation'),undefined);
 a.set('geolocation',true);a.set('notifications',false);a.set('camera',true);
 const b=createPermissionMemory({fs,file:'/data/permissions.json'});
 assert.equal(b.get('geolocation'),true);
 assert.equal(b.get('notifications'),false);
 assert.equal(b.get('camera'),undefined);
 b.reset();
 assert.equal(createPermissionMemory({fs,file:'/data/permissions.json'}).get('geolocation'),undefined);
});

test('a damaged file asks again instead of failing',()=>{
 const fs=memFs({'/data/permissions.json':'{not json'});
 assert.equal(createPermissionMemory({fs,file:'/data/permissions.json'}).get('geolocation'),undefined);
});

test('company mail opens without asking; other sites once the person says so',()=>{
 const fs=memFs();
 const a=createPermissionMemory({fs,file:'/data/permissions.json'});
 assert.equal(a.trustsSite('https://openinbox.modestejahvon.workers.dev'),true);
 assert.equal(a.trustsSite('https://example.com'),false);
 a.trustSite('https://example.com');a.trustSite('javascript:alert(1)');a.trustSite('http://plain.example');
 const b=createPermissionMemory({fs,file:'/data/permissions.json'});
 assert.equal(b.trustsSite('https://example.com'),true);
 assert.equal(b.trustsSite('http://plain.example'),false);
 b.reset();
 assert.equal(createPermissionMemory({fs,file:'/data/permissions.json'}).trustsSite('https://example.com'),false);
});
