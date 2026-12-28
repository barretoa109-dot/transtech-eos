"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { formatearMonto, nombreDelMes } from "@/lib/finanzas/formato";
import type { Comision } from "@/lib/referidos/comision";

type Vendedor = {
  id: string;
  nombre: string;
  correo: string;
  codigo: string;
  activo: boolean;
  desde: string;
  clientes: number;
  clientes_nuevos_mes: number;
  ventas_mes: number;
  /** Lo que llega, ya sin la tarifa de Polar o de Apple, por moneda. */
  recibido_mes: Record<string, number>;
  sin_neto_mes: number;
};

const VACIO = { nombre: "", correo: "", codigo: "" };

async function pedir(metodo: "GET" | "POST" | "PATCH", cuerpo?: unknown) {
  const r = await fetch("/api/admin/vendedores", {
    method: metodo,
    cache: "no-store",
    ...(cuerpo ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) } : {}),
  });
  const datos = await r.json().catch(() => null);
  if (!r.ok) throw new Error(datos?.error || "No se pudo completar la acción.");
  return datos;
}

const enPlata = (montos: Record<string, number>) =>
  Object.entries(montos).map(([moneda, monto]) => formatearMonto(Number(monto), moneda)).join(" + ");

const mensajeDe = (e: unknown) => (e instanceof Error ? e.message : "No se pudo completar la acción.");

