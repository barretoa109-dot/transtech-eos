"use client";

import { useEffect, useState } from "react";
import FallaDeCarga from "./FallaDeCarga";
import Confirmar from "./negocio/Confirmar";
import { CalendarClock, Heart, Pencil } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { diaYMes } from "@/lib/eos/fecha-corta";
import { nombreDeMonedaEn } from "@/lib/finanzas/monedas";
import { leerCasilla, MontoIlegible } from "@/lib/regional/formato";

import { useFormato } from "./regional/ProveedorRegional";
import { useErrores } from "./regional/useErrores";

/**
 * A quién le debés y cuánto falta.
 *
 * Las deudas existen en la base desde la v61 y tienen API completa, pero
 * nunca tuvieron pantalla: se cargaban por chat y desaparecían dentro del
 * cálculo del disponible real. Para alguien endeudado, "en dónde va cada
 * moneda" empieza por acá — es la parte del dinero que ya tiene dueño antes
 * de que entre.
 *
 * Fue de solo lectura a propósito hasta el 12 de septiembre de 2026. La
 * doctrina dice que EOS trabaja y el usuario observa: las deudas se declaran
 * conversando, que es donde EOS puede repreguntar lo que falta.
 *
 * Eso sigue siendo el camino principal —REGISTRAR_DEUDA y REGISTRAR_PAGO_DEUDA
 * desde el chat— pero dejó de ser el ÚNICO. Una usuaria lo pidió sin vueltas:
 * todo lo que se carga tiene que poder corregirse y borrarse desde la
 * pantalla. Un saldo mal entendido que sólo se arregla volviendo a hablar con
 * EOS obliga a adivinar la frase exacta que lo corrige; y una deuda cargada
 * dos veces no tenía NINGUNA forma de desaparecer, porque la API de borrar
 * existía y ninguna pantalla la llamaba.
 *
 * No es un formulario de doce campos: se corrigen los cinco que cambian con
 * el tiempo —saldo, cuota, día, cuotas pagadas y estado—. El acreedor y el
 * tipo no se tocan acá: si están mal, es otra deuda.
 *
 * Dos cosas que el panel nunca hace:
 *
 *  - NO RECALCULA EL SALDO. Lo muestra como lo que es: "según lo que
 *    declaraste el <fecha>". EOS no ve los pagos al préstamo salvo que
 *    lleguen por correo; un saldo que se actualiza solo se desincroniza en
 *    silencio y el usuario decide creyendo que debe menos.
 *  - NO OPINA SOBRE LA DEUDA. Nada de "deberías cancelar esta primero". El
 *    orden ya dice bastante, y el consejo financiero personalizado no es lo
 *    que este panel está en condiciones de dar.
 */

type Deuda = {
  id: string;
  acreedor: string;
  tipo: "prestamo" | "tarjeta" | "proveedor" | "familiar" | "impuesto" | "otro";
  moneda: string;
  saldo_declarado: number;
  saldo_declarado_el: string;
  cuota_monto: number | null;
  cuota_dia: number | null;
  cuotas_totales: number | null;
  cuotas_pagadas: number;
  vence_el: string | null;
  estado: "al_dia" | "atrasada" | "en_negociacion" | "saldada";
  preocupa: boolean;
};

type TotalMoneda = { moneda: string; total: number; cuota_mensual: number };

type Respuesta = {
  deudas: Deuda[];
  /** Un total por cada moneda en la que el usuario debe. */
  totales: TotalMoneda[];
  proxima_cuota: { fecha: string; monto: number; descripcion: string } | null;
};

const CLASE_DE_ESTADO: Record<Deuda["estado"], string> = {
  al_dia: "is-ok",
  atrasada: "is-mal",
  en_negociacion: "is-medio",
  saldada: "is-ok",
};

const ESTADOS = Object.keys(CLASE_DE_ESTADO) as Deuda["estado"][];

