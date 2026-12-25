import { Suspense } from "react";
import PagoCheckout from "./PagoCheckout";
import Preparando from "./Preparando";

export const dynamic = "force-dynamic";

export default function PagoPage() {
  return (
    <Suspense fallback={<Preparando />}>
      <PagoCheckout />
    </Suspense>
  );
}
