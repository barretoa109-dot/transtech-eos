"use client";

import { useState } from "react";
import { useTranslations } from "use-intl";

import type { GastoRapido } from "@/lib/finanzas/gastoRapido";

import { esExplicado, useErrores } from "../components/regional/useErrores";

type Tipo = "ingreso" | "gasto";

/**
 * Lo que la persona eligió a mano, por excepción. Ninguno de los dos es
 * obligatorio: sin tocarlos, EOS sigue infiriendo la categoría del texto y la
 * fecha de palabras como "ayer" ("EL USUARIO NO CATEGORIZA", `destinos.ts`).
 * Pero si la persona sí dice cuál es, esa elección manda sobre la inferencia.
 */
type Elegido = { categoria?: string; fecha?: string; cuentaId?: string };

/**
 * Anotar un gasto o un ingreso con una frase, en un solo POST a
 * `/api/finanzas/rapido`.
 *
 * Lo usan la hoja "¿Qué pasó?" (`shell/Capturar`), que se abre desde cualquier
 * pantalla con el botón "+", y `/eos/rapido`, la entrada de Siri.
 */
export function useAnotarRapido(onGuardado?: () => void) {
  const t = useTranslations("marco.capturar");
  const { delServidor } = useErrores();
  const [texto, setTexto] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [entendido, setEntendido] = useState("");
  /** Lo mismo que `entendido` pero en datos, para decirlo en el idioma de la pantalla. */
  const [movimiento, setMovimiento] = useState<GastoRapido | null>(null);
  const [errorAlta, setErrorAlta] = useState("");

  async function anotar(tipo?: Tipo, elegido?: Elegido) {
    const linea = texto.trim();
    if (!linea || guardando) return;

    setGuardando(true);
    setErrorAlta("");

    try {
      const respuesta = await fetch("/api/finanzas/rapido", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          texto: linea,
          tipo,
          categoria: elegido?.categoria || undefined,
          fecha: elegido?.fecha || undefined,
          cuenta_id: elegido?.cuentaId || undefined,
        }),
      });

      const datos = await respuesta.json().catch(() => null);

      if (!respuesta.ok) {
        throw new Error(delServidor(datos?.error, t("error_sin_monto")));
      }

      setEntendido(String(datos?.entendido ?? t("entendido")));
      setMovimiento(datos?.movimiento ?? null);
      setTexto("");
      await onGuardado?.();
    } catch (err) {
      setErrorAlta(esExplicado(err) ? err.message : t("error_red"));
    } finally {
      setGuardando(false);
    }
  }

  return { texto, setTexto, guardando, entendido, movimiento, errorAlta, anotar };
}
