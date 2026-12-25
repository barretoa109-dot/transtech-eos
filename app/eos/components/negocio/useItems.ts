"use client";

import { useTranslations } from "use-intl";

import { useFormato } from "../regional/ProveedorRegional";

type Item = { descripcion: string; cantidad: number; orden: number };

/** "10 × Yerba y 2 más": qué se vendió o se compró, para un renglón de la lista. */
export function useItems(sinDetalle: "ventas.sin_detalle" | "compras.sin_detalle") {
  const t = useTranslations("negocio");
  const { numero } = useFormato();

  return (items: Item[] | undefined): string => {
    if (!items || items.length === 0) return t(sinDetalle);

    const [primero, ...resto] = [...items].sort((a, b) => a.orden - b.orden);
    const cantidad = Number(primero.cantidad);

    // Diez unidades se dicen "10", no "10,00": el ruido decimal en una lista
    // que se lee de un vistazo cuesta más de lo que aporta.
    const cabeza = cantidad === 1 ? primero.descripcion : `${numero(cantidad, 3)} × ${primero.descripcion}`;

    return resto.length === 0 ? cabeza : t("comun.y_mas", { primero: cabeza, cantidad: String(resto.length) });
  };
}
