"use client";

import { useState } from "react";
import { ArrowLeft, X } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { diaYMes } from "@/lib/eos/fecha-corta";
import type { ClaveCifra, Termino, Trazado } from "@/lib/finanzas/trazabilidad";
import { useFormato } from "./regional/ProveedorRegional";
import { useNombre } from "./regional/useFrases";

/**
 * "¿De dónde sale este número?"
 *
 * ============================================================
 * POR QUÉ UN NÚMERO QUE NO SE PUEDE ABRIR NO SIRVE
 * ============================================================
 *
 * Un panel financiero le pide al usuario que tome decisiones —gastar o no,
 * pagar hoy o el martes— sobre cifras que él no calculó. Si no puede
 * comprobarlas, tiene dos opciones: creer sin entender, o desconfiar de todo.
 * Las dos son malas, y la segunda es la que efectivamente pasa: la gente mira
 * el número, no le cierra con lo que tiene en la cabeza, y deja de abrir la
 * pantalla.
 *
 * Poder tocar cualquier cifra y ver exactamente qué la formó es lo que
 * convierte un panel que se mira en uno en el que se confía.
 *
 * ============================================================
 * DOS FORMAS DE ABRIRSE, PORQUE HAY DOS CLASES DE NÚMERO
 * ============================================================
 *
 * Los que son una SUMA se abren en su lista de movimientos, con la ventana de
 * fechas arriba para que se entienda qué entró y qué no.
 *
 * Los que son una CUENTA —el disponible real no es la suma de nada, es
 * `saldo − comprometido − reserva − ahorro`— se abren en la operación. Poner
 * una lista debajo de ellos sería inventar. Cada término de la cuenta que a su
 * vez se puede abrir es otro botón, así que tirando del hilo se llega igual
 * hasta los movimientos.
 *
 * El camino queda guardado para poder volver un paso, no cerrar y empezar de
 * nuevo: bajar tres niveles y perder el camino de vuelta es la forma más rápida
 * de que alguien no vuelva a bajar.
 *
 * ============================================================
 * QUIEN RENDERIZA ESTO TIENE QUE PONERLE `key={inicial}`
 * ============================================================
 *
 * En una pantalla con más de una cifra tocable —Resultado del ERP, o el panel
 * financiero con "disponible real", "ingresos", "gastos" todos abribles por
 * separado— tocar una SEGUNDA cifra mientras el panel ya está abierto en la
 * primera no vuelve a montar este componente: sigue siendo el mismo, en el
 * mismo lugar del árbol, solo que con un `inicial` distinto. `useState(inicial)`
 * únicamente lee esa prop la primera vez, así que sin la key el clic no
 * hace nada visible — el panel se queda mostrando la traza vieja, y quien lo
 * usa concluye que el botón está roto.
 *
 * La corrección no es un `useEffect` que sincronice `camino` con `inicial`:
 * la regla `set-state-in-effect` lo marca (el motivo está en el hallazgo 2 de
 * `docs/lanzamiento/lista-maestra.md`, y da igual acá — sincronizar estado de
 * React con una prop de React, no con un sistema externo, es exactamente el
 * caso que React mismo pide resolver con `key`, no con un efecto). Cambiar la
 * `key` de punta a punta reinicia el estado interno solo, sin efecto y sin
 * perder el camino mientras `inicial` no cambie.
 */

/** El nombre de una cifra o de un término. */
function useNombreDe(): (x: Trazado | Termino) => string {
  const t = useTranslations("inicio.traza.cifras");
  return (x) => {
    const clave = (x.cifra ?? ("clave" in x ? x.clave : undefined) ?? "") as "ingresos";
    return clave && t.has(clave) ? t(clave) : x.etiqueta;
  };
}

