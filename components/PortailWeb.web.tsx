import { ReactNode } from "react";
import { createPortal } from "react-dom";

// Web uniquement : rend `children` directement dans document.body, hors de
// toute carte à overflow hidden ou transformée (survol) — utilisé par
// components/BulleSurvol.tsx pour les infobulles au survol.
export function PortailWeb({ children }: { children: ReactNode }) {
  if (typeof document === "undefined") return null;
  return createPortal(children, document.body);
}
