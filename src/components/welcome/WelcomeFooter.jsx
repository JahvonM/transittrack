import React from "react";
import { Link } from "react-router-dom";
import { Car, ChevronDown, ChevronRight, FlaskConical, Hotel, LayoutDashboard, Navigation, ShieldCheck, Usb, Wrench } from "lucide-react";
import HelpContact from "@/components/HelpContact";

const ROLES = {
  driver: { to: "/driver-phone", title: "Driver", icon: Car, blurb: "Your shift, your trips and sharing where the bus is." },
  company: { to: "/company", title: "Company", icon: LayoutDashboard, blurb: "Manage vehicles, routes and trips." },
  staff: { to: "/staff", title: "Hotel staff", icon: Hotel, blurb: "Pickup alerts and buses approaching your stop." },
  admin: { to: "/admin", title: "Admin", icon: ShieldCheck, blurb: "The office: buses, people and schedules." },
  mechanic: { to: "/mechanic", title: "Mechanic", icon: Wrench, blurb: "Vehicle issues and maintenance chat with drivers." },
  kiosk_bus: { direct: true, to: "/kiosk", title: "Boarding screen", icon: Usb, blurb: "The tablet at the bus door where riders tap their card." },
  kiosk_driver: { direct: true, to: "/driver", title: "Driver tablet", icon: Navigation, blurb: "The tablet on the dashboard: location sharing and directions." },
  // Public demo with made-up buses and people (no sign-in), for app store reviewers.
  reviewer_sandbox: { direct: true, to: "/reviewer-sandbox", title: "Demo (app reviewers)", icon: FlaskConical, blurb: "Try the app with made-up buses. No real passengers." },
};

// Footer: how to reach the office, the legal pages the app stores require,
// then a single quiet entry to the work screens (drivers, office, tablets).
export default function WelcomeFooter() {
  return (
    <footer className="tt-welcome-footer">
      <HelpContact className="tt-welcome-help" />
      <div className="tt-welcome-footer-bar">
        <span>McSween Transport · Grenada</span>
        <nav aria-label="About this service">
          <Link to="/privacy">Privacy Policy</Link>
          <Link to="/terms">Terms of Service</Link>
        </nav>
      </div>
      <details className="tt-welcome-access">
        <summary>For drivers, office staff and bus tablets <ChevronDown className="tt-summary-chevron ml-2 h-4 w-4" aria-hidden="true" /></summary>
        <p>Riders don't need anything here. Drivers sign in with the username or PIN the office gives them, and the office sets up the bus tablets.</p>
        <div className="tt-welcome-workspaces">
          {Object.entries(ROLES).map(([key, r]) => {
            const Icon = r.icon;
            return (
              <Link key={key} to={r.direct ? r.to : `/login?returnTo=${encodeURIComponent(r.to)}`}>
                <Icon className="w-5 h-5 text-primary shrink-0" />
                <span><strong>{r.title}</strong><small>{r.blurb}</small></span>
                <ChevronRight className="w-4 h-4 shrink-0" />
              </Link>
            );
          })}
        </div>
      </details>
    </footer>
  );
}