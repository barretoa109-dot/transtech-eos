import { Suspense } from "react";
import PagoListo from "./PagoListo";
import Preparando from "../Preparando";

export const dynamic = "force-dynamic";

export default function PagoListoPage() {
  return (
    <Suspense fallback={<Preparando />}>
      <PagoListo />
    </Suspense>
  );
}
