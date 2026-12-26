"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "use-intl";

import { revisarAdjuntos } from "@/lib/eos/adjuntos";
import { ErrorConAviso, type Aviso } from "@/lib/regional/aviso";
import { convertirArchivoABase64 } from "../../services/uploads";
import { useErrores } from "../regional/useErrores";

type Estado<T> = { tipo: "inicio"; error: string } | { tipo: "leyendo" } | { tipo: "leido"; datos: T };

const ILEGIBLE: Aviso = { clave: "archivo_ilegible" };

/** Android y algunos bancos mandan el CSV sin tipo, o con uno propio. */
function conTipo(archivo: File): File {
  return /\.csv$/i.test(archivo.name) && archivo.type !== "text/csv" ? new File([archivo], archivo.name, { type: "text/csv" }) : archivo;
}

/** Manda un papel a leer (`{ tipo, base64 }`) y guarda lo que volvió. No guarda el archivo. */
export function useLectura<T>(ruta: string, noLeyo: string) {
  const avisos = useTranslations("chat.avisos");
  const { delServidor } = useErrores();
  const [estado, setEstado] = useState<Estado<T>>({ tipo: "inicio", error: "" });
  const pedido = useRef<AbortController | null>(null);

  const reiniciar = useCallback(() => {
    pedido.current?.abort();
    pedido.current = null;
    setEstado({ tipo: "inicio", error: "" });
  }, []);

  useEffect(() => () => pedido.current?.abort(), []);

  async function leer(archivo: File) {
    pedido.current?.abort();
    const mio = new AbortController();
    pedido.current = mio;
    setEstado({ tipo: "leyendo" });
    const fallar = (error: string) => {
      if (!mio.signal.aborted) setEstado({ tipo: "inicio", error });
    };

    let cuerpo: { tipo: string; base64: string };
    try {
      const listo = await convertirArchivoABase64(conTipo(archivo));
      const rechazo = revisarAdjuntos([listo]);
      if (rechazo) throw new ErrorConAviso(rechazo.clave, rechazo.datos);
      cuerpo = { tipo: listo.tipo, base64: listo.base64 };
    } catch (e) {
      const { clave, datos } = e instanceof ErrorConAviso ? e.aviso : ILEGIBLE;
      return fallar(avisos(clave, datos ?? {}));
    }

    try {
      const r = await fetch(ruta, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cuerpo),
        signal: mio.signal,
      });
      const datos = await r.json().catch(() => null);
      if (!r.ok || !datos) return fallar(delServidor(datos?.error, noLeyo));
      if (!mio.signal.aborted) setEstado({ tipo: "leido", datos: datos as T });
    } catch {
      fallar(noLeyo);
    }
  }

  return { estado, leer, reiniciar };
}
