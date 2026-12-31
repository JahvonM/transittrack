import React from "react";
import { Mail, MessageCircle, Phone } from "lucide-react";
import { useBusinessContact } from "@/components/legal/LegalContact";
import { phoneText } from "@/lib/appSupport";

import BreakableEmail from "@/components/BreakableEmail";
// "Need help?" with a big button for each way to reach the office: call,
// WhatsApp, email. The details come from Admin -> Settings (business details
// and the support WhatsApp number); anything not set is left out, and nothing
// shows when none are set.
export default function HelpContact({ className = "" }) {
  const { details, whatsapp } = useBusinessContact();
  const tel = (details.contact_phone || "").replace(/[^\d+]/g, "");
  const ways = [];
  if (tel) ways.push({ key: "call", href: `tel:${tel}`, icon: Phone, label: "Call us", detail: details.contact_phone, external: false });
  if (whatsapp) ways.push({ key: "whatsapp", href: `https://wa.me/${whatsapp}`, icon: MessageCircle, label: "WhatsApp", detail: phoneText(whatsapp), external: true });
  if (details.contact_email) ways.push({ key: "email", href: `mailto:${details.contact_email}`, icon: Mail, label: "Email us", detail: <BreakableEmail email={details.contact_email} />, external: false });
  if (!ways.length) return null;
  return (
    <section className={`tt-help-contact ${className}`} aria-labelledby="tt-help-contact-title">
      <h2 id="tt-help-contact-title">Need help?</h2>
      <p>Call or message the McSween Transport office.</p>
      <div className="tt-help-contact-ways">
        {ways.map(({ key, href, icon: Icon, label, detail, external }) => (
          <a key={key} href={href} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
            <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span><strong>{label}</strong><small>{detail}</small></span>
          </a>
        ))}
      </div>
    </section>
  );
}
