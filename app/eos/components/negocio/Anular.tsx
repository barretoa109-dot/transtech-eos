"use client";

import { useState } from "react";
import { Undo2 } from "lucide-react";
import { useTranslations } from "use-intl";

import { useErrores } from "../regional/useErrores";

/**
 * Anular una venta o una compra cargada mal.
 *
 * ============================================================
 * POR QUÉ PIDE UN MOTIVO Y NO ALCANZA CON "¿SEGURO?"
 * ============================================================
 *
 * Anular devuelve stock y borra un movimiento de plata. Dentro de seis meses,
 * cuando alguien mire por qué el saldo de un producto no cierra, la diferencia
 * entre poder explicarlo y no poder explicarlo es esta línea de texto.
 *
 * Un "¿estás seguro?" sólo frena el doble clic. El motivo además deja escrito
 * qué pasó, y por eso el servidor lo exige: si esta pantalla no lo pidiera, el
 * pedido volvería rechazado igual.
 *
 * El campo empieza cerrado a propósito. Anular no es una acción de todos los
 * días y no debería estar a un clic de distancia mientras se carga una venta.
 */

type Props = {
  /** "ventas" o "compras": la ruta y los textos salen de acá. */
  recurso: "ventas" | "compras";
  id: string;
  /** Para volver a pedir la lista cuando ya se anuló. */
  onAnulado: () => void;
};

export default function Anular({ recurso, id, onAnulado }: Props) {
  const t = useTranslations("negocio.anular");
  const tc = useTranslations("common.acciones");
  const { delServidor } = useErrores();
  const [abierto, setAbierto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");

  async function anular() {
    if (motivo.trim().length < 3) {
      setError(t("falta_motivo"));
      return;
    }

    setEnviando(true);
    setError("");

    try {
      const respuesta = await fetch(`/api/erp/${recurso}/${id}/anular`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ motivo: motivo.trim() }),
      });

      const datos = await respuesta.json().catch(() => null);

      if (!respuesta.ok) {
        /*
         * El caso de la factura emitida se muestra entero.
         *
         * El servidor explica ahí que hace falta una nota de crédito o cancelar
         * el documento ante la SET. Reemplazarlo por un "no se pudo" dejaría al
         * usuario sin saber qué hacer con una obligación tributaria abierta.
         */
        setError(delServidor(datos?.error, t("fallo")));
        setEnviando(false);
        return;
      }

      setAbierto(false);
      setMotivo("");
      onAnulado();
    } catch (err) {
      console.error("No se pudo anular:", err);
      setError(t("fallo"));
    } finally {
      setEnviando(false);
    }
  }

  if (!abierto) {
    return (
      <button
        type="button"
        className="chip is-danger"
        onClick={() => setAbierto(true)}
        title={t("titulo", { cual: recurso })}
      >
        <Undo2 size={12} style={{ display: "inline", marginRight: 3, verticalAlign: -2 }} />
        {t("boton")}
      </button>
    );
  }

  return (
    <div className="anular-caja">
      <p className="anular-aviso">
        {t("que_pasa", { cual: recurso })}
      </p>

      <input
        className="neg-input"
        placeholder={t("por_que")}
        value={motivo}
        maxLength={300}
        autoFocus
        onChange={(e) => {
          setMotivo(e.target.value);
          if (error) setError("");
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") anular();
          if (e.key === "Escape") setAbierto(false);
        }}
      />

      {error && <p className="anular-error">{error}</p>}

      <div className="anular-acciones">
        <button type="button" className="chip is-danger" disabled={enviando} onClick={anular}>
          {enviando ? t("anulando") : t("confirmar")}
        </button>

        <button
          type="button"
          className="chip"
          disabled={enviando}
          onClick={() => {
            setAbierto(false);
            setMotivo("");
            setError("");
          }}
        >
          {tc("cancelar")}
        </button>
      </div>
    </div>
  );
}