/** El número, convertido en algo que se puede tocar cuando tiene traza. */
export function Cifra({
  valor,
  moneda,
  cifra,
  trazas,
  onAbrir,
  className,
}: {
  valor: number;
  moneda: string;
  cifra: ClaveCifra;
  trazas: Trazado[];
  onAbrir: (cifra: ClaveCifra) => void;
  className?: string;
}) {
  const t = useTranslations("inicio.traza");
  const { dinero } = useFormato();
  const tiene = trazas.some((x) => x.cifra === cifra);
  const texto = dinero(valor, moneda);

  // Sin traza no se muestra un botón que no hace nada: prometer que se puede
  // abrir y que no pase nada es peor que no ofrecerlo.
  if (!tiene) return <span className={className}>{texto}</span>;

  return (
    <button
      type="button"
      className={`traza-cifra${className ? ` ${className}` : ""}`}
      onClick={() => onAbrir(cifra)}
      aria-label={t("ver", { monto: texto })}
    >
      {texto}
    </button>
  );
}

export default function Traza({
  trazas,
  inicial,
  moneda,
  onCerrar,
}: {
  trazas: Trazado[];
  inicial: ClaveCifra;
  moneda: string;
  onCerrar: () => void;
}) {
  const t = useTranslations("inicio.traza");
  const tc = useTranslations("common.acciones");
  const idioma = useLocale();
  const nombreDe = useNombreDe();
  const nombrar = useNombre();
  const { dinero } = useFormato();
  const [camino, setCamino] = useState<ClaveCifra[]>([inicial]);
  const actual = trazas.find((x) => x.cifra === camino[camino.length - 1]);

  if (!actual) return null;

  const fecha = (iso: string) => diaYMes(iso, idioma);
  const fmt = (v: number) => dinero(v, moneda);

  return (
    <div className="traza" role="region" aria-label={t("region", { cifra: nombreDe(actual) })}>
      <div className="traza-cabecera">
        {camino.length > 1 && (
          <button
            type="button"
            className="traza-volver"
            onClick={() => setCamino((c) => c.slice(0, -1))}
            aria-label={t("volver")}
          >
            <ArrowLeft size={14} />
          </button>
        )}

        <div className="traza-titulo">
          <strong>{nombreDe(actual)}</strong>
          <span>{fmt(actual.total)}</span>
        </div>

        <button type="button" className="traza-cerrar" onClick={onCerrar} aria-label={tc("cerrar")}>
          <X size={14} />
        </button>
      </div>

      {/*
        Si el detalle no suma el total, se dice. Callarlo y mostrar la lista
        igual sería dejar que el usuario haga la cuenta, no le dé, y no sepa
        que el problema es nuestro.
      */}
      {!actual.cuadra && (
        <p className="traza-aviso" role="alert">
          {t("no_cierra")}
        </p>
      )}

      {actual.tipo === "suma" ? (
        actual.partidas.length === 0 ? (
          <p className="traza-vacio">{t("vacio")}</p>
        ) : (
          <>
            <p className="traza-ventana">
              {t("ventana", {
                desde: fecha(actual.desde),
                hasta: fecha(actual.hasta),
                n: actual.partidas.length,
              })}
            </p>

            <ul className="traza-lista">
              {actual.partidas.map((p, i) => (
                <li key={`${p.fecha}-${p.descripcion}-${i}`}>
                  <span className="traza-fecha">{fecha(p.fecha)}</span>
                  <span className="traza-desc">{nombrar(p)}</span>
                  <span className="traza-monto">{fmt(p.monto)}</span>
                </li>
              ))}
            </ul>
          </>
        )
      ) : (
        <ul className="traza-cuenta">
          {actual.terminos.map((termino, i) => (
            <li key={`${termino.etiqueta}-${i}`}>
              <span className="traza-signo" aria-hidden="true">
                {termino.signo}
              </span>
              {termino.cifra ? (
                <button
                  type="button"
                  className="traza-termino"
                  onClick={() => setCamino((c) => [...c, termino.cifra as ClaveCifra])}
                >
                  {nombreDe(termino)}
                </button>
              ) : (
                <span className="traza-termino-fijo">{nombreDe(termino)}</span>
              )}
              <span className="traza-monto">{fmt(termino.monto)}</span>
            </li>
          ))}

          <li className="traza-resultado">
            <span className="traza-signo" aria-hidden="true">
              =
            </span>
            <span className="traza-termino-fijo">{nombreDe(actual)}</span>
            <span className="traza-monto">{fmt(actual.total)}</span>
          </li>
        </ul>
      )}
    </div>
  );
}
