"use client";

import { Check } from "lucide-react";

import type { SeccionId } from "../espacios";

/**
 * Lo que todavía no se puede usar.
 *
 * Se explica qué va a hacer y nada más: sin botones que no hacen nada, sin
 * contadores inventados y sin fechas.
 */
const QUE_VA_A_HACER: Partial<Record<SeccionId, { frase: string; lista: string[]; aclaracion: string }>> = {
  "sin-burocracia": {
    frase: "Tus papeles en un solo lugar, y los cobros de más del banco a la vista.",
    lista: [
      "Guardar contratos, facturas y comprobantes, y encontrarlos al toque",
      "Ver las comisiones que te cobraron y no correspondían",
      "Tener escrita la nota para reclamarlas",
    ],
    aclaracion: "Todavía no se puede usar.",
  },
  "eos-pay": {
    frase: "Hoy EOS te avisa qué vence. Con EOS Pay lo vas a pagar desde acá.",
    lista: ["Pagar lo que vence sin salir de EOS", "Que el pago quede anotado solo"],
    aclaracion: "Todavía no se puede usar. EOS no guarda ni mueve tu plata.",
  },
};

export default function Proximamente({ id }: { id: SeccionId }) {
  const texto = QUE_VA_A_HACER[id];
  if (!texto) return null;

  return (
    <div className="eo-pronto-caja">
      <p>{texto.frase}</p>
      <ul>
        {texto.lista.map((t) => (
          <li key={t}>
            <Check size={20} /> {t}
          </li>
        ))}
      </ul>
      <small>{texto.aclaracion}</small>
    </div>
  );
}
