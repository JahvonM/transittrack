import React from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Bus, MapPin, MessageCircle } from "lucide-react";
import Logo from "@/components/Logo";
import useFutureAppearance from "@/hooks/useFutureAppearance";

const POINTS = [[Bus,"Live bus updates"],[MapPin,"Easy pickup planning"],[MessageCircle,"Messages on the go"]];
export default function AuthLayout({ title, subtitle, footer, children }) {
 // "tt-passenger-app": follow the phone's Light/Dark setting and the chosen
 // colour theme, like the passenger screens (testers found a dark sign-in
 // jarring after a light welcome page).
 useFutureAppearance(true, "tt-passenger-app");
 const navigate = useNavigate();
 // Back to where the person came from, or the welcome screen when this page was opened directly.
 const back = () => (window.history.length > 1 ? navigate(-1) : navigate("/"));
 return <div className="tt-auth-layout min-h-[100dvh]">
  <aside className="tt-auth-brand-panel">
   <Link to="/" className="tt-auth-logo"><Logo className="w-10 h-10" /><span>McSween <span className="text-primary">Transport</span></span></Link>
   <img src="/images/mcsween-van.webp" alt="" className="tt-auth-art" />
   <div className="tt-auth-brand-copy"><h2>Your bus, live<br /><span className="text-primary">from pickup to <span className="whitespace-nowrap">drop-off</span></span></h2><p>Track your bus, choose your pickup and stay connected along the way.</p>
    <ul>{POINTS.map(([Icon,text])=><li key={text}><Icon className="w-5 h-5 text-primary" aria-hidden="true" />{text}</li>)}</ul>
   </div>
  </aside>
  <main className="tt-auth-form-area safe-area-top safe-area-bottom">
   <div className="w-full max-w-md">
    <div className="tt-auth-mobile-hero">
     <button type="button" onClick={back} className="tt-auth-back"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Back</button>
     <Link to="/" className="tt-auth-logo"><Logo className="w-9 h-9" /><span>McSween <span className="text-primary">Transport</span></span></Link>
     <img src="/images/mcsween-van.webp" alt="" />
    </div>
    <div className="mb-6"><h1 className="text-headline font-bold tracking-tight">{title}</h1>{subtitle && <p className="tt-auth-subtitle mt-2 text-body text-muted-foreground">{subtitle}</p>}</div>
    <div className="tt-auth-form-card rounded-2xl border border-border bg-card p-5 sm:p-7">{children}</div>
    {footer && <div className="mt-6 text-center text-body-sm text-muted-foreground">{footer}</div>}
   </div>
  </main>
 </div>;
}