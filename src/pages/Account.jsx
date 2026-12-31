import React from "react";
import { Link } from "react-router-dom";
import { CalendarClock, ChevronRight, IdCard, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import AppLayout from "@/components/AppLayout";
import ProfileInfo from "@/components/ProfileInfo";
import BoardingPass from "@/components/staff/BoardingPass";
import MyNotifications from "@/components/staff/MyNotifications";
import ChangePassword from "@/components/ChangePassword";
import ThemeToggle from "@/components/ThemeToggle";
import TextSizePicker from "@/components/TextSizePicker";
import AccentPicker from "@/components/AccentPicker";
import { useAuth } from "@/lib/AuthContext";
import { useOperator } from "@/hooks/useOperator";
import useAppTheme from "@/hooks/useAppTheme";
import { themeById } from "@/lib/appThemes";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import TwoStepSetting from "@/components/TwoStepSetting";

const DRIVER_LINKS = [
  { to: "/driver-schedule", label: "My shifts", hint: "Today's and upcoming trips", icon: CalendarClock },
  { to: "/driver-profile", label: "My driver profile", hint: "Assigned buses and inspection history", icon: IdCard },
];

export default function Account() {
  const { user, logout } = useAuth();
  // The transport operator's whole-app theme, when it has one, is everyone's:
  // nothing to pick here then.
  const appTheme = themeById(useAppTheme());
  const { operator } = useOperator({ enabled: !!user });
  return (
    <AppLayout variant="passenger" back={{ to: "/more", label: "More" }} title="Account">
      <div className="grid grid-cols-1 items-start gap-4 px-4 pb-6 md:px-0 lg:grid-cols-2">
        <div className="space-y-4">
        <ProfileInfo />
        {['staff', 'passenger'].includes(user?.role) && <BoardingPass />}
        {user?.role === "driver" && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Driver</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1">
              {DRIVER_LINKS.map(({ to, label, hint, icon: Icon }) => (
                <Link key={to} to={to} className="flex items-center gap-3 p-2.5 -mx-2 rounded-xl hover:bg-accent transition-colors">
                  <span className="w-9 h-9 rounded-xl bg-primary/10 text-primary grid place-items-center shrink-0">
                    <Icon className="w-4 h-4" />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-medium">{label}</span>
                    <span className="block text-xs text-muted-foreground">{hint}</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-muted-foreground" />
                </Link>
              ))}
            </CardContent>
          </Card>
        )}
        <ChangePassword />
        {['admin', 'company', 'mechanic'].includes(user?.role) && <TwoStepSetting />}
        </div>
        <div className="space-y-4">
        {['staff', 'passenger'].includes(user?.role) && <MyNotifications />}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Appearance</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            {appTheme ? (
              <p className="text-sm" data-testid="operator-theme-note">
                {operator?.name || "Your transport operator"} uses the <strong>{appTheme.label}</strong> theme{operator?.accent_color ? " in its own colour" : ""} for everyone, so the mode and colour are set for you.
              </p>
            ) : <>
            <div>
              <p className="text-sm font-medium mb-1">Mode</p>
              <p className="text-sm text-muted-foreground mb-3">Light or dark. Remembered on this device.</p>
              <ThemeToggle />
            </div>
            <div>
              <p className="text-sm font-medium mb-1">Colour theme</p>
              <p className="text-sm text-muted-foreground mb-3">Changes buttons, highlights and map routes. Saved to your account.</p>
              {/* The passenger app is cyan until a colour is picked; office screens are lime. */}
              <AccentPicker fallback={["admin", "driver", "company", "mechanic"].includes(user?.role) ? "lime" : "cyan"} />
            </div>
            </>}
            <div>
              <p className="text-sm font-medium mb-1">Text size</p>
              <p className="text-sm text-muted-foreground mb-3">Bigger words and buttons. Remembered on this device.</p>
              <TextSizePicker />
            </div>
          </CardContent>
        </Card>
        </div>
        {/* Phones have no header on passenger screens, so sign-out lives here too. */}
        <Button variant="outline" size="lg" className="w-full justify-center md:hidden" onClick={() => logout()}>
          <LogOut className="h-5 w-5" aria-hidden="true" /> Sign out
        </Button>
      </div>
    </AppLayout>
  );
}