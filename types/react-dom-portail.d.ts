// Déclaration minimale de react-dom (pas de @types/react-dom installé) :
// seul createPortal est utilisé, par components/PortailWeb.web.tsx (web
// uniquement). Ne pas étendre sans raison — préférer installer les types.
declare module "react-dom" {
  import type { ReactNode, ReactPortal } from "react";
  export function createPortal(
    children: ReactNode,
    container: Element | DocumentFragment,
  ): ReactPortal;
}
