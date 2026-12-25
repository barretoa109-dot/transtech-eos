"use client";

import { ChevronDown } from "lucide-react";

import type { ResultadoPrestamo } from "@/lib/finanzas/prestamos";
import { soloNumero } from "../shell/piezas";
import { useEscritura } from "./formato";

/** Cuota por cuota. Empieza cerrada: es para revisar, no para decidir. */
export default function TablaCuotas({ resultado, moneda }: { resultado: ResultadoPrestamo; moneda: string }) {
  const { t, fecha, plata: dinero } = useEscritura();
  const { cuotas } = resultado;
  const conIva = cuotas.some((c) => c.iva > 0);
  const conGastos = conIva || cuotas.some((c) => c.cargos > 0);
  // El símbolo ya se leyó arriba; en la tabla solo ocupa lugar.
  const plata = (n: number) => soloNumero(n, moneda, dinero).replace(/^[^\d−]+/, "");

  return (
    <details className="eo-detalles pr-cuotas">
      <summary>
        {t("cuotas.ver", { n: cuotas.length })} <ChevronDown size={18} />
      </summary>
      <div className="pr-tabla" tabIndex={0} role="region" aria-label={t("cuotas.titulo")}>
        <table>
          <thead>
            <tr>
              <th scope="col">{t("cuotas.fecha")}</th>
              <th scope="col">{t("cuotas.cuota")}</th>
              <th scope="col">{t("cuotas.capital")}</th>
              <th scope="col">{t("cuotas.interes")}</th>
              {conGastos ? <th scope="col">{t(conIva ? "cuotas.gastos_iva" : "cuotas.gastos")}</th> : null}
              <th scope="col">{t("cuotas.saldo")}</th>
            </tr>
          </thead>
          <tbody>
            {cuotas.map((c) => (
              <tr key={c.numero}>
                <th scope="row">
                  <span>{c.numero}</span> {fecha(c.fecha)}
                </th>
                <td>
                  <b>{plata(c.total)}</b>
                </td>
                <td>{plata(c.capital)}</td>
                <td>{plata(c.interes)}</td>
                {conGastos ? <td>{plata(c.cargos + c.iva)}</td> : null}
                <td>{plata(c.saldo)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
