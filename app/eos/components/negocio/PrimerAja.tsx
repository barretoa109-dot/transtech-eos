"use client";

import { useEffect, useState } from "react";

import { decidirAja, esAccionDeAja, type TarjetaAja } from "@/lib/erp/primer-aja";
import { useFrases } from "../regional/useFrases";

/**
 * La tarjeta del primer "ajá" del negocio, debajo de la respuesta de EOS.
 *
 * Lee lo que acaba de pasar (ventas y productos reales) y deja que
 * `decidirAja` resuelva qué mostrar. Cualquier falla —sin módulo, sin red,
 * dato raro— termina en no mostrar nada: la respuesta del chat ya alcanza.
 * Sale una sola vez por dispositivo y por tipo: es el primer "ajá", no un adorno.
 */
function yaSeVio(clave: string): boolean {
  try {
    return window.localStorage.getItem(clave) === "1";
  } catch {
    return false;
  }
}

function marcarVisto(clave: string) {
  try {
    window.localStorage.setItem(clave, "1");
  } catch {
    /* sin almacenamiento: puede repetirse, no se rompe nada */
  }
}

export default function PrimerAja({ accion }: { accion: string | undefined }) {
  const escribir = useFrases();
  const [tarjeta, setTarjeta] = useState<TarjetaAja | null>(null);

  useEffect(() => {
    if (!esAccionDeAja(accion)) return;
    const tipo = accion === "REGISTRAR_VENTA" ? "venta" : "corto";
    const clave = `eos_primer_aja_${tipo}`;
    if (yaSeVio(clave)) return;

    let activo = true;
    (async () => {
      try {
        const [rv, rp] = await Promise.all([
          fetch("/api/erp/ventas?limite=2", { cache: "no-store" }),
          fetch("/api/erp/productos", { cache: "no-store" }),
        ]);
        if (!rv.ok || !rp.ok) return;
        const ventas = ((await rv.json()) as { ventas?: unknown[] }).ventas ?? [];
        const productos = ((await rp.json()) as { productos?: unknown[] }).productos ?? [];
        const resultado = decidirAja({
          accion,
          ventas: ventas as never,
          productos: productos as never,
          ahora: new Date(),
        });
        if (activo && resultado) {
          marcarVisto(clave);
          setTarjeta(resultado);
        }
      } catch {
        /* sin tarjeta */
      }
    })();
    return () => {
      activo = false;
    };
  }, [accion]);

  if (!tarjeta) return null;

  return (
    <div className="aja-card" role="status">
      <b className="aja-titulo">{escribir(tarjeta.titulo)}</b>
      {tarjeta.tipo === "venta" ? (
        <>
          <dl className="aja-filas">
            {tarjeta.filas.map((f) => (
              <div key={escribir(f.etiqueta)} className={f.tono === "alerta" ? "aja-fila is-alerta" : "aja-fila"}>
                <dt>{escribir(f.etiqueta)}</dt>
                <dd>{escribir(f.valor)}</dd>
              </div>
            ))}
          </dl>
          <p className="aja-cierre">{escribir(tarjeta.cierre)}</p>
        </>
      ) : (
        <p className="aja-cierre">{escribir(tarjeta.texto)}</p>
      )}
    </div>
  );
}
