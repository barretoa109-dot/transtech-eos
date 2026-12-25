import { Suspense } from "react";
import PagoTarjeta from "./PagoTarjeta";
import Preparando from "../Preparando";

export const dynamic = "force-dynamic";

export default function PagoTarjetaPage() {
  return (
    <Suspense fallback={<Preparando />}>
      <PagoTarjeta />
    </Suspense>
  );
}
