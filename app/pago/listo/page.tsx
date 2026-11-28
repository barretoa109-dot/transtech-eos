import { Suspense } from "react";
import PagoListo from "./PagoListo";

export const dynamic = "force-dynamic";

export default function PagoListoPage() {
  return (
    <Suspense fallback={<main style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>Cargando...</main>}>
      <PagoListo />
    </Suspense>
  );
}
