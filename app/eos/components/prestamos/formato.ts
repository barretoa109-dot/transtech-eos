import { useFormatter, useTranslations } from "use-intl";

import { TASA_MAXIMA } from "@/lib/finanzas/prestamos";
import { useFormato } from "../regional/ProveedorRegional";

/** "24,5", "24.5" y "24,5 %" son lo mismo. */
export function leerTasa(texto: string): number | null {
  const limpio = texto.replace("%", "").trim().replace(",", ".");
  const valor = Number(limpio);
  return limpio !== "" && Number.isFinite(valor) && valor >= 0 && valor <= TASA_MAXIMA ? valor : null;
}

/** Los textos de préstamos, y cómo se escriben acá la plata, las tasas y las fechas. */
export function useEscritura() {
  const t = useTranslations("loans");
  const f = useFormato();
  const palabras = useFormatter();
  return {
    t,
    plata: f.dinero,
    tasa: (valor: number) => `${f.numero(valor, 2)} %`,
    meses: (n: number) => t("calculadora.meses", { n }),
    /** "diciembre de 2026" a partir de "2026-12". */
    mes: (iso: string) =>
      palabras.dateTime(new Date(`${iso}-01T00:00:00Z`), { month: "long", year: "numeric", timeZone: "UTC" }),
    /** "24/1/27": en la tabla de cuotas no entra más. */
    fecha: (iso: string) => f.fecha(iso).replace(/\b0/g, "").replace(/\d{4}/, (anio) => anio.slice(2)),
  };
}
