import React, { useState } from "react";
import Logo from "@/components/Logo";
import { useOperator } from "@/hooks/useOperator";

// The app's logo spots once someone is signed in (docs/operators.md): their
// transport operator's name, and its logo beside McSween Transport's (both,
// the operator's first). McSween Transport's alone when they belong to
// McSween Transport, their operator has no logo, or the logo doesn't load.
// Sign-in, the website, the app stores and public pages stay McSween's: they
// use <Logo /> directly.

export function useBrand(enabled = true) {
  const { operator } = useOperator({ enabled });
  const own = operator && operator.is_default !== true ? operator : null;
  return { name: own?.name || "", logo: own?.logo_url || "" };
}

export function OperatorLogo({ className = "h-8 w-8", enabled = true }) {
  const { name, logo } = useBrand(enabled);
  const [failed, setFailed] = useState("");
  if (!logo || failed === logo) return <Logo className={className} />;
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5" data-operator-logos="">
      <img
        src={logo}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setFailed(logo)}
        className={`${className} rounded-[28%] shrink-0 object-contain`}
      />
      <Logo className={className} />
    </span>
  );
}

// "McSween Transport" with its accent, or the operator's own name.
export function OperatorName({ accentClassName = "text-primary", className = "", enabled = true }) {
  const { name } = useBrand(enabled);
  if (name) return <span className={`truncate ${className}`}>{name}</span>;
  return <span className={className}>McSween <span className={accentClassName}>Transport</span></span>;
}
