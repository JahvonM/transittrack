// Every file the installed app loads must be in the installer.
// electron-builder packs only the files listed in package.json build.files,
// while the other tests run from this folder where every file is present.
// 0.3.1 shipped without permission-memory.cjs and crashed on start; this
// test fails before a build when a packed file needs one that isn't listed.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const pkg=require('./package.json');
const files=pkg.build.files;
const packed=(name)=>files.includes(name)||files.some((f)=>f.endsWith('/**')&&name.startsWith(f.slice(0,-2)));

// Local files a script needs: require('./x') and path.join(__dirname,'x.ext').
function needs(source){
 const out=new Set();
 for(const m of source.matchAll(/require\(\s*'\.\/([^']+)'\s*\)/g))out.add(m[1]);
 for(const m of source.matchAll(/path\.join\(\s*__dirname\s*,\s*'([^'/.][^']*\.[a-z0-9]+)'/gi))out.add(m[1]);
 return out;
}

test('every file a packed script loads is packed too',()=>{
 const missing=[];
 for(const file of files.filter((f)=>f.endsWith('.cjs')||f.endsWith('.js'))){
  const source=fs.readFileSync(path.join(__dirname,file),'utf8');
  for(const need of needs(source)){
   if(!packed(need))missing.push(`${file} needs ${need}`);
  }
 }
 assert.deepEqual(missing,[],'Add these to build.files in desktop/package.json');
});

test('the files the installer lists all exist',()=>{
 const absent=files.filter((f)=>!f.includes('*')&&!fs.existsSync(path.join(__dirname,f)));
 assert.deepEqual(absent,[]);
});

test('the check notices a script that is not packed',()=>{
 assert.ok(needs("const m=require('./permission-memory.cjs');").has('permission-memory.cjs'));
 assert.ok(needs("win.loadFile(path.join(__dirname,'offline.html'))").has('offline.html'));
});
