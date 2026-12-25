"use client";

import { useEffect, useState, type ReactNode, type Ref } from "react";
import { Check, CircleAlert, Info, ShieldCheck } from "lucide-react";
import { useTranslations } from "use-intl";

import type { Escudo } from "@/lib/finanzas/escudo";
import { formatearMonto } from "@/lib/finanzas/formato";
import { leerMonto } from "@/lib/finanzas/gastoRapido";
import type { Escenario } from "@/lib/finanzas/escenarios";
import { useFormato } from "../regional/ProveedorRegional";
import { Grupo, VerTodos, plata } from "./piezas";
import type { Textos } from "@/lib/regional/textos";
import { useShell } from "./ShellContext";
import { useSecciones } from "./useSecciones";

/*
 * Lo que el Inicio suma en la computadora, donde hay lugar: cuánto de lo que
 * hay ya tiene dueño, el simulador a la vista y el resumen del Escudo.
 */

const plataFuerte = (texto: ReactNode) => <b className="eo-plata">{texto}</b>;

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
  apartado: "pagos_y_ahorro" | "comprometidos";
}) {
  const t = useTranslations("inicio.reparto");
  const { dinero } = useFormato();
  if (total <= 0 || libre < 0 || libre > total) return null;
  const ocupado = total - libre;

  return (
    <div className="eo-reparto">
      <div className="eo-reparto-barra" aria-hidden="true">
        {ocupado > 0 ? <i style={{ flexGrow: ocupado / total }} /> : null}
        {libre > 0 ? <i className="libre" style={{ flexGrow: libre / total }} /> : null}
      </div>
      <p>
        <span>{t.rich(apartado, { plata, monto: dinero(ocupado, moneda) })}</span>
        <span className="libre">{t.rich("libres", { plata: plataFuerte, monto: dinero(libre, moneda) })}</span>
      </p>
    </div>
  );
}

/** De a cuánto se mueve la barra: 100.000 para 19 millones, 10.000 para 1 millón. */
function pasoPara(libre: number): number {
  return 10 ** Math.max(0, Math.floor(Math.log10(libre)) - 2);
}

/** Las que cambian la decisión. Las que solo informan se leen en Metas. */
type ClaveGrave = keyof Textos["inicio"]["simulador"]["consecuencias"];

/**
 * "¿Puedo comprarlo?" sin salir del Inicio. No guarda nada.
 *
 * La resta se ve al instante y es la misma que hace el servidor para una
 * compra al contado. Cuando la mano para, se le pregunta a él si además rompe
 * algo (la reserva, un objetivo); si no puede contestar, la resta sigue siendo
 * verdad sola.
 */
export function PuedoComprarlo({ libre, moneda, campo }: { libre: number; moneda: string; campo: Ref<HTMLInputElement> }) {
  const t = useTranslations("inicio");
  const { irA } = useShell();
  const [texto, setTexto] = useState("");
  const [advertencia, setAdvertencia] = useState<{ monto: number; clave: ClaveGrave } | null>(null);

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
          const grave = d?.escenario?.consecuencias.map((c) => c.clave).find((c) => t.has(`simulador.consecuencias.${c as ClaveGrave}`));
          setAdvertencia(grave ? { monto, clave: grave as ClaveGrave } : null);
        })
        .catch(() => undefined);
    }, 450);
    return () => {
      window.clearTimeout(espera);
      corte.abort();
    };
  }, [monto, libre, t]);

  const aviso = advertencia?.monto === monto ? t(`simulador.consecuencias.${advertencia.clave}`) : null;

  return (
    <section className="eo-simulador" aria-labelledby="eo-simulador-titulo">
      <header>
        <h2 id="eo-simulador-titulo">{t("comprar")}</h2>
        <VerTodos onClick={() => irA("metas", "comprar")}>{t("simulador.cuotas")}</VerTodos>
      </header>
      <div className="eo-simulador-cuerpo">
        <div>
          <label>
            <span>{t("simulador.precio")}</span>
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
              t("simulador.empezar")
            ) : queda < 0 ? (
              t.rich("simulador.no", { plata: plataFuerte, monto: formatearMonto(-queda, moneda) })
            ) : (
              t.rich("simulador.si", { plata: plataFuerte, monto: formatearMonto(queda, moneda) })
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
  const t = useTranslations("inicio.escudo");
  const { dinero } = useFormato();
  const { irA } = useShell();
  const { seccion } = useSecciones();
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
      texto: t("dobles", { n: dobles }),
    },
    {
      mirar: suscripciones > 0,
      texto: t("suscripciones", { n: suscripciones }),
    },
    {
      mirar: cargos > 0,
      texto: comisiones
        ? t.rich("comisiones", { plata, monto: dinero(comisiones.total, comisiones.moneda) })
        : t("sin_comisiones"),
    },
  ];

  return (
    <Grupo titulo={seccion("escudo").etiqueta}>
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
        {t("revisar", { n: datos.hallazgos.length })}
      </button>
    </Grupo>
  );
}
