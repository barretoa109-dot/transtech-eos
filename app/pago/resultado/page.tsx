import { Suspense } from "react";
import ResultadoPago from "./ResultadoPago";
import Preparando from "../Preparando";

export const dynamic = "force-dynamic";

export default function ResultadoPagoPage() {
  return (
    <Suspense fallback={<Preparando />}>
      <ResultadoPago />
    </Suspense>
  );
}
