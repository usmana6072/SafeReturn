import type { ReactNode } from "react";

/** Status/notice block for auth screens. `tone` only changes presentation; the role stays `status`. */
export function AuthNotice({ tone = "info", children }: { tone?: "info" | "error" | "success"; children: ReactNode }) {
  return <p role="status" className={`form-notice auth-notice auth-notice--${tone}`}>{children}</p>;
}
