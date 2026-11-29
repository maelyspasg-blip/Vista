import { ReactNode } from "react";

// Natif : aucun portail (BulleSurvol n'est jamais actif hors bureau web).
// Version web : components/PortailWeb.web.tsx (react-dom, résolue par Metro
// pour le web uniquement — jamais embarquée dans le bundle natif).
export function PortailWeb(_props: { children: ReactNode }) {
  return null;
}
