"use client";

import { useEffect, useState, type ReactNode, type Ref } from "react";
import { Check, CircleAlert, Info, ShieldCheck } from "lucide-react";

import type { Escudo } from "@/lib/finanzas/escudo";
import { formatearMonto } from "@/lib/finanzas/formato";
import { leerMonto } from "@/lib/finanzas/gastoRapido";
import type { Escenario } from "@/lib/finanzas/escenarios";
import { Grupo, VerTodos } from "./piezas";
import { useShell } from "./ShellContext";

/*
 * Lo que el Inicio suma en la computadora, donde hay lugar: cuánto de lo que
 * hay ya tiene dueño, el simulador a la vista y el resumen del Escudo.
 */

/** Lo que ya tiene dueño contra lo libre. Los dos números vienen del servidor. */
export function BarraLibre({
  total,
  libre,
  moneda,
  apartado,
}: {
  total: number;
  libre: number;
  moneda: string;
  /** Cómo se llama lo que no está libre. */
  apartado: string;
}) {
  if (total <= 0 || libre < 0 || libre > total) return null;
  const ocupado = total - libre;

  return (
    <div className="eo-reparto">
      <div className="eo-reparto-barra" aria-hidden="true">
        {ocupado > 0 ? <i style={{ flexGrow: ocupado / total }} /> : null}
        {libre > 0 ? <i className="libre" style={{ flexGrow: libre / total }} /> : null}
      </div>
      <p>
        <span>
          <span className="eo-plata">{formatearMonto(ocupado, moneda)}</span> {apartado}
        </span>
        <span className="libre">
          <b className="eo-plata">{formatearMonto(libre, moneda)}</b> libres
        </span>
      </p>
    </div>
  );
}

/** De a cuánto se mueve la barra: 100.000 para 19 millones, 10.000 para 1 millón. */
function pasoPara(libre: number): number {
  return 10 ** Math.max(0, Math.floor(Math.log10(libre)) - 2);
}

/**
 * "¿Puedo comprarlo?" sin salir del Inicio. No guarda nada.
 *
 * La resta se ve al instante y es la misma que hace el servidor para una
 * compra al contado. Cuando la mano para, se le pregunta a él si además rompe
 * algo (la reserva, un objetivo); si no puede contestar, la resta sigue siendo
 * verdad sola.
 */
export function PuedoComprarlo({ libre, moneda, campo }: { libre: number; moneda: string; campo: Ref<HTMLInputElement> }) {
  const { irA } = useShell();
  const [texto, setTexto] = useState("");
  const [advertencia, setAdvertencia] = useState<{ monto: number; titulo: string } | null>(null);

  const monto = leerMonto(texto)?.monto ?? 0;
  const queda = libre - monto;
  const paso = pasoPara(libre);
  // Un poco más que lo libre, para que también se pueda ver el "no".
  const tope = Math.ceil((libre * 1.2) / paso) * paso;
  const avance = Math.min(1, monto / tope);

  useEffect(() => {
    if (monto <= 0) return;
    const corte = new AbortController();
    const espera = window.setTimeout(() => {
      fetch("/api/finanzas/pulso", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ monto, cuotas: 1 }),
        signal: corte.signal,
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { escenario?: Escenario } | null) => {
          const grave = d?.escenario?.consecuencias.find((c) => c.gravedad !== "informa");
          setAdvertencia(grave ? { monto, titulo: grave.titulo } : null);
        })
        .catch(() => undefined);
    }, 450);
    return () => {
      window.clearTimeout(espera);
      corte.abort();
    };
  }, [monto, libre]);

  const aviso = advertencia?.monto === monto ? advertencia.titulo : null;

  return (
    <section className="eo-simulador" aria-labelledby="eo-simulador-titulo">
      <header>
        <h2 id="eo-simulador-titulo">¿Puedo comprarlo?</h2>
        <VerTodos onClick={() => irA("metas", "comprar")}>Probar en cuotas</VerTodos>
      </header>
      <div className="eo-simulador-cuerpo">
        <div>
          <label>
            <span>Precio de la compra</span>
            <input
              ref={campo}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              placeholder={formatearMonto(0, moneda)}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              onBlur={() => monto > 0 && setTexto(formatearMonto(monto, moneda))}
            />
          </label>
          <input
            type="range"
            className="eo-deslizador"
            aria-label="Precio de la compra"
            aria-valuetext={formatearMonto(monto, moneda)}
            min={0}
            max={tope}
            step={paso}
            value={Math.min(monto, tope)}
            style={{ "--avance": `${avance * 100}%` } as React.CSSProperties}
            onChange={(e) => {
              const valor = Number(e.target.value);
              setTexto(valor > 0 ? formatearMonto(valor, moneda) : "");
            }}
          />
        </div>
        <p className={`eo-simulador-dice${monto > 0 ? (queda < 0 ? " no" : " si") : ""}`} role="status">
          {monto <= 0 ? <Info size={20} /> : queda < 0 ? <CircleAlert size={20} /> : <Check size={20} />}
          <span>
            {monto <= 0 ? (
              "Mové la barra o escribí un precio."
            ) : queda < 0 ? (
              <>
                No. Te pasás <b className="eo-plata">{formatearMonto(-queda, moneda)}</b> de lo que tenés libre.
              </>
            ) : (
              <>
                Sí. Te quedan <b className="eo-plata">{formatearMonto(queda, moneda)}</b> libres, con tus pagos ya
                descontados.
              </>
            )}
            {monto > 0 && aviso ? <small>{aviso}.</small> : null}
          </span>
        </p>
      </div>
    </section>
  );
}

