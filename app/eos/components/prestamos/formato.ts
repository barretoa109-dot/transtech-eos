import { useTranslations } from "use-intl";

import { useFormato } from "../regional/ProveedorRegional";

/** "24,5", "24.5" y "24,5 %" son lo mismo. */
export function leerTasa(texto: string): number | null {
  const limpio = texto.replace("%", "").trim().replace(",", ".");
  const valor = Number(limpio);
  return limpio !== "" && Number.isFinite(valor) && valor >= 0 && valor <= 1000 ? valor : null;
}

/** Los textos de préstamos, y cómo se escriben acá la plata, las tasas y las fechas. */
export function useEscritura() {
  const t = useTranslations("loans");
  const f = useFormato();
  return {
    t,
    plata: f.dinero,
    tasa: (valor: number) => `${f.numero(valor, 2)} %`,
    meses: (n: number) => t("calculadora.meses", { n }),
    /** "24/1/27": en la tabla de cuotas no entra más. */
    fecha: (iso: string) => f.fecha(iso).replace(/\b0/g, "").replace(/\d{4}/, (anio) => anio.slice(2)),
  };
}
