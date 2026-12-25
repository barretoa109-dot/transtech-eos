"use client";

import { useEffect, useState } from "react";
import { PackagePlus } from "lucide-react";
import { useTranslations } from "use-intl";

type Producto = {
  id: string;
  nombre: string;
  stock: number;
  dias_restantes: number;
  cantidad_sugerida: number;
};

/**
 * "EOS identificó una oportunidad": lo que propone reponer, y cuánto.
 *
 * Nivel 2 de autonomía (preparar y recomendar), no Nivel 3: esta tarjeta no
 * escribe nada ni queda pendiente de aprobar — es una lectura con una cuenta
 * hecha encima, para que comprar no empiece en "¿qué me estará por faltar?".
 * El pedido real lo carga el dueño donde ya carga sus compras.
 */
export default function PropuestaReposicion() {
  const t = useTranslations("negocio.reponer");
  const [propuesta, setPropuesta] = useState<Producto[] | null>(null);

  useEffect(() => {
    fetch("/api/erp/reposicion", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("fallo"))))
      .then((data) => setPropuesta(data.propuesta ?? []))
      .catch(() => setPropuesta([]));
  }, []);

  if (!propuesta || propuesta.length === 0) return null;

  return (
    <div className="card fin-card">
      <div className="fin-head">
        <span className="fin-badge fin-badge-atencion">
          <PackagePlus size={14} />
          {t("titulo", { cantidad: propuesta.length })}
        </span>
      </div>

      <p className="prose" style={{ marginTop: 10 }}>
        {t("ayuda")}
      </p>

      <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
        {propuesta.map((p) => (
          <div key={p.id} className="field-row" style={{ gap: 10, alignItems: "center" }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600 }}>{p.nombre}</div>
              <div className="fin-sub">
                {t("quedan", { stock: String(p.stock), dias: p.dias_restantes })}
              </div>
            </div>
            <div style={{ fontWeight: 700, whiteSpace: "nowrap" }}>+{p.cantidad_sugerida}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
