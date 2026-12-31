import React from "react";

// An e-mail address that, if it has to wrap on a narrow phone or at a large text size, wraps before the "@"
// instead of in the middle of a word.
export default function BreakableEmail({ email }) {
  const text = String(email || "");
  const at = text.indexOf("@");
  if (at < 1) return <>{text}</>;
  return <span style={{ overflowWrap: "normal", wordBreak: "normal" }}>{text.slice(0, at)}<wbr />{text.slice(at)}</span>;
}
