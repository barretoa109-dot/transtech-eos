"use client";

import { Pencil, Trash2 } from "lucide-react";

import { formatearMonto } from "@/lib/finanzas/formato";
import { escribirMeses, escribirTasa, t } from "./formato";
import type { EntradaPrestamo, ResultadoPrestamo } from "./motor";

export type Oferta = { id: number; nombre: string; entrada: EntradaPrestamo; resultado: ResultadoPrestamo };

const RENGLONES: { clave: string; valor: (r: ResultadoPrestamo) => number; esTasa?: boolean }[] = [
  { clave: "cuota", valor: (r) => r.primera_cuota },
  { clave: "recibe", valor: (r) => r.recibe },
  { clave: "intereses", valor: (r) => r.total_intereses },
  { clave: "gastos", valor: (r) => r.total_cargos },
  { clave: "total", valor: (r) => r.total_a_pagar },
  { clave: "costo", valor: (r) => r.costo_total_anual, esTasa: true },
];

/**
 * Hasta tres ofertas, renglón por renglón. Marca el número más bajo donde
 * compararlo tiene sentido; cuál conviene lo decide la persona.
 */
export default function Comparador({
  ofertas,
  editando,
  onEditar,
  onQuitar,
}: {
  ofertas: Oferta[];
  editando: number | null;
  onEditar: (oferta: Oferta) => void;
  onQuitar: (id: number) => void;
}) {
  const [primera] = ofertas;
  const mismaMoneda = ofertas.every((o) => o.entrada.moneda === primera.entrada.moneda);
  const mismoPedido =
    mismaMoneda &&
    ofertas.every((o) => o.entrada.capital === primera.entrada.capital && o.entrada.plazo_meses === primera.entrada.plazo_meses);

  /** El más bajo del renglón, si hay uno que se pueda llamar así. */
  function menor({ clave, valor, esTasa }: (typeof RENGLONES)[number]): number | null {
    if (ofertas.length < 2 || clave === "recibe" || !(esTasa ? mismaMoneda : mismoPedido)) return null;
    // Con dos decimales, que es como se ven: 26,8242 y 26,8241 son el mismo costo.
    const valores = ofertas.map((o) => Math.round(valor(o.resultado) * 100) / 100);
    const minimo = Math.min(...valores);
    return valores.every((v) => v === minimo) ? null : minimo;
  }

  return (
    <section className="pr-comparar">
      <h2>{t("ofertas.titulo")}</h2>
      <div className="pr-tarjeta" style={{ "--ofertas": ofertas.length } as React.CSSProperties}>
        <table>
          <thead>
            <tr>
              <td />
              {ofertas.map((o) => (
                <th key={o.id} scope="col" aria-current={o.id === editando ? "true" : undefined}>
                  {o.nombre}
                  <small>
                    {t("ofertas.condiciones", {
                      monto: formatearMonto(o.entrada.capital, o.entrada.moneda),
                      plazo: escribirMeses(o.entrada.plazo_meses),
                    })}
                  </small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {RENGLONES.map((renglon) => {
              const minimo = menor(renglon);
              return (
                <tr key={renglon.clave}>
                  <th scope="row">{t(`resultado.${renglon.clave}`)}</th>
                  {ofertas.map((o) => {
                    const valor = renglon.valor(o.resultado);
                    const esMenor = minimo !== null && Math.round(valor * 100) / 100 === minimo;
                    return (
                      <td key={o.id} className={esMenor ? "menor" : undefined}>
                        {renglon.esTasa ? escribirTasa(valor) : formatearMonto(valor, o.entrada.moneda)}
                        {esMenor ? <small>{t("ofertas.menor")}</small> : null}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            <tr className="pr-acciones">
              <td />
              {ofertas.map((o) => (
                <td key={o.id}>
                  <button type="button" aria-label={t("ofertas.editar", { nombre: o.nombre })} onClick={() => onEditar(o)}>
                    <Pencil size={18} />
                  </button>
                  <button type="button" aria-label={t("ofertas.quitar", { nombre: o.nombre })} onClick={() => onQuitar(o.id)}>
                    <Trash2 size={18} />
                  </button>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      {ofertas.length > 1 && !mismoPedido ? (
        <p className="eo-nota">{t(mismaMoneda ? "ofertas.distintas" : "ofertas.otra_moneda")}</p>
      ) : null}
    </section>
  );
}
