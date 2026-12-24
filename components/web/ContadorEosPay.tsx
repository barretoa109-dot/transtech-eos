"use client";

import { useEffect, useState } from "react";

import { conPuntos } from "./numeros";

/** Cuántas personas hay anotadas de verdad. Si no se pudo contar, no se muestra nada: ni un cero. */
export default function ContadorEosPay() {
  const [total, setTotal] = useState<number | null>(null);

  useEffect(() => {
    let activo = true;
    fetch("/api/eos-pay/lista/total")
      .then((r) => (r.ok ? r.json() : null))
      .then((datos) => {
        if (activo && typeof datos?.total === "number") setTotal(datos.total);
      })
      .catch(() => {});
    return () => {
      activo = false;
    };
  }, []);

  if (!total) return null;
  return (
    <p className="ew-contador">
      <b>{conPuntos(total)}</b> {total === 1 ? "persona anotada" : "personas anotadas"}
    </p>
  );
}