function ComisionDe({ comision }: { comision?: Comision }) {
  if (!comision) return <p style={{ margin: "0 0 18px", color: "#92400e", fontSize: 13 }}>No se pudo cargar la comisión.</p>;
  return (
    <section>
      <h3>Comisión: {comision.porcentaje}% de lo que nos llega</h3>
      <p>
        Clientes al día: {comision.clientes_al_dia}.
        {comision.porcentaje < 25 && ` Con ${comision.meta}, desde su mes 4, pasa a 25%.`}
      </p>
      {comision.meses.length > 0 && (
        <table>
          <tbody>
            {comision.meses.map((m) => (
              <tr key={m.mes}>
                <th scope="row">{nombreDelMes(m.mes, true)} {m.mes.slice(0, 4)}</th>
                <td>
                  {enPlata(m.comision) || "Nada"}
                  {m.sin_neto > 0 && <small>Falta sumar {m.sin_neto}: no sabemos la tarifa.</small>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <style jsx>{`
        section { margin: 0 0 18px; padding: 14px 16px; border-radius: 12px; background: #f1f6fd; }
        h3 { margin: 0; font-size: 15px; font-weight: 750; }
        p { margin: 4px 0 0; color: #475569; font-size: 13px; line-height: 1.5; }
        table { width: 100%; margin-top: 10px; border-collapse: collapse; font-size: 14px; }
        th, td { padding: 8px 0; border-top: 1px solid #dbe5f2; vertical-align: top; }
        th { text-align: left; font-weight: 500; }
        th::first-letter { text-transform: uppercase; }
        td { text-align: right; font-weight: 750; font-variant-numeric: tabular-nums; }
        small { display: block; color: #92400e; font-size: 13px; font-weight: 600; }
      `}</style>
    </section>
  );
}

export default function AdminVendedoresPage() {
  const [vendedores, setVendedores] = useState<Vendedor[] | null>(null);
  const [comisiones, setComisiones] = useState<Comision[] | null>(null);
  const [nuevo, setNuevo] = useState(VACIO);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");

  const cargar = useCallback(async () => {
    try {
      const datos = await pedir("GET");
      setComisiones(datos.comisiones);
      setVendedores(datos.vendedores);
    } catch (e) {
      setError(mensajeDe(e));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- no hay setState antes del primer await
    void cargar();
  }, [cargar]);

  async function hacer(accion: () => Promise<unknown>) {
    setOcupado(true);
    setError("");
    setAviso("");
    try {
      await accion();
      await cargar();
    } catch (e) {
      setError(mensajeDe(e));
    } finally {
      setOcupado(false);
    }
  }

  function crear(evento: FormEvent) {
    evento.preventDefault();
    void hacer(async () => {
      const r = await pedir("POST", nuevo);
      setAviso(
        r?.correo_enviado
          ? `Listo. Le mandamos su código a ${nuevo.correo}.`
          : `Quedó agregado, pero el correo a ${nuevo.correo} no salió. Pasale vos el código y el enlace.`,
      );
      setNuevo(VACIO);
    });
  }

  return (
    <main className="pagina">
      <div className="marco">
        <h1>Vendedores</h1>
        <p className="ayuda">
          Agregá a cada vendedor cuando lo aceptes: recién ahí recibe su código por correo y lo ve en www.transtech.com.py/vendedor.
          El cliente escribe el código al pagar en la web, o abre el enlace del vendedor. Desde ahí, cada pago suyo se anota
          a nombre del vendedor. Quien va a comprar en la app de iPhone tiene que abrir el enlace antes: la app no pide el código.
        </p>

        <form className="tarjeta alta" onSubmit={crear}>
          <label>
            Nombre
            <input required maxLength={120} value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} />
          </label>
          <label>
            Correo
            <input required type="email" maxLength={180} value={nuevo.correo} onChange={(e) => setNuevo({ ...nuevo, correo: e.target.value })} />
          </label>
          <label>
            Código
            <input required maxLength={60} placeholder="EOS augusto" value={nuevo.codigo} onChange={(e) => setNuevo({ ...nuevo, codigo: e.target.value })} />
          </label>
          <button type="submit" disabled={ocupado}>Agregar vendedor</button>
        </form>

        {aviso && <p className="aviso" role="status">{aviso}</p>}
        {error && <p className="error" role="alert">{error}</p>}

        {vendedores === null ? (
          !error && <p className="ayuda">Cargando vendedores...</p>
        ) : vendedores.length === 0 ? (
          <p className="ayuda">Todavía no hay vendedores. Agregá el primero arriba.</p>
        ) : (
          <ul>
            {vendedores.map((v) => (
              <li key={v.id} className="tarjeta">
                <div className="cabeza">
                  <div>
                    <h2>{v.nombre}</h2>
                    <p>{v.correo}</p>
                  </div>
                  <strong className="codigo">EOS {v.codigo}</strong>
                </div>
                <dl>
                  <div><dt>Clientes que pagaron</dt><dd>{v.clientes}</dd></div>
                  <div><dt>Nuevos este mes</dt><dd>{v.clientes_nuevos_mes}</dd></div>
                  <div><dt>Pagos este mes</dt><dd>{v.ventas_mes}</dd></div>
                  <div>
                    <dt>Nos llegó este mes</dt>
                    <dd>
                      {enPlata(v.recibido_mes) || "Nada todavía"}
                    </dd>
                    {v.sin_neto_mes > 0 && <dd className="nota">Falta sumar {v.sin_neto_mes}: no sabemos la tarifa.</dd>}
                  </div>
                </dl>
                <ComisionDe comision={comisiones?.find((c) => c.vendedor_id === v.id)} />
                <div className="pie">
                  <span>
                    Vende desde el {v.desde.split("-").reverse().join("/")}.
                    {v.activo && ` Su enlace: www.transtech.com.py/codigo/${v.codigo}`}
                    {!v.activo && " Código pausado: no acepta clientes nuevos."}
                  </span>
                  <button type="button" disabled={ocupado} onClick={() => void hacer(() => pedir("PATCH", { id: v.id, activo: !v.activo }))}>
                    {v.activo ? "Pausar código" : "Activar código"}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <style jsx>{`
        .pagina { min-height: 100vh; padding: 34px 20px 70px; background: #f5f9ff; color: #071226; font-family: Inter, Arial, Helvetica, sans-serif; }
        .marco { width: min(960px, 100%); margin: 0 auto; }
        h1 { margin: 0; font-size: 34px; font-weight: 800; letter-spacing: -0.03em; }
        h2 { margin: 0; font-size: 18px; font-weight: 750; }
        .ayuda { max-width: 62ch; margin: 10px 0 24px; color: #475569; font-size: 15px; line-height: 1.55; }
        .tarjeta { padding: 20px; border: 1px solid #dbe5f2; border-radius: 16px; background: #fff; }
        .alta { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)) auto; align-items: end; gap: 12px; margin-bottom: 20px; }
        label { display: grid; gap: 6px; color: #334155; font-size: 13px; font-weight: 650; }
        input { width: 100%; min-height: 44px; box-sizing: border-box; padding: 0 12px; border: 1px solid #cbd5e1; border-radius: 10px; background: #fff; color: #071226; font-size: 16px; }
        button { min-height: 44px; padding: 0 16px; border: 1px solid #cbd5e1; border-radius: 10px; background: #fff; color: #334155; font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; }
        .alta button { border-color: #2563eb; background: #2563eb; color: #fff; }
        button:disabled { opacity: 0.55; cursor: not-allowed; }
        .error { padding: 12px 14px; border: 1px solid #fecaca; border-radius: 10px; background: #fef2f2; color: #b91c1c; font-size: 14px; }
        .aviso { padding: 12px 14px; border: 1px solid #bfdbfe; border-radius: 10px; background: #eff6ff; color: #1e40af; font-size: 14px; }
        ul { display: grid; gap: 14px; margin: 0; padding: 0; list-style: none; }
        .cabeza, .pie { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
        .cabeza p { margin: 3px 0 0; color: #475569; font-size: 14px; overflow-wrap: anywhere; }
        .codigo { padding: 6px 12px; border-radius: 8px; background: #eff6ff; color: #1d4ed8; font-size: 15px; }
        dl { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin: 18px 0; }
        dt { color: #475569; font-size: 13px; }
        dd { margin: 4px 0 0; font-size: 18px; font-weight: 750; font-variant-numeric: tabular-nums; }
        dd.nota { color: #92400e; font-size: 13px; font-weight: 600; }
        .pie { color: #475569; font-size: 13px; }
        .pie span { overflow-wrap: anywhere; }
        @media (max-width: 760px) {
          .alta { grid-template-columns: 1fr; }
          dl { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        }
      `}</style>
    </main>
  );
}
