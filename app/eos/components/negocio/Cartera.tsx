"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Clock, MessageCircle } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";
import { diaYMes } from "@/lib/eos/fecha-corta";
import { formatearMonto } from "@/lib/finanzas/formato";
import type { Tramo } from "@/lib/erp/cartera";
import { enlaceDeCobro } from "@/lib/erp/cobro-whatsapp";
import { useEscape } from "../useEscape";
import { useFormato } from "../regional/ProveedorRegional";
import { useErrores } from "../regional/useErrores";

/**
 * El estado de cuenta: quién te debe, desde cuándo, y cobrar una parte.
 *
 * ============================================================
 * LO VENCIDO VA PRIMERO Y CON NOMBRE
 * ============================================================
 *
 * Un estado de cartera que empieza por el total no sirve para actuar: el
 * número grande no dice a quién llamar. Acá arriba va lo vencido, y debajo la
 * lista de a quién, ordenada del atraso más viejo al más nuevo.
 *
 * ============================================================
 * "SIN VENCIMIENTO" NO ES "VENCIDO"
 * ============================================================
 *
 * Una venta a crédito sin plazo pactado está pendiente, pero nadie acordó una
 * fecha: no se puede afirmar que esté atrasada. Se muestra en su propio tramo
 * y no suma al vencido. Es la misma regla que aplica `lib/erp/cartera.ts`.
 */

type LineaTramo = { tramo: Tramo; total: number; documentos: number };

type MonedaCartera = {
  moneda: string;
  total: number;
  vencido: number;
  lineas: LineaTramo[];
  dias_promedio: number | null;
};

type Vencido = {
  id: string;
  fecha: string;
  vence_el: string | null;
  moneda: string;
  saldo: number;
  contacto_nombre: string | null;
  contacto_tipo?: string | null;
  contacto_telefono?: string | null;
};

type Respuesta = {
  tipo: "cobrar" | "pagar";
  hoy: string;
  monedas: MonedaCartera[];
  vencidos: Vencido[];
};

type Fallo = "sin_modulo" | "no_leyo";

/**
 * El selector vive afuera y la lista adentro, con `key={tipo}`.
 *
 * Así, cambiar de "me deben" a "debo" REMONTA la lista: el estado arranca en
 * "cargando" sin que el efecto tenga que resetearlo con un setState síncrono,
 * que dispara renders en cascada y que el lint del proyecto marca como error.
 */
export default function Cartera({
  tipo: fijo,
  onCambio,
}: {
  /**
   * Un solo lado, sin el selector. Negocio muestra "Por cobrar" dentro de
   * Vender y "Por pagar" dentro de Comprar, cada mitad donde se la busca.
   * Sin esto, la cartera completa con sus dos chips, como antes.
   */
  tipo?: "cobrar" | "pagar";
  onCambio?: () => void;
}) {
  const t = useTranslations("negocio.cartera");
  const [tipo, setTipo] = useState<"cobrar" | "pagar">("cobrar");

  if (fijo) {
    return (
      <div className="neg-cartera">
        <Lista key={fijo} tipo={fijo} onCambio={onCambio} />
      </div>
    );
  }

  return (
    <div className="neg-cartera">
      <div className="chip-row">
        <button
          type="button"
          className={`chip ${tipo === "cobrar" ? "active" : ""}`}
          onClick={() => setTipo("cobrar")}
        >
          {t("me_deben")}
        </button>
        <button
          type="button"
          className={`chip ${tipo === "pagar" ? "active" : ""}`}
          onClick={() => setTipo("pagar")}
        >
          {t("debo")}
        </button>
      </div>

      <Lista key={tipo} tipo={tipo} onCambio={onCambio} />
    </div>
  );
}

