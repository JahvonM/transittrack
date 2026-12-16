import React from "react";
import MessagingPage from "@/components/admin/messaging/MessagingPage";

// Admin → Messaging: every chat in one place, like a phone's chat app (see
// messaging/MessagingPage.jsx). Messages to a driver and announcements to
// everyone are sent from New chat; drivers' replies are in their chat.
export default function MessagingTab({ vehicles }) {
  return <MessagingPage vehicles={vehicles || []} />;
}
