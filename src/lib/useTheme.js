import { useEffect, useState } from "react";
import { APP_THEME_EVENT, appThemeMode } from "@/lib/appThemes";
const STORAGE_KEY="tt-theme-v2", EVENT="tt-theme-change";
const query=()=>window.matchMedia("(prefers-color-scheme: dark)");
const preference=()=>{try{const t=localStorage.getItem(STORAGE_KEY);if(["dark","light","system"].includes(t))return t;}catch{/* unavailable */}return "system";};
const resolved=t=>t==="system"?(query().matches?"dark":"light"):t;
// "tt-theme-chosen": a mode was picked in Account -> Appearance (the admin
// console stays dark until one is). While the person's transport operator has
// a whole-app theme (lib/appThemes.js), its mode wins and their own is kept
// for when it is taken off.
function apply(t){const root=document.documentElement;const locked=appThemeMode();const mode=locked||resolved(t);root.classList.remove("dark","light");root.classList.add(mode);root.style.colorScheme=mode;let chosen=!!locked;if(!chosen)try{chosen=!!localStorage.getItem(STORAGE_KEY);}catch{/* unavailable */}root.classList.toggle("tt-theme-chosen",chosen);}
export function useIsDark(){
 // The kiosk and sign-in screens are always dark; the passenger app follows
 // Light/Dark like the rest of the app.
 // The admin console follows them once a mode has been picked.
 const read=()=>{const c=document.documentElement.classList;const follows=c.contains("tt-passenger-app") || (c.contains("tt-admin-app") && c.contains("tt-theme-chosen"));return (c.contains("tt-future") && !follows) || !c.contains("light");};
 const [dark,setDark]=useState(read);
 useEffect(()=>{const o=new MutationObserver(()=>setDark(read()));o.observe(document.documentElement,{attributes:true,attributeFilter:["class","data-accent"]});return()=>o.disconnect();},[]);
 return dark;
}
export function useTheme(){
 const [theme,update]=useState(preference);
 // The operator's theme, when it sets the mode for everyone ('' when not).
 const [locked,setLocked]=useState(appThemeMode);
 useEffect(()=>{
  const media=query();
  const sync=()=>{const t=preference();update(t);setLocked(appThemeMode());apply(t);};
  sync();media.addEventListener("change",sync);window.addEventListener(EVENT,sync);window.addEventListener("storage",sync);window.addEventListener(APP_THEME_EVENT,sync);
  return()=>{media.removeEventListener("change",sync);window.removeEventListener(EVENT,sync);window.removeEventListener("storage",sync);window.removeEventListener(APP_THEME_EVENT,sync);};
 },[]);
 const setTheme=t=>{if(!["system","dark","light"].includes(t))return;try{localStorage.setItem(STORAGE_KEY,t);}catch{/* unavailable */}update(t);apply(t);window.dispatchEvent(new Event(EVENT));};
 const toggle=()=>setTheme(resolved(theme)==="dark"?"light":"dark");
 return {theme,setTheme,toggle,locked};
}