/** Lo que el Escudo revisó, en tres renglones. Dice lo que encontró, no que "protege". */
export function ResumenEscudo({ datos, hayQueRevisar }: { datos: Escudo | null; hayQueRevisar: boolean }) {
  const { irA } = useShell();
  if (!datos) return null;
  // Sin nada anotado, tres tildes verdes dirían que se revisó algo.
  if (!hayQueRevisar && datos.hallazgos.length === 0 && datos.comisiones_90_dias.length === 0) return null;

  const contar = (...tipos: string[]) => datos.hallazgos.filter((h) => tipos.includes(h.tipo)).length;
  const dobles = contar("debito_duplicado", "cobro_repetido");
  const suscripciones = contar("suscripcion");
  const cargos = contar("comision");
  const [comisiones] = datos.comisiones_90_dias;

  const renglones: { mirar: boolean; texto: ReactNode }[] = [
    {
      mirar: dobles > 0,
      texto: dobles === 0 ? "Sin cobros dobles a la vista" : dobles === 1 ? "Un cobro puede estar doble" : `${dobles} cobros pueden estar dobles`,
    },
    {
      mirar: suscripciones > 0,
      texto:
        suscripciones === 0
          ? "Sin suscripciones fuera de tus pagos fijos"
          : suscripciones === 1
            ? "Una suscripción no está en tus pagos fijos"
            : `${suscripciones} suscripciones no están en tus pagos fijos`,
    },
    {
      mirar: cargos > 0,
      texto: comisiones ? (
        <>
          <span className="eo-plata">{formatearMonto(comisiones.total, comisiones.moneda)}</span> en comisiones en 90 días
        </>
      ) : (
        "Sin comisiones del banco en 90 días"
      ),
    },
  ];

  return (
    <Grupo titulo="Escudo Anti‑Comisiones">
      <ul className="eo-revisado">
        {renglones.map((r, i) => (
          <li key={i} className={r.mirar ? "mirar" : undefined}>
            {r.mirar ? <CircleAlert size={18} /> : <Check size={18} />}
            <span>{r.texto}</span>
          </li>
        ))}
      </ul>
      <button type="button" className="eo-chapa" onClick={() => irA("escudo")}>
        <ShieldCheck size={16} />
        {datos.hallazgos.length === 0
          ? "Nada para revisar"
          : datos.hallazgos.length === 1
            ? "Revisar un cobro"
            : `Revisar ${datos.hallazgos.length} cobros`}
      </button>
    </Grupo>
  );
}
