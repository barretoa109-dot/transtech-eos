"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarCheck } from "lucide-react";

import { formatearMonto } from "@/lib/finanzas/formato";
import type { Etapa, Vencimiento } from "@/lib/finanzas/vencimientos";
import type { Espacio, SeccionId } from "../espacios";
import { NegocioSinLeer, SinGestion } from "../NegocioView";
import { Grupo, VerTodos } from "./piezas";
import { useShell } from "./ShellContext";

const ETAPAS: { clave: Etapa; titulo: string }[] = [
  { clave: "hoy", titulo: "Hoy" },
  { clave: "72_horas", titulo: "En los próximos 3 días" },
  { clave: "7_dias", titulo: "Esta semana" },
];

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

function cuando(v: Vencimiento): string {
  if (v.dias === 0) return "Vence hoy";
  if (v.dias === 1) return "Vence mañana";
  const dia = new Date(`${v.vence_el}T12:00:00Z`);
  return `Vence el ${DIAS[dia.getUTCDay()]} ${dia.getUTCDate()}`;
}

/** Dónde se paga o se corrige cada cosa. En el negocio, lo único que se edita acá son los fijos. */
function dondeEsta(v: Vencimiento, espacio: Espacio): [SeccionId, string] {
  if (espacio === "negocio") return ["compras", "fijos"];
  if (v.origen === "fijo") return ["pagos", "fijos"];
  return ["cuentas", v.origen === "tarjeta" ? "tarjetas" : "deudas"];
}

/** Lo que vence en siete días, agrupado igual que los avisos que manda EOS. */
export default function PorVencer({ espacio }: { espacio: Espacio }) {
  const { irA } = useShell();
  const [lista, setLista] = useState<Vencimiento[] | null>(null);
  const [error, setError] = useState("");
  const [sinModulo, setSinModulo] = useState(false);

  const cargar = useCallback(
    () =>
      fetch(`/api/finanzas/vencimientos?ambito=${espacio}`, { cache: "no-store" })
        .then(async (r) => {
          if (r.status === 403) return setSinModulo(true);
          const cuerpo = await r.json().catch(() => null);
          if (!r.ok || !cuerpo) throw new Error(cuerpo?.error || "No pudimos leer tus vencimientos.");
          setLista(cuerpo.vencimientos ?? []);
          setError("");
        })
        .catch((e) => setError(e instanceof Error ? e.message : "No pudimos leer tus vencimientos.")),
    [espacio],
  );

  useEffect(() => {
    void cargar();
  }, [cargar]);

  if (sinModulo) return <SinGestion />;
  if (error) return <NegocioSinLeer error={error} onReintentar={() => void cargar()} />;
  if (!lista) {
    return (
      <p className="empty-note" role="status">
        Cargando…
      </p>
    );
  }

  return (
    <>
      {lista.length === 0 ? (
        <div className="eo-nada">
          <CalendarCheck size={28} />
          <b>No vence nada en los próximos 7 días</b>
          <p>Cargá lo que pagás todos los meses y EOS te avisa antes de cada fecha.</p>
        </div>
      ) : (
        ETAPAS.map(({ clave, titulo }) => {
          const deLaEtapa = lista.filter((v) => v.etapa === clave);
          if (deLaEtapa.length === 0) return null;
          return (
            <Grupo key={clave} titulo={titulo} cantidad={deLaEtapa.length}>
              {deLaEtapa.map((v) => (
                <button key={v.clave} type="button" className="eo-fila" onClick={() => irA(...dondeEsta(v, espacio))}>
                  <span className="eo-fila-texto">
                    <b>{v.descripcion}</b>
                    <small className={v.dias === 0 ? "eo-atencion" : undefined}>{cuando(v)}</small>
                  </span>
                  <span className="eo-fila-monto">
                    {v.monto === null
                      ? "Falta el monto"
                      : `${v.monto_es_piso ? "Desde " : ""}${formatearMonto(v.monto, v.moneda)}`}
                  </span>
                </button>
              ))}
            </Grupo>
          );
        })
      )}
      <VerTodos onClick={() => irA("ajustes", "avisos")}>Elegir cómo te avisa EOS</VerTodos>
    </>
  );
}
