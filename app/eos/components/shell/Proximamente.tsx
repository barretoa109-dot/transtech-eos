"use client";

import { Check } from "lucide-react";
import { useTranslations } from "use-intl";

import type { SeccionId } from "../espacios";

/**
 * Lo que todavía no se puede usar.
 *
 * Se explica qué va a hacer y nada más: sin botones que no hacen nada, sin
 * contadores inventados y sin fechas.
 */
const SIN_BUROCRACIA = ["guardar", "ver", "nota"] as const;

export default function Proximamente({ id }: { id: SeccionId }) {
  const t = useTranslations("marco.sin_burocracia");
  if (id !== "sin-burocracia") return null;

  return (
    <div className="eo-pronto-caja">
      <p>{t("frase")}</p>
      <ul>
        {SIN_BUROCRACIA.map((clave) => (
          <li key={clave}>
            <Check size={20} /> {t(clave)}
          </li>
        ))}
      </ul>
      <small>{t("aclaracion")}</small>
    </div>
  );
}