function Lista({ tipo, onCambio }: { tipo: "cobrar" | "pagar"; onCambio?: () => void }) {
  const t = useTranslations("negocio.cartera");
  const tn = useTranslations("negocio");
  const tc = useTranslations("common.acciones");
  const idioma = useLocale();
  const formato = useFormato();
  const { dinero } = formato;
  const { delServidor } = useErrores();
  const [datos, setDatos] = useState<Respuesta | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<Fallo | null>(null);

  // El documento sobre el que se está cargando un cobro, y su monto.
  const [cobrando, setCobrando] = useState<string | null>(null);

  // Escape cierra lo que se abrió en el lugar del botón: con teclado,
  // llegar hasta "Cancelar" son varios Tab en una dirección que la
  // persona no puede prever. Ver `useEscape`.
  useEscape(cobrando !== null, () => setCobrando(null));
  const [monto, setMonto] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [avisoCobro, setAvisoCobro] = useState("");

  /*
   * El fetch vive FUERA del componente (`traer`) y acá solo se aplica su
   * resultado.
   *
   * No es estilo: el lint del proyecto marca como error cualquier `setState`
   * síncrono adentro de un efecto, y atraviesa los `useCallback` para
   * encontrarlo. Con la búsqueda afuera, el efecto no toca el estado hasta
   * después del primer `await`, que es justo lo que la regla pide.
   */
  const aplicar = (res: Awaited<ReturnType<typeof traer>>) => {
    if ("error" in res) setError(res.error);
    else setDatos(res);
    setCargando(false);
  };

  useEffect(() => {
    let vivo = true;
    (async () => {
      const res = await traer(tipo);
      if (vivo) aplicar(res);
    })();
    return () => {
      vivo = false;
    };
  }, [tipo]);

  async function cargar() {
    aplicar(await traer(tipo));
  }

  async function registrar(documento: Vencido) {
    const valor = formato.leerDinero(monto, documento.moneda);

    if (valor === null || valor <= 0) {
      setAvisoCobro(t("falta_monto"));
      return;
    }
    if (valor > documento.saldo) {
      // Se avisa acá además de en la base: llegar hasta el servidor para que
      // rebote un monto que ya se sabe imposible es hacerle perder tiempo.
      setAvisoCobro(t("supera_saldo", { monto: dinero(documento.saldo, documento.moneda) }));
      return;
    }

    setGuardando(true);
    setAvisoCobro("");
    try {
      const r = await fetch("/api/erp/cobranzas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          [tipo === "cobrar" ? "venta_id" : "compra_id"]: documento.id,
          monto: valor,
        }),
      });

      const cuerpo = await r.json();
      if (!r.ok) {
        setAvisoCobro(delServidor(cuerpo?.error, t("no_registro")));
        return;
      }

      setCobrando(null);
      setMonto("");
      await cargar();
      // El cobro creó un movimiento financiero: lo que muestra el resto de la
      // pantalla (ventas, saldos) cambió y hay que recargarlo.
      onCambio?.();
    } catch {
      setAvisoCobro(t("no_registro"));
    } finally {
      setGuardando(false);
    }
  }

  if (cargando && !datos) return <p className="neg-loading" role="status">{t("cargando")}</p>;
  if (error) return <p className="neg-load-error" role="alert">{t(error)}</p>;
  if (!datos) return null;

  const sinNada = datos.monedas.length === 0;

  return (
    <>
      {sinNada ? (
        <p className="neg-empty-state">
          {t("nada", { tipo })}
        </p>
      ) : (
        datos.monedas.map((m) => (
          <div key={m.moneda} className="card" style={{ marginBottom: 16 }}>
            <div className="card-title">
              {t("en_moneda", { tipo, moneda: m.moneda })}
            </div>

            <div className="neg-metricas">
              <div className="neg-metrica">
                <span>{t("total")}</span>
                <strong>{dinero(m.total, m.moneda)}</strong>
              </div>
              <div className={`neg-metrica${m.vencido > 0 ? " is-danger" : ""}`}>
                <span>{t("vencido")}</span>
                <strong>{dinero(m.vencido, m.moneda)}</strong>
              </div>
              <div className="neg-metrica">
                <span>{t("promedio", { tipo })}</span>
                <strong>
                  {m.dias_promedio === null ? "—" : tn("comun.dias", { dias: m.dias_promedio })}
                </strong>
                {m.dias_promedio === null && (
                  <small className="neg-metrica-nota">
                    {t("sin_promedio", { tipo })}
                  </small>
                )}
              </div>
            </div>

            <div className="cartera-tramos">
              {m.lineas.map((l) => (
                <div
                  key={l.tramo}
                  className={`cartera-tramo${
                    l.tramo !== "corriente" && l.tramo !== "sin-vencimiento" ? " is-vencido" : ""
                  }`}
                >
                  <span className="cartera-tramo-nombre">{t(`tramos.${l.tramo}`)}</span>
                  <span className="cartera-tramo-monto">{dinero(l.total, m.moneda)}</span>
                  <span className="cartera-tramo-cuenta">
                    {tn("comun.documentos", { cantidad: l.documentos })}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))
      )}

      {datos.vencidos.length > 0 && (
        <div className="card">
          <div className="card-title">
            <AlertTriangle size={15} /> {t("primero", { tipo })}
          </div>
          <div className="card-sub">{t("orden")}</div>

          <div className="neg-lista">
            {datos.vencidos.map((d) => (
              <div key={d.id} className="neg-fila">
                <div className="neg-fila-texto">
                  <strong>{d.contacto_nombre ?? tn("comun.consumidor")}</strong>
                  <small>
                    <Clock size={11} /> {" "}
                    {t("vencio_del", { vence: diaYMes(d.vence_el as string, idioma), fecha: diaYMes(d.fecha, idioma) })}
                  </small>
                </div>

                <div className="neg-fila-monto">{dinero(d.saldo, d.moneda)}</div>

                {cobrando === d.id ? (
                  <div className="cartera-cobro">
                    <input
                      className="neg-input neg-cantidad"
                      inputMode="decimal"
                      autoFocus
                      placeholder={formato.paraEditar(d.saldo, d.moneda)}
                      value={monto}
                      onChange={(e) => setMonto(e.target.value)}
                      aria-label={t("monto")}
                    />
                    <button
                      type="button"
                      className="reco-btn"
                      disabled={guardando}
                      onClick={() => void registrar(d)}
                    >
                      {guardando ? tn("comun.registrando") : t("registrar")}
                    </button>
                    {/* `chip` y no `ghost-btn`: es la convención que ya usan
                        Compras y Confirmar para cancelar. Con ghost-btn el
                        borde azul hacía que "Cancelar" resaltara MÁS que
                        "Registrar", que es la acción principal. */}
                    <button
                      type="button"
                      className="chip"
                      disabled={guardando}
                      onClick={() => {
                        setCobrando(null);
                        setAvisoCobro("");
                      }}
                    >
                      {tc("cancelar")}
                    </button>
                    {avisoCobro && <small className="neg-error" role="alert">{avisoCobro}</small>}
                  </div>
                ) : (
                  <>
                  {/*
                    Cobrar en el momento: abre WhatsApp con el recordatorio escrito
                    (con el SALDO, no el total). Solo si hay un celular paraguayo
                    cargado; si no, no aparece y no se adivina un número.
                  */}
                  {tipo === "cobrar" &&
                    (() => {
                      const enlace = enlaceDeCobro(
                        { nombre: d.contacto_nombre ?? "", tipo: d.contacto_tipo, monto: d.saldo, dias: 0, telefono: d.contacto_telefono ?? null },
                        d.moneda,
                        // El mensaje le llega al cliente, no a quien usa la app: va siempre en español.
                        formatearMonto,
                      );
                      return enlace && d.contacto_nombre ? (
                        <a className="chip" href={enlace} target="_blank" rel="noopener noreferrer">
                          <MessageCircle size={12} /> {t("whatsapp")}
                        </a>
                      ) : null;
                    })()}
                  <button
                    type="button"
                    className="chip"
                    onClick={() => {
                      setCobrando(d.id);
                      // Se propone el saldo completo, que es el caso normal.
                      // Quien cobra una parte lo cambia; quien cobra todo no
                      // tiene que tipear un número que el sistema ya sabe.
                      setMonto(formato.paraEditar(d.saldo, d.moneda));
                      setAvisoCobro("");
                    }}
                  >
                    {t("registrar_tipo", { tipo })}
                  </button>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

/**
 * La búsqueda, fuera del componente y sin tocar estado.
 *
 * Devuelve los datos o qué falló; quien llama decide qué hacer con
 * eso. Separarlo es lo que permite que el efecto no llame a `setState` antes
 * de su primer `await`.
 */
async function traer(tipo: "cobrar" | "pagar"): Promise<Respuesta | { error: Fallo }> {
  try {
    const r = await fetch(`/api/erp/cartera?tipo=${tipo}`, { cache: "no-store" });
    if (r.status === 403) return { error: "sin_modulo" };
    if (!r.ok) return { error: "no_leyo" };
    return (await r.json()) as Respuesta;
  } catch {
    return { error: "no_leyo" };
  }
}