export default function FinanzasDeudas({
  onHayDatos,
}: {
  /** Avisa si hay alguna deuda viva, para que la pantalla no diga "no hay nada" arriba de ellas. */
  onHayDatos?: (hay: boolean) => void;
} = {}) {
  const t = useTranslations("finanzas.deudas");
  const tc = useTranslations("common");
  const idioma = useLocale();
  const { dinero } = useFormato();
  const { delServidor } = useErrores();
  const [data, setData] = useState<Respuesta | null>(null);
  const [error, setError] = useState(false);

  /** Qué deuda está abierta para corregir. Una sola por vez. */
  const [editando, setEditando] = useState<string | null>(null);
  const [fallo, setFallo] = useState("");

  /*
   * Recargar sube un contador en vez de llamar a una función desde el efecto.
   * Así el estado se escribe siempre DESPUÉS de la respuesta, nunca en el
   * cuerpo del efecto, que es lo que la regla de hooks del proyecto prohíbe
   * y lo que ya marcó en otra pantalla.
   */
  const [version, setVersion] = useState(0);
  const recargar = () => setVersion((v) => v + 1);

  useEffect(() => {
    fetch("/api/finanzas/deudas", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("fallo"))))
      .then((d: Respuesta) => {
        setData(d);
        onHayDatos?.((d?.deudas ?? []).some((x) => x.estado !== "saldada"));
      })
      .catch(() => setError(true));
  }, [version, onHayDatos]);

  async function borrar(d: Deuda) {
    setFallo("");

    const res = await fetch(`/api/finanzas/deudas/${d.id}`, { method: "DELETE" });

    if (!res.ok) {
      const datos = await res.json().catch(() => null);
      setFallo(delServidor(datos?.error, t("no_borro")));
      return;
    }

    recargar();
  }

  if (error) return <FallaDeCarga que={t("que")} />;

  if (data === null) return null;

  const vivas = data.deudas.filter((d) => d.estado !== "saldada");

  // Sin deudas no se muestra una tarjeta vacía felicitando a nadie: quien no
  // debe nada no necesita que se lo recuerden, y quien todavía no las cargó
  // vería un "no debés nada" que es mentira.
  if (vivas.length === 0) return null;

  /*
   * Un total por moneda.
   *
   * Antes esta tarjeta sumaba solo los guaraníes y mostraba los dólares como
   * una nota al pie; cualquier otra moneda simplemente no existía. Ahora hay
   * una columna por moneda: sumar deudas de monedas distintas da un número
   * que no se debe en ninguna.
   */
  const totales = data.totales ?? [];

  // La próxima cuota sale de `proximaCuota`, que recorre todas las deudas sin
  // mirar la moneda: se muestra en la de mayor peso, que es la que la va a
  // haber generado en la práctica.
  const monedaPrincipal = totales[0]?.moneda ?? "PYG";

  return (
    <div className="card">
      <div className="card-title">{t("titulo")}</div>
      <div className="card-sub">
        {t("activas", { cantidad: vivas.length })}
      </div>

      <div className="deuda-resumen">
        {totales.map((total) => (
          <div className="deuda-kpi" key={total.moneda}>
            <div className="deuda-kpi-l">
              {totales.length > 1 ? t("total_en", { moneda: enMedio(nombreDeMonedaEn(total.moneda, idioma), idioma) }) : t("total")}
            </div>
            <div className="deuda-kpi-v">{dinero(total.total, total.moneda)}</div>
            {total.cuota_mensual > 0 && (
              <div className="deuda-kpi-extra">
                {t("por_mes", { monto: dinero(total.cuota_mensual, total.moneda) })}
              </div>
            )}
          </div>
        ))}
        {data.proxima_cuota && (
          <div className="deuda-kpi">
            <div className="deuda-kpi-l">
              <CalendarClock size={12} style={{ display: "inline", marginRight: 4, verticalAlign: -2 }} />
              {t("proxima")}
            </div>
            <div className="deuda-kpi-v">{dinero(data.proxima_cuota.monto, monedaPrincipal)}</div>
            <div className="deuda-kpi-extra">{diaYMes(data.proxima_cuota.fecha, idioma)}</div>
          </div>
        )}
      </div>

      {fallo && <p className="anular-error" role="alert">{fallo}</p>}

      <div className="deuda-lista">
        {vivas.map((d) => {
          const quedan = restantes(d);

          return (
            <div className="deuda-item" key={d.id}>
              <div className="deuda-cab">
                <span className="deuda-acreedor">
                  {d.acreedor}
                  {d.preocupa && (
                    <span className="deuda-preocupa" title={t("preocupa")}>
                      <Heart size={11} />
                    </span>
                  )}
                </span>
                <span className={`deuda-estado ${CLASE_DE_ESTADO[d.estado]}`}>{t(`estados.${d.estado}`)}</span>
              </div>

              <div className="deuda-cifras">
                <span className="deuda-saldo">{dinero(d.saldo_declarado, d.moneda)}</span>
                <span className="deuda-tipo">{t(`tipos.${d.tipo}`)}</span>
                {d.cuota_monto !== null && (
                  <span className="deuda-cuota">
                    {d.cuota_dia !== null
                      ? t("el_dia", { monto: dinero(d.cuota_monto, d.moneda), dia: String(d.cuota_dia) })
                      : dinero(d.cuota_monto, d.moneda)}
                    {quedan !== null ? ` · ${t("quedan", { cantidad: quedan })}` : ""}
                  </span>
                )}
              </div>

              {/*
                La fecha de declaración no es un detalle de auditoría: es lo que
                separa "debés esto" de "esto es lo que dijiste hace tres meses".
                Sin ella, un saldo viejo se lee como un saldo actual.
              */}
              <div className="deuda-fuente">
                {t("segun", { fecha: diaYMes(d.saldo_declarado_el, idioma) })}
                {d.vence_el ? ` · ${t("vence", { fecha: diaYMes(d.vence_el, idioma) })}` : ""}
              </div>

              {editando === d.id ? (
                <EditarDeuda
                  deuda={d}
                  onCerrar={() => setEditando(null)}
                  onListo={() => {
                    setEditando(null);
                    recargar();
                  }}
                />
              ) : (
                <div className="chip-row" style={{ marginTop: 8 }}>
                  <button type="button" className="chip" onClick={() => setEditando(d.id)}>
                    <Pencil size={11} style={{ display: "inline", marginRight: 3, verticalAlign: -1 }} />
                    {t("corregir")}
                  </button>

                  {/*
                    Borrar dice lo que borra. Una deuda borrada deja de restar del
                    disponible real y de aparecer en el plan de pagos: si en
                    realidad se pagó, lo correcto es marcarla saldada y no
                    borrarla, porque así queda el historial.
                  */}
                  <Confirmar
                    etiqueta={tc("acciones.borrar")}
                    peligro
                    consecuencia={t("borrar_explica", { acreedor: d.acreedor })}
                    confirmar={t("si_borrar")}
                    onConfirmar={() => void borrar(d)}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** "guaraníes" en medio de una frase; en inglés el nombre conserva la mayúscula. */
function enMedio(nombre: string, idioma: string): string {
  return idioma === "en" ? nombre : nombre.toLowerCase();
}

/** Cuántas cuotas quedan. `null` = sin plazo conocido. */
function restantes(d: Deuda): number | null {
  if (d.cuotas_totales === null) return null;
  return Math.max(0, d.cuotas_totales - d.cuotas_pagadas);
}

/* ------------------------------------------------------------------ */

/**
 * Corregir lo que cambia de una deuda con el tiempo.
 *
 * La ruta mezcla lo que se manda con lo que la deuda ya tenía y valida el
 * resultado entero con `validarDeuda`, así que acá se manda sólo lo que se
 * edita. Si el saldo cambia, el servidor le pone la fecha de hoy a
 * "según lo que declaraste el…": un saldo corregido es un saldo declarado hoy.
 */
function EditarDeuda({
  deuda,
  onCerrar,
  onListo,
}: {
  deuda: Deuda;
  onCerrar: () => void;
  onListo: () => void;
}) {
  const t = useTranslations("finanzas.deudas");
  const tc = useTranslations("common");
  const formato = useFormato();
  const { deGuardado, delServidor } = useErrores();
  const [saldo, setSaldo] = useState(formato.paraEditar(deuda.saldo_declarado, deuda.moneda));
  const [cuotaMonto, setCuotaMonto] = useState(formato.paraEditar(deuda.cuota_monto, deuda.moneda));
  const [cuotaDia, setCuotaDia] = useState(deuda.cuota_dia === null ? "" : String(deuda.cuota_dia));
  const [cuotasTotales, setCuotasTotales] = useState(
    deuda.cuotas_totales === null ? "" : String(deuda.cuotas_totales),
  );
  const [cuotasPagadas, setCuotasPagadas] = useState(String(deuda.cuotas_pagadas ?? 0));
  const [estado, setEstado] = useState<Deuda["estado"]>(deuda.estado);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  async function guardar() {
    setGuardando(true);
    setError("");

    try {
      const res = await fetch(`/api/finanzas/deudas/${deuda.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          saldo_declarado: leerCasilla(formato, saldo, deuda.moneda) ?? 0,
          // Vacío es "no tiene cuota", que es distinto de cero. La ruta exige
          // monto y día juntos o ninguno de los dos, y lo dice si falta uno.
          cuota_monto: leerCasilla(formato, cuotaMonto, deuda.moneda),
          cuota_dia: cuotaDia.trim() === "" ? null : Number(cuotaDia),
          cuotas_totales: cuotasTotales.trim() === "" ? null : Number(cuotasTotales),
          cuotas_pagadas: Number(cuotasPagadas) || 0,
          estado,
        }),
      });

      const datos = await res.json().catch(() => null);
      if (!res.ok) throw new Error(delServidor(datos?.error, t("no_guardo")));

      onListo();
    } catch (err) {
      setError(err instanceof MontoIlegible ? deGuardado(err) : err instanceof Error ? err.message : t("no_guardo"));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="fila-editor">
      <div className="fila-editor-campos">
        <input
          className="neg-input neg-cantidad"
          inputMode="decimal"
          value={saldo}
          autoFocus
          placeholder={t("editar.saldo")}
          title={t("editar.saldo_ayuda")}
          onChange={(e) => setSaldo(e.target.value)}
        />
        <input
          className="neg-input neg-cantidad"
          inputMode="decimal"
          value={cuotaMonto}
          placeholder={t("editar.cuota")}
          title={t("editar.cuota_ayuda")}
          onChange={(e) => setCuotaMonto(e.target.value)}
        />
        <input
          className="neg-input neg-cantidad"
          type="number"
          min={1}
          max={31}
          value={cuotaDia}
          placeholder={t("editar.dia")}
          title={t("editar.dia_ayuda")}
          onChange={(e) => setCuotaDia(e.target.value)}
        />
        <input
          className="neg-input neg-cantidad"
          type="number"
          min={0}
          value={cuotasPagadas}
          placeholder={t("editar.pagadas")}
          title={t("editar.pagadas_ayuda")}
          onChange={(e) => setCuotasPagadas(e.target.value)}
        />
        <input
          className="neg-input neg-cantidad"
          type="number"
          min={0}
          value={cuotasTotales}
          placeholder={t("editar.de_cuantas")}
          title={t("editar.de_cuantas_ayuda")}
          onChange={(e) => setCuotasTotales(e.target.value)}
        />
        <select
          className="neg-input neg-cantidad"
          value={estado}
          aria-label={t("estado")}
          onChange={(e) => setEstado(e.target.value as Deuda["estado"])}
        >
          {ESTADOS.map((e) => (
            <option key={e} value={e}>
              {t(`estados.${e}`)}
            </option>
          ))}
        </select>
      </div>

      {error && <p className="anular-error" role="alert">{error}</p>}

      <div className="anular-acciones">
        <button type="button" className="chip active" disabled={guardando} onClick={() => void guardar()}>
          {guardando ? tc("acciones.guardando") : tc("acciones.guardar")}
        </button>
        <button type="button" className="chip" disabled={guardando} onClick={onCerrar}>
          {tc("acciones.cancelar")}
        </button>
      </div>
    </div>
  );
}
