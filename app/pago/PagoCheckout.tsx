"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "use-intl";
import {
  ArrowLeft,
  Building2,
  Check,
  Clipboard,
  CreditCard,
  Headphones,
  Landmark,
  ListChecks,
  Loader2,
  Mail,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { CUENTA } from "@/lib/pagos/cuenta";
import { planPorCodigo, type Plan as PlanCerrado } from "@/lib/modulos/planes";
import { useFormato } from "@/app/eos/components/regional/ProveedorRegional";
import { dichoDe, useErrores, type Dicho } from "@/app/eos/components/regional/useErrores";
import type { Textos } from "@/lib/regional/textos";
import { formatoUsd, precioUsdCentavos } from "@/lib/suscripciones/precios-usd";
import CodigoReferido, { useCodigoReferido } from "./CodigoReferido";

type PlanPago = {
  codigo: string;
  nombre: string | null;
  descripcion: string | null;
  precio_mensual_pyg: number | null;
  precio_anual_pyg: number | null;
};

type DatosComprador = {
  nombre: string;
  email: string;
  telefono: string;
  documento: string;
  ruc: string;
  razon_social: string;
};

type ArmadoPago = {
  id: string;
  modulos: string[];
  periodicidad: "mensual" | "anual";
  monto: number;
  /** El plan comprado (v263), o null en un armado anterior módulo por módulo. */
  paquete: string | null;
};

type PedidoCreado = {
  solicitud_id: string;
  referencia: string;
  monto: number;
};

const PLANES_PAGOS = new Set(["personal", "pro", "business"]);

const PASOS = ["datos", "transferencia", "comprobante"] as const;

type ClaveDeError = keyof Textos["pago"]["checkout"]["errores"];

/** Por qué no se pudo abrir el pago: la clave de lo que se le dice a la persona. */
class PagoNoDisponible extends Error {
  readonly clave: ClaveDeError;
  constructor(clave: ClaveDeError) {
    super(clave);
    this.clave = clave;
  }
}

const negrita = (texto: React.ReactNode) => <strong>{texto}</strong>;

export default function PagoCheckout() {
  const t = useTranslations("pago.checkout");
  const formato = useFormato();
  const errores = useErrores();
  const decir = (e: Dicho<ClaveDeError>) => errores.delServidor(e.delServidor, t(`errores.${e.clave}`));
  const router = useRouter();
  const searchParams = useSearchParams();
  const supabase = useMemo(() => createClient(), []);

  const planCodigo = (searchParams.get("plan") || "").trim().toLowerCase();

  /*
   * El otro camino que llega acá: un EOS armado a medida.
   *
   * Cuando viene `?armado=`, el precio NO sale de un plan sino de lo que el
   * usuario eligió función por función, ya calculado y congelado por la base
   * (`eos_planes_armados`). La pantalla es la misma —los datos del comprador,
   * la cuenta destino, el comprobante— porque lo único distinto es de dónde
   * sale la cifra.
   */
  const armadoId = (searchParams.get("armado") || "").trim();

  const periodicidadPedida =
    searchParams.get("periodicidad") === "anual" ? "anual" : "mensual";

  const [plan, setPlan] = useState<PlanPago | null>(null);
  const [armado, setArmado] = useState<ArmadoPago | null>(null);

  // La periodicidad que vale: la del armado cuando hay uno, porque ahí ya quedó
  // congelada junto con el precio, y la de la URL cuando se compra un plan.
  const periodicidad = armado?.periodicidad ?? periodicidadPedida;
  const [cargando, setCargando] = useState(true);
  const [procesando, setProcesando] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  /** No se pudo abrir el pago: se muestra en lugar del formulario. */
  const [errorAlAbrir, setErrorAlAbrir] = useState<ClaveDeError | null>(null);
  const [error, setError] = useState<Dicho<ClaveDeError> | null>(null);
  const [pedido, setPedido] = useState<PedidoCreado | null>(null);
  const [comprobante, setComprobante] = useState<File | null>(null);
  const [copiado, setCopiado] = useState("");
  const referido = useCodigoReferido(!cargando && !errorAlAbrir);

  /*
   * Pago con tarjeta, Apple Pay o Google Pay, con Polar (v270). Se renueva
   * solo y no necesita que nadie apruebe un comprobante. Solo para los planes
   * cerrados, y solo si el servidor dice que está listo (token y producto
   * anotado); si no, queda la transferencia de siempre.
   */
  const paqueteElegido = armado?.paquete ?? null;
  const [polarHabilitado, setPolarHabilitado] = useState(false);
  const [abriendoPolar, setAbriendoPolar] = useState(false);
  const [errorPolar, setErrorPolar] = useState<Dicho<ClaveDeError> | null>(null);

  useEffect(() => {
    if (!paqueteElegido) return;
    let activo = true;
    fetch(
      `/api/suscripciones/polar/checkout?plan=${encodeURIComponent(paqueteElegido)}&periodicidad=${periodicidad}`,
      { cache: "no-store" },
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((r) => {
        if (activo) setPolarHabilitado(Boolean(r?.habilitado));
      })
      .catch(() => {});
    return () => {
      activo = false;
    };
  }, [paqueteElegido, periodicidad]);

  async function pagarConPolar() {
    if (!paqueteElegido) return;
    setAbriendoPolar(true);
    setErrorPolar(null);
    if (!(await referido.antesDePagar())) {
      setAbriendoPolar(false);
      return;
    }
    try {
      const r = await fetch("/api/suscripciones/polar/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan: paqueteElegido, periodicidad }),
      });
      const datos = await r.json().catch(() => null);
      if (!r.ok || !datos?.url) throw new Error(datos?.error ?? "");
      window.location.href = datos.url;
    } catch (err) {
      setErrorPolar(dichoDe("no_abrio", err));
      setAbriendoPolar(false);
    }
  }

  const usdCentavos = paqueteElegido ? precioUsdCentavos(paqueteElegido, periodicidad) : null;
  const ofrecerPolar = Boolean(paqueteElegido) && polarHabilitado;

  const [comprador, setComprador] = useState<DatosComprador>({
    nombre: "",
    email: "",
    telefono: "",
    documento: "",
    ruc: "",
    razon_social: "",
  });

  useEffect(() => {
    let activo = true;

    async function cargarCheckout() {
      setCargando(true);
      setErrorAlAbrir(null);

      try {
        if (!armadoId && !PLANES_PAGOS.has(planCodigo)) {
          throw new PagoNoDisponible("plan_no_valido");
        }

        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser();

        if (userError || !user) {
          const destino = armadoId
            ? `/pago?armado=${encodeURIComponent(armadoId)}`
            : `/pago?plan=${encodeURIComponent(planCodigo)}&periodicidad=${periodicidadPedida}`;

          router.replace(`/login?redirect=${encodeURIComponent(destino)}`);
          return;
        }

        if (activo) {
          setComprador((actual) => ({
            ...actual,
            nombre:
              user.user_metadata?.nombre ||
              user.user_metadata?.name ||
              actual.nombre,
            email: user.email || actual.email,
            telefono:
              user.user_metadata?.telefono ||
              user.user_metadata?.phone ||
              actual.telefono,
          }));
        }

        if (armadoId) {
          // La política de RLS solo deja leer los armados propios, así que un
          // id ajeno pegado en la URL no devuelve nada en vez de devolver el
           // precio de otro.
          const { data: armadoData, error: armadoError } = await supabase
            .from("eos_planes_armados")
            .select("id,modulos,periodicidad,monto,estado,paquete")
            .eq("id", armadoId)
            .maybeSingle();

          if (armadoError || !armadoData) {
            throw new PagoNoDisponible("armado_no_encontrado");
          }

          if (activo) setArmado(armadoData as unknown as ArmadoPago);
          return;
        }

        const { data: planData, error: planError } = await supabase
          .from("planes")
          .select(
            "codigo,nombre,descripcion,precio_mensual_pyg,precio_anual_pyg",
          )
          .eq("codigo", planCodigo)
          .eq("activo", true)
          .eq("es_publico", true)
          .maybeSingle();

        if (planError || !planData) {
          throw new PagoNoDisponible("plan_no_cargo");
        }

        if (activo) setPlan(planData as PlanPago);
      } catch (err) {
        if (activo) {
          setErrorAlAbrir(err instanceof PagoNoDisponible ? err.clave : "no_preparo");
        }
      } finally {
        if (activo) setCargando(false);
      }
    }

    cargarCheckout();

    return () => {
      activo = false;
    };
  }, [armadoId, periodicidadPedida, planCodigo, router, supabase]);

  function actualizarCampo(campo: keyof DatosComprador, valor: string) {
    setComprador((actual) => ({ ...actual, [campo]: valor }));
  }

  async function crearPedido(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProcesando(true);
    setError(null);

    if (!(await referido.antesDePagar())) {
      setProcesando(false);
      return;
    }

    try {
      const respuesta = await fetch("/api/pagos/crear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(armadoId
            ? { armado_id: armadoId }
            : { plan: planCodigo, periodicidad: periodicidadPedida }),
          ...comprador,
        }),
      });

      const resultado = await respuesta.json().catch(() => null);

      if (!respuesta.ok) {
        throw new Error(resultado?.error ?? "");
      }

      setPedido({
        solicitud_id: resultado.solicitud_id,
        referencia: resultado.referencia,
        monto: resultado.monto,
      });
    } catch (err) {
      setError(dichoDe("no_creo", err));
    } finally {
      setProcesando(false);
    }
  }

  async function subirComprobante() {
    if (!pedido || !comprobante) {
      setError({ clave: "falta_comprobante" });
      return;
    }

    setSubiendo(true);
    setError(null);

    try {
      const formData = new FormData();
      formData.set("solicitud_id", pedido.solicitud_id);
      formData.set("comprobante", comprobante);

      const respuesta = await fetch("/api/pagos/comprobante", {
        method: "POST",
        body: formData,
      });

      const resultado = await respuesta.json().catch(() => null);

      if (!respuesta.ok) {
        throw new Error(resultado?.error ?? "");
      }

      router.push(
        `/pago/resultado?solicitud=${encodeURIComponent(pedido.solicitud_id)}`,
      );
    } catch (err) {
      setError(dichoDe("no_subio", err));
    } finally {
      setSubiendo(false);
    }
  }

  async function copiar(texto: string, etiqueta: string) {
    await navigator.clipboard.writeText(texto);
    setCopiado(etiqueta);
    window.setTimeout(() => setCopiado(""), 1600);
  }

  async function copiarTodosLosDatos() {
    if (!pedido) return;

    const datos = [
      `${t("banco.banco")}: ${CUENTA.banco}`,
      `${t("banco.titular")}: ${CUENTA.titular}`,
      `${t("banco.numero")}: ${CUENTA.numero}`,
      `${t("banco.ruc")}: ${CUENTA.ruc}`,
      `${t("banco.moneda")}: ${t("banco.guaranies")}`,
      `${t("banco.monto")}: ${montoFormateado}`,
      `${t("banco.referencia")}: ${pedido.referencia}`,
    ].join("\n");

    await copiar(datos, t("todo"));
  }

  const monto = armado
    ? armado.monto
    : periodicidad === "anual"
      ? plan?.precio_anual_pyg
      : plan?.precio_mensual_pyg;

  const montoReal = pedido?.monto ?? monto ?? 0;
  const montoFormateado = `Gs. ${formato.numero(montoReal, 0)}`;

  return (
    <main className="payment-page">
      <div className="payment-container">
        <header className="payment-topbar">
          <button
            type="button"
            className="back-button"
            onClick={() => router.push("/planes")}
          >
            <ArrowLeft size={17} />
            {t("volver")}
          </button>

          <div className="brand-lockup">
            <span>TRANSTECH</span>
            <strong>EOS</strong>
          </div>

          <div className="secure-label">
            <ShieldCheck size={16} />
            {t("seguro")}
          </div>
        </header>

        {cargando ? (
          <section className="state-card">
            <Loader2 className="spin" size={27} />
            <strong>{t("preparando")}</strong>
          </section>
        ) : errorAlAbrir ? (
          <section className="state-card">
            <strong>{t("no_abrio")}</strong>
            <p>{t(`errores.${errorAlAbrir}`)}</p>
          </section>
        ) : !pedido ? (
          <section className="payment-layout">
            <article className="buyer-card">
              <ol className="eos-pasos" aria-label={t("pasos")}>
                {PASOS.map((paso, i) => (
                  <li
                    key={paso}
                    className={`eos-paso ${i + 1 < 1 ? "es-hecho" : i + 1 === 1 ? "es-actual" : ""}`}
                    aria-current={i + 1 === 1 ? "step" : undefined}
                  >
                    <span className="eos-paso-num">{i + 1 < 1 ? <Check size={13} /> : i + 1}</span>
                    {t(`paso.${paso}`)}
                  </li>
                ))}
              </ol>

              <CodigoReferido referido={referido} />

              {ofrecerPolar && (
                <div className="eos-polar">
                  <div className="eos-cuenta-previa-titulo">
                    <CreditCard size={18} />
                    {t("tarjeta")}
                  </div>
                  <p>
                    {t("tarjeta_texto", { periodo: periodicidad })}
                    {usdCentavos !== null && (
                      <>
                        {" "}
                        {t.rich("en_dolares", { monto: formatoUsd(usdCentavos), periodo: periodicidad, b: negrita })}
                      </>
                    )}
                  </p>
                  {errorPolar && <p role="alert" className="payment-error">{decir(errorPolar)}</p>}
                  <button type="button" className="eos-polar-boton" onClick={pagarConPolar} disabled={abriendoPolar}>
                    {abriendoPolar ? <Loader2 className="spin" size={18} /> : <CreditCard size={18} />}
                    {abriendoPolar ? t("abriendo") : t("pagar_tarjeta")}
                  </button>
                  <p className="eos-polar-nota">
                    {t("polar")}
                  </p>
                </div>
              )}

              <span className="eyebrow">
                {ofrecerPolar ? t("o_transferencia") : t("por_transferencia")}
              </span>
              <h1>{t("titulo")}</h1>
              <p className="intro">
                {t.rich("texto", { con_tarjeta: ofrecerPolar ? "si" : "no", monto: montoFormateado, b: negrita })}
              </p>

              {/*
                La cuenta va a la vista desde el primer paso. Antes recién aparecía
                después del formulario, y quien llegaba acá no veía por ningún lado
                CÓMO se pagaba: parecía que faltaba el botón de la tarjeta.
              */}
              <div className="eos-cuenta-previa">
                <div className="eos-cuenta-previa-titulo">
                  <Landmark size={18} />
                  {t("vas_a")}
                </div>
                <dl>
                  <div><dt>{t("banco.banco")}</dt><dd>{CUENTA.banco}</dd></div>
                  <div><dt>{t("banco.titular")}</dt><dd>{CUENTA.titular}</dd></div>
                  <div><dt>{t("banco.cuenta")}</dt><dd>{CUENTA.numero}</dd></div>
                  <div><dt>{t("banco.ruc")}</dt><dd>{CUENTA.ruc}</dd></div>
                </dl>
                <p>
                  {t("paso_siguiente")}
                </p>
              </div>

              <form onSubmit={crearPedido}>
                <div className="fields-grid">
                  <label>
                    <span>{t("campos.nombre")} *</span>
                    <input
                      required
                      maxLength={120}
                      autoComplete="name"
                      value={comprador.nombre}
                      onChange={(e) => actualizarCampo("nombre", e.target.value)}
                    />
                  </label>

                  <label>
                    <span>{t("campos.correo")} *</span>
                    <input
                      required
                      readOnly
                      type="email"
                      value={comprador.email}
                    />
                  </label>

                  <label>
                    <span>{t("campos.telefono")} *</span>
                    <input
                      required
                      maxLength={40}
                      placeholder="0981 000 000"
                      value={comprador.telefono}
                      onChange={(e) =>
                        actualizarCampo("telefono", e.target.value)
                      }
                    />
                  </label>

                  <label>
                    <span>{t("campos.documento")} *</span>
                    <input
                      required
                      maxLength={40}
                      inputMode="numeric"
                      value={comprador.documento}
                      onChange={(e) =>
                        actualizarCampo("documento", e.target.value)
                      }
                    />
                  </label>

                  <label>
                    <span>{t("campos.ruc")}</span>
                    <input
                      maxLength={40}
                      placeholder={t("campos.opcional")}
                      value={comprador.ruc}
                      onChange={(e) => actualizarCampo("ruc", e.target.value)}
                    />
                  </label>

                  <label>
                    <span>{t("campos.razon_social")}</span>
                    <input
                      maxLength={160}
                      placeholder={t("campos.opcional")}
                      value={comprador.razon_social}
                      onChange={(e) =>
                        actualizarCampo("razon_social", e.target.value)
                      }
                    />
                  </label>
                </div>

                {error && <p role="alert" className="payment-error">{decir(error)}</p>}

                <button
                  type="submit"
                  className="pay-button"
                  disabled={procesando}
                >
                  {procesando ? (
                    <>
                      <Loader2 className="spin" size={18} />
                      {t("generando")}
                    </>
                  ) : (
                    <>
                      <Building2 size={18} />
                      {t("ver_datos")}
                    </>
                  )}
                </button>
              </form>
            </article>

            <Resumen
              plan={plan}
              planCodigo={planCodigo}
              periodicidad={periodicidad}
              montoFormateado={montoFormateado}
              modulos={armado?.modulos ?? null}
              paquete={planPorCodigo(armado?.paquete)}
            />
          </section>
        ) : (
          <section className="transfer-layout">
            <article className="transfer-card">
              <ol className="eos-pasos" aria-label={t("pasos")}>
                {PASOS.map((paso, i) => (
                  <li
                    key={paso}
                    className={`eos-paso ${i + 1 < (comprobante ? 3 : 2) ? "es-hecho" : i + 1 === (comprobante ? 3 : 2) ? "es-actual" : ""}`}
                    aria-current={i + 1 === (comprobante ? 3 : 2) ? "step" : undefined}
                  >
                    <span className="eos-paso-num">{i + 1 < (comprobante ? 3 : 2) ? <Check size={13} /> : i + 1}</span>
                    {t(`paso.${paso}`)}
                  </li>
                ))}
              </ol>

              <span className="eyebrow">{t("por_transferencia")}</span>
              <h1>{t("realiza")}</h1>
              <p className="intro">
                {t.rich("realiza_texto", { monto: montoFormateado, b: negrita })}
              </p>

              <div className="reference">
                <span>{t("referencia")}</span>
                <strong>{pedido.referencia}</strong>
              </div>

              <div className="bank-grid">
                <div className="instructions-box">
                  <div className="instructions-icon">
                    <ListChecks size={24} />
                  </div>

                  <div>
                    <span className="instructions-label">
                      {t("instrucciones")}
                    </span>

                    <h2>{t("como")}</h2>
                  </div>

                  <ol>
                    <li>{t("instruccion.abri")}</li>
                    <li>
                      {t.rich("instruccion.transferi", { monto: montoFormateado, b: negrita })}
                    </li>
                    <li>
                      {t("instruccion.usa", { titular: CUENTA.titular })}
                    </li>
                    <li>
                      {t("instruccion.subi")}
                    </li>
                  </ol>

                  <button
                    type="button"
                    className="copy-all-button"
                    onClick={copiarTodosLosDatos}
                  >
                    <Clipboard size={16} />
                    {t("copiar_todo")}
                  </button>
                </div>

                <div className="bank-data">
                  <Dato
                    titulo={t("banco.banco")}
                    valor={CUENTA.banco}
                    onCopiar={() => copiar(CUENTA.banco, t("banco.banco"))}
                  />
                  <Dato
                    titulo={t("banco.titular")}
                    valor={CUENTA.titular}
                    onCopiar={() => copiar(CUENTA.titular, t("banco.titular"))}
                  />
                  <Dato
                    titulo={t("banco.numero")}
                    valor={CUENTA.numero}
                    onCopiar={() => copiar(CUENTA.numero, t("banco.cuenta"))}
                  />
                  <Dato
                    titulo={t("banco.ruc")}
                    valor={CUENTA.ruc}
                    onCopiar={() => copiar(CUENTA.ruc, t("banco.ruc"))}
                  />
                  <Dato titulo={t("banco.moneda")} valor={t("banco.guaranies")} />
                </div>
              </div>

              {copiado && (
                <p className="copied">{t("copiado", { que: copiado })}</p>
              )}

              <div className="upload-box">
                <Upload size={24} />
                <div>
                  <strong>{t("subi")}</strong>
                  <span>{t("formatos")}</span>
                </div>

                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={(e) => setComprobante(e.target.files?.[0] || null)}
                />
              </div>

              {comprobante && (
                <p className="selected-file eos-aparece">
                  <Check size={14} style={{ verticalAlign: -2, marginRight: 4 }} />
                  {t.rich("listo", { archivo: comprobante.name, b: negrita })}
                </p>
              )}

              {error && <p role="alert" className="payment-error">{decir(error)}</p>}

              <button
                type="button"
                className="pay-button"
                disabled={subiendo || !comprobante}
                onClick={subirComprobante}
              >
                {subiendo ? (
                  <>
                    <Loader2 className="spin" size={18} />
                    {t("enviando")}
                  </>
                ) : (
                  <>
                    <Check size={18} />
                    {t("enviar")}
                  </>
                )}
              </button>

              <p className="security-note">
                {t.rich("funciona", {
                  b: negrita,
                  terminos: (texto) => <a href="/terminos#reembolsos">{texto}</a>,
                })}
              </p>

              <p className="security-note">
                {t("se_activa")}
              </p>

              <div className="support-box">
                <div className="support-icon">
                  <Headphones size={22} />
                </div>

                <div className="support-copy">
                  <strong>{t("ayuda")}</strong>
                  <span>{t("ayuda_texto")}</span>
                </div>

                <a
                  className="support-email"
                  href="mailto:soporte@transtech.com.py?subject=Ayuda con pago de TransTech EOS"
                >
                  <span className="support-email-icon">
                    <Mail size={18} />
                  </span>

                  <span>
                    <strong>soporte@transtech.com.py</strong>
                    <small>
                      {t("ayuda_plazo")}
                    </small>
                  </span>
                </a>
              </div>
            </article>
          </section>
        )}
      </div>

      <style>{`
        .eos-pasos { display: flex; gap: 8px; margin: 0 0 22px; padding: 0; list-style: none; flex-wrap: wrap; }
        .eos-paso { display: inline-flex; align-items: center; gap: 8px; padding: 7px 12px 7px 7px; border-radius: 999px;
          border: 1px solid #dbe5f2; background: #f8fafc; color: #64748b; font-size: 12px; font-weight: 700;
          transition: background .25s, color .25s, border-color .25s; }
        .eos-paso-num { display: grid; place-items: center; width: 22px; height: 22px; border-radius: 50%;
          background: #e2e8f0; color: #475569; font-size: 11px; }
        .eos-paso.es-actual { border-color: #2563eb; background: #eff6ff; color: #1d4ed8; }
        .eos-paso.es-actual .eos-paso-num { background: #2563eb; color: #fff; animation: eos-latido 1.8s ease-in-out infinite; }
        .eos-paso.es-hecho { border-color: #bbf7d0; background: #f0fdf4; color: #15803d; }
        .eos-paso.es-hecho .eos-paso-num { background: #16a34a; color: #fff; }
        .eos-cuenta-previa { margin: 20px 0 24px; padding: 16px 18px; border: 1px solid #bfdbfe; border-radius: 16px;
          background: linear-gradient(180deg, #f8fbff 0%, #eff6ff 100%); animation: eos-sube .45s ease-out both; }
        .eos-cuenta-previa-titulo { display: flex; align-items: center; gap: 8px; color: #1d4ed8; font-size: 12px;
          font-weight: 800; letter-spacing: .04em; text-transform: uppercase; }
        .eos-cuenta-previa dl { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 18px; margin: 12px 0 0; }
        .eos-cuenta-previa dt { color: #64748b; font-size: 11px; font-weight: 700; }
        .eos-cuenta-previa dd { margin: 2px 0 0; color: #0f172a; font-size: 14px; font-weight: 700; overflow-wrap: anywhere; }
        .eos-cuenta-previa p { margin: 12px 0 0; color: #64748b; font-size: 12px; line-height: 1.5; }
        .eos-polar { margin: 0 0 26px; padding: 18px; border: 1px solid #2563eb; border-radius: 18px;
          background: linear-gradient(180deg, #ffffff 0%, #eff6ff 100%); animation: eos-sube .45s ease-out both; }
        .eos-polar p { margin: 10px 0 0; color: #334155; font-size: 14px; line-height: 1.55; }
        .eos-polar .eos-polar-nota { color: #64748b; font-size: 12px; }
        .eos-polar-boton { display: inline-flex; align-items: center; justify-content: center; gap: 8px; width: 100%;
          min-height: 50px; margin-top: 14px; border: 0; border-radius: 14px; background: #2563eb; color: #fff;
          font-size: 15px; font-weight: 800; cursor: pointer; }
        .eos-polar-boton:disabled { opacity: .7; cursor: wait; }
        .eos-polar-boton .spin { animation: eos-giro .8s linear infinite; }
        @keyframes eos-giro { to { transform: rotate(360deg); } }
        .eos-referido { margin: 0 0 22px; padding: 14px 16px; border: 1px solid #dbe5f2; border-radius: 14px; background: #f8fafc; }
        .eos-referido summary { color: #1d4ed8; font-size: 14px; font-weight: 700; cursor: pointer; }
        .eos-referido label { display: block; margin: 14px 0 6px; color: #334155; font-size: 13px; font-weight: 700; }
        .eos-referido-fila { display: flex; gap: 8px; }
        .eos-referido input { flex: 1; width: 0; min-width: 0; min-height: 48px; box-sizing: border-box; padding: 0 13px;
          border: 1px solid #dbe5f2; border-radius: 13px; background: #fff; color: #071226; font-size: 16px; }
        .eos-referido button { display: inline-flex; align-items: center; justify-content: center; min-width: 88px; min-height: 48px;
          padding: 0 16px; border: 1px solid #2563eb; border-radius: 13px; background: #fff; color: #1d4ed8; font-size: 14px;
          font-weight: 800; cursor: pointer; }
        .eos-referido button:disabled { opacity: .55; cursor: not-allowed; }
        .eos-referido button .spin { animation: eos-giro .8s linear infinite; }
        .eos-referido p { margin: 10px 0 0; color: #b91c1c; font-size: 13px; line-height: 1.5; }
        .eos-referido-listo { display: flex; align-items: center; gap: 8px; margin: 0 0 22px; padding: 12px 16px;
          border: 1px solid #bbf7d0; border-radius: 14px; background: #f0fdf4; color: #15803d; font-size: 14px; font-weight: 700; }
        .eos-aparece { animation: eos-sube .35s ease-out both; }
        @keyframes eos-sube { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
        @keyframes eos-latido { 0%, 100% { box-shadow: 0 0 0 0 rgba(37, 99, 235, .45); } 50% { box-shadow: 0 0 0 7px rgba(37, 99, 235, 0); } }
        @media (max-width: 520px) { .eos-cuenta-previa dl { grid-template-columns: 1fr; } }
        @media (prefers-reduced-motion: reduce) {
          .eos-cuenta-previa, .eos-aparece, .eos-paso.es-actual .eos-paso-num { animation: none; }
        }
      `}</style>

      <style jsx>{`
        .payment-page {
          min-height: 100vh;
          padding: 26px 28px 70px;
          background:
            radial-gradient(circle at 88% 12%, rgba(37, 99, 235, 0.12), transparent 28%),
            linear-gradient(180deg, #ffffff 0%, #f5f9ff 52%, #edf4ff 100%);
          color: #071226;
          font-family: Inter, Arial, Helvetica, sans-serif;
        }

        .payment-container {
          width: 100%;
          max-width: 1160px;
          margin: 0 auto;
        }

        .payment-topbar {
          display: grid;
          grid-template-columns: 1fr auto 1fr;
          align-items: center;
          gap: 20px;
        }

        .back-button {
          width: fit-content;
          min-height: 43px;
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 0 15px;
          border: 1px solid #dbe5f2;
          border-radius: 999px;
          background: white;
          color: #334155;
          font-weight: 850;
          cursor: pointer;
        }

        .brand-lockup {
          display: grid;
          text-align: center;
        }

        .brand-lockup span,
        .eyebrow {
          color: #2563eb;
          font-size: 9px;
          font-weight: 950;
          letter-spacing: 0.18em;
        }

        .brand-lockup strong {
          font-size: 24px;
          font-weight: 950;
        }

        .secure-label {
          justify-self: end;
          display: inline-flex;
          align-items: center;
          gap: 7px;
          color: #15803d;
          font-size: 9px;
          font-weight: 950;
        }

        .payment-layout {
          display: grid;
          grid-template-columns: minmax(0, 1.2fr) minmax(340px, 0.8fr);
          gap: 22px;
          margin-top: 60px;
        }

        .buyer-card,
        .summary-card,
        .transfer-card,
        .state-card {
          border: 1px solid rgba(148, 163, 184, 0.2);
          border-radius: 29px;
          background: rgba(255, 255, 255, 0.97);
          box-shadow: 0 24px 70px rgba(15, 23, 42, 0.08);
        }

        .buyer-card,
        .transfer-card {
          padding: 34px;
        }

        .summary-card {
          position: sticky;
          top: 28px;
          align-self: start;
          padding: 30px;
          border: 1px solid rgba(148, 163, 184, 0.22);
          border-radius: 29px;
          background: rgba(255, 255, 255, 0.97);
          color: #071226;
          box-shadow:
            0 24px 70px rgba(15, 23, 42, 0.08),
            inset 0 1px 0 rgba(255, 255, 255, 0.96);
        }

        .transfer-layout {
          max-width: 880px;
          margin: 58px auto 0;
        }

        h1 {
          margin: 9px 0 0;
          font-size: clamp(34px, 5vw, 48px);
          font-weight: 950;
          letter-spacing: -0.05em;
        }

        .intro {
          color: #64748b;
          font-size: 13px;
          line-height: 1.7;
        }

        .fields-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 14px;
          margin-top: 25px;
        }

        label {
          display: grid;
          gap: 7px;
        }

        label span {
          font-size: 9px;
          font-weight: 850;
        }

        input {
          min-height: 48px;
          width: 100%;
          box-sizing: border-box;
          padding: 0 13px;
          border: 1px solid #dbe5f2;
          border-radius: 13px;
          background: #f8fafc;
          color: #071226;
        }

        .pay-button {
          width: 100%;
          min-height: 50px;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 9px;
          margin-top: 20px;
          border: 0;
          border-radius: 14px;
          background: #2563eb;
          color: white;
          font-weight: 900;
          cursor: pointer;
        }

        .pay-button:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }

        .summary-header {
          display: flex;
          align-items: center;
          gap: 13px;
        }

        .summary-header-icon {
          width: 47px;
          height: 47px;
          flex-shrink: 0;
          display: grid;
          place-items: center;
          border-radius: 15px;
          background: #eff6ff;
          color: #2563eb;
        }

        .summary-card .eyebrow {
          display: block;
          color: #2563eb;
        }

        .summary-card h2 {
          margin: 6px 0 0;
          color: #071226;
          font-size: 28px;
          font-weight: 950;
          letter-spacing: -0.04em;
        }

        .summary-description {
          margin: 20px 0 0;
          color: #475569;
          font-size: 15px;
          line-height: 1.65;
        }

        .summary-price {
          display: grid;
          gap: 6px;
          margin-top: 24px;
        }

        .summary-price strong {
          color: #2563eb;
          font-size: clamp(37px, 4.5vw, 48px);
          font-weight: 950;
          line-height: 1;
          letter-spacing: -0.05em;
        }

        .summary-price span {
          color: #64748b;
          font-size: 14px;
          font-weight: 750;
        }

        .summary-divider {
          height: 1px;
          margin: 25px 0 18px;
          background: #e2e8f0;
        }

        .summary-benefits {
          display: grid;
          gap: 0;
          margin: 0;
          padding: 0;
          list-style: none;
        }

        .summary-benefits li {
          display: grid;
          grid-template-columns: auto minmax(0, 1fr);
          align-items: start;
          gap: 12px;
          padding: 14px 0;
          border-bottom: 1px solid #eef2f7;
        }

        .summary-benefits li:last-child {
          border-bottom: 0;
        }

        .summary-benefit-icon {
          width: 34px;
          height: 34px;
          display: grid;
          place-items: center;
          border-radius: 11px;
          background: #eff6ff;
          color: #2563eb;
        }

        .summary-benefit-icon.success {
          background: #ecfdf5;
          color: #16a34a;
        }

        .summary-benefits li > div {
          display: grid;
          gap: 4px;
        }

        .summary-benefits strong {
          color: #0f172a;
          font-size: 13px;
          line-height: 1.4;
        }

        .summary-benefits small {
          color: #64748b;
          font-size: 10px;
          line-height: 1.5;
        }

        .summary-help {
          display: grid;
          grid-template-columns: auto minmax(0, 1fr);
          gap: 13px;
          margin-top: 22px;
          padding: 17px;
          border: 1px solid #bfdbfe;
          border-radius: 18px;
          background:
            linear-gradient(
              180deg,
              rgba(239, 246, 255, 0.95),
              rgba(248, 250, 252, 0.98)
            );
        }

        .summary-help-icon {
          width: 46px;
          height: 46px;
          display: grid;
          place-items: center;
          border-radius: 14px;
          background: white;
          color: #2563eb;
          box-shadow: 0 10px 24px rgba(37, 99, 235, 0.1);
        }

        .summary-help > div {
          min-width: 0;
          display: grid;
          gap: 5px;
        }

        .summary-help strong {
          color: #071226;
          font-size: 14px;
          font-weight: 900;
        }

        .summary-help span {
          color: #64748b;
          font-size: 10px;
        }

        .summary-help a {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          width: fit-content;
          color: #2563eb;
          font-size: 11px;
          font-weight: 900;
          text-decoration: none;
          overflow-wrap: anywhere;
        }

        .summary-help a:hover {
          text-decoration: underline;
        }

        .summary-help small {
          color: #64748b;
          font-size: 9px;
          line-height: 1.45;
        }

        .reference {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 18px;
          margin: 24px 0;
          padding: 17px 18px;
          border: 1px solid #dbe5f2;
          border-radius: 14px;
          background: #f8fafc;
          font-size: 12px;
        }

        .reference span {
          color: #334155;
          font-weight: 750;
        }

        .reference strong {
          color: #071226;
          font-size: 14px;
          font-weight: 900;
          letter-spacing: 0.01em;
          overflow-wrap: anywhere;
          text-align: right;
        }

        .bank-grid {
          display: grid;
          grid-template-columns: minmax(240px, 0.85fr) minmax(0, 1.15fr);
          gap: 20px;
          align-items: start;
        }

        .instructions-box {
          display: grid;
          align-content: start;
          gap: 15px;
          padding: 22px;
          border: 1px solid #dbe5f2;
          border-radius: 20px;
          background:
            linear-gradient(180deg, #071226 0%, #0b1a35 100%);
          color: white;
          box-shadow: 0 20px 45px rgba(7, 18, 38, 0.16);
        }

        .instructions-icon {
          width: 46px;
          height: 46px;
          display: grid;
          place-items: center;
          border-radius: 14px;
          background: rgba(96, 165, 250, 0.14);
          color: #93c5fd;
        }

        .instructions-label {
          color: #93c5fd;
          font-size: 8px;
          font-weight: 950;
          letter-spacing: 0.16em;
        }

        .instructions-box h2 {
          margin: 7px 0 0;
          font-size: 23px;
          letter-spacing: -0.035em;
        }

        .instructions-box ol {
          display: grid;
          gap: 12px;
          margin: 2px 0 0;
          padding-left: 20px;
          color: #dbeafe;
          font-size: 11px;
          line-height: 1.6;
        }

        .copy-all-button {
          min-height: 44px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          margin-top: 4px;
          border: 1px solid rgba(147, 197, 253, 0.2);
          border-radius: 13px;
          background: rgba(37, 99, 235, 0.18);
          color: white;
          font-family: inherit;
          font-size: 10px;
          font-weight: 900;
          cursor: pointer;
        }

        .bank-data {
          display: grid;
          gap: 10px;
        }

        .upload-box {
          position: relative;
          display: grid;
          grid-template-columns: auto 1fr;
          gap: 13px;
          align-items: center;
          margin-top: 24px;
          padding: 20px;
          border: 1.5px dashed #93c5fd;
          border-radius: 18px;
          background: #eff6ff;
          color: #2563eb;
        }

        .upload-box div {
          display: grid;
          gap: 4px;
        }

        .upload-box span {
          color: #64748b;
          font-size: 10px;
        }

        .upload-box input {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          opacity: 0;
          cursor: pointer;
        }

        .payment-error {
          padding: 12px 13px;
          border: 1px solid #fecaca;
          border-radius: 12px;
          background: #fef2f2;
          color: #b91c1c;
          font-size: 10px;
        }

        .copied,
        .selected-file,
        .security-note {
          color: #64748b;
          font-size: 9px;
          text-align: center;
        }

        .support-box {
          display: grid;
          grid-template-columns: auto minmax(180px, 0.7fr) minmax(300px, 1.3fr);
          align-items: center;
          gap: 16px;
          margin-top: 25px;
          padding: 18px;
          border: 1px solid #dbe5f2;
          border-radius: 18px;
          background: rgba(255, 255, 255, 0.96);
          box-shadow: 0 12px 35px rgba(15, 23, 42, 0.05);
        }

        .support-icon,
        .support-email-icon {
          display: grid;
          place-items: center;
          color: #2563eb;
          background: #eff6ff;
        }

        .support-icon {
          width: 48px;
          height: 48px;
          border-radius: 14px;
        }

        .support-copy {
          display: grid;
          gap: 4px;
        }

        .support-copy strong {
          color: #071226;
          font-size: 15px;
          font-weight: 900;
        }

        .support-copy span {
          color: #64748b;
          font-size: 11px;
        }

        .support-email {
          min-width: 0;
          display: grid;
          grid-template-columns: auto minmax(0, 1fr);
          align-items: center;
          gap: 12px;
          padding-left: 16px;
          border-left: 1px solid #dbe5f2;
          color: inherit;
          text-decoration: none;
        }

        .support-email-icon {
          width: 46px;
          height: 46px;
          border-radius: 13px;
        }

        .support-email > span:last-child {
          min-width: 0;
          display: grid;
          gap: 5px;
        }

        .support-email strong {
          color: #2563eb;
          font-size: 14px;
          font-weight: 900;
          overflow-wrap: anywhere;
        }

        .support-email small {
          color: #64748b;
          font-size: 10px;
          line-height: 1.45;
        }

        .support-email:hover strong {
          text-decoration: underline;
        }

        .state-card {
          min-height: 280px;
          display: grid;
          place-content: center;
          justify-items: center;
          gap: 12px;
          max-width: 650px;
          margin: 70px auto 0;
          padding: 30px;
        }

        .spin {
          animation: spin 800ms linear infinite;
        }

        @keyframes spin {
          to { transform: rotate(360deg); }
        }

        @media (max-width: 850px) {
          .payment-layout,
          .bank-grid {
            grid-template-columns: 1fr;
          }

          .summary-card {
            position: static;
            order: -1;
          }
        }

        @media (max-width: 620px) {
          .payment-page {
            padding: 18px 14px 50px;
          }

          .payment-topbar {
            grid-template-columns: 1fr 1fr;
          }

          .brand-lockup {
            display: none;
          }

          .buyer-card,
          .summary-card,
          .transfer-card {
            padding: 24px 18px;
          }

          .fields-grid {
            grid-template-columns: 1fr;
          }

          .reference {
            display: grid;
          }

          .reference strong {
            text-align: left;
          }

          .support-box {
            grid-template-columns: auto 1fr;
          }

          .support-email {
            grid-column: 1 / -1;
            padding-top: 15px;
            padding-left: 0;
            border-top: 1px solid #dbe5f2;
            border-left: 0;
          }
        }
      `}</style>
    </main>
  );
}

function Resumen({
  plan,
  planCodigo,
  periodicidad,
  montoFormateado,
  modulos,
  paquete,
}: {
  plan: PlanPago | null;
  planCodigo: string;
  periodicidad: string;
  montoFormateado: string;
  /** Las funciones del EOS armado a medida, o null si se compró un plan. */
  modulos: string[] | null;
  /** El plan cerrado que se compró (v263), si fue un plan. */
  paquete: PlanCerrado | null;
}) {
  const t = useTranslations("pago.checkout");
  const tPlan = useTranslations("planes");

  return (
    <aside className="summary-card">
      <div className="summary-header">
        <span className="summary-header-icon">
          <Clipboard size={19} />
        </span>

        <div>
          <span className="summary-eyebrow">
            {t("resumen.titulo")}
          </span>

          <h2>{paquete ? `EOS ${tPlan(`${paquete.codigo}.nombre`)}` : modulos ? t("resumen.tu_eos") : plan?.nombre || `EOS ${planCodigo}`}</h2>
        </div>
      </div>

      <p className="summary-description">
        {paquete
          ? tPlan(`${paquete.codigo}.para`)
          : modulos
          ? t("resumen.funciones", { n: modulos.length })
          : plan?.descripcion || t("resumen.suscripcion")}
      </p>

      <div className="summary-price">
        <strong>{montoFormateado}</strong>

        <span>
          {t("resumen.facturacion", { periodo: periodicidad })}
        </span>
      </div>

      <div className="summary-divider" />

      <ul className="summary-benefits">
        <li>
          <span className="summary-benefit-icon success">
            <Check size={16} />
          </span>

          <div>
            <strong>{t("resumen.precio")}</strong>
            <small>
              {modulos && !paquete ? t("resumen.precio_funciones") : t("resumen.precio_plan")}
            </small>
          </div>
        </li>

        <li>
          <span className="summary-benefit-icon">
            <Building2 size={16} />
          </span>

          <div>
            <strong>{t("resumen.cuenta")}</strong>
            <small>
              {t("resumen.cuenta_texto", { titular: CUENTA.titular })}
            </small>
          </div>
        </li>

        <li>
          <span className="summary-benefit-icon">
            <ShieldCheck size={16} />
          </span>

          <div>
            <strong>{t("resumen.activacion")}</strong>
            <small>
              {t("resumen.activacion_texto")}
            </small>
          </div>
        </li>
      </ul>

      <div className="summary-help">
        <span className="summary-help-icon">
          <Headphones size={21} />
        </span>

        <div>
          <strong>{t("ayuda")}</strong>
          <span>{t("ayuda_texto")}</span>

          <a href="mailto:soporte@transtech.com.py?subject=Ayuda con pago de TransTech EOS">
            <Mail size={15} />
            soporte@transtech.com.py
          </a>

          <small>
            {t("ayuda_plazo")}
          </small>
        </div>
      </div>

      <style jsx>{`
        .summary-card {
          position: sticky;
          top: 28px;
          align-self: start;
          padding: 30px;
          border: 1px solid rgba(148, 163, 184, 0.22);
          border-radius: 29px;
          background: rgba(255, 255, 255, 0.98);
          color: #071226;
          box-shadow:
            0 24px 70px rgba(15, 23, 42, 0.09),
            inset 0 1px 0 rgba(255, 255, 255, 0.96);
        }

        .summary-header {
          display: flex;
          align-items: center;
          gap: 13px;
        }

        .summary-header-icon {
          width: 47px;
          height: 47px;
          flex-shrink: 0;
          display: grid;
          place-items: center;
          border-radius: 15px;
          background: #eff6ff;
          color: #2563eb;
        }

        .summary-eyebrow {
          display: block;
          color: #2563eb;
          font-size: 9px;
          font-weight: 950;
          letter-spacing: 0.15em;
        }

        h2 {
          margin: 6px 0 0;
          color: #071226;
          font-size: 28px;
          font-weight: 950;
          letter-spacing: -0.04em;
        }

        .summary-description {
          margin: 20px 0 0;
          color: #475569;
          font-size: 15px;
          line-height: 1.65;
        }

        .summary-price {
          display: grid;
          gap: 7px;
          margin-top: 24px;
        }

        .summary-price strong {
          color: #2563eb;
          font-size: clamp(38px, 4.5vw, 48px);
          font-weight: 950;
          line-height: 1;
          letter-spacing: -0.05em;
        }

        .summary-price span {
          color: #64748b;
          font-size: 14px;
          font-weight: 750;
        }

        .summary-divider {
          height: 1px;
          margin: 25px 0 18px;
          background: #e2e8f0;
        }

        .summary-benefits {
          display: grid;
          gap: 0;
          margin: 0;
          padding: 0;
          list-style: none;
        }

        .summary-benefits li {
          display: grid;
          grid-template-columns: auto minmax(0, 1fr);
          align-items: start;
          gap: 12px;
          padding: 14px 0;
          border-bottom: 1px solid #eef2f7;
        }

        .summary-benefits li:last-child {
          border-bottom: 0;
        }

        .summary-benefit-icon {
          width: 34px;
          height: 34px;
          display: grid;
          place-items: center;
          border-radius: 11px;
          background: #eff6ff;
          color: #2563eb;
        }

        .summary-benefit-icon.success {
          background: #ecfdf5;
          color: #16a34a;
        }

        .summary-benefits li > div {
          display: grid;
          gap: 4px;
        }

        .summary-benefits strong {
          color: #0f172a;
          font-size: 13px;
          line-height: 1.4;
        }

        .summary-benefits small {
          color: #64748b;
          font-size: 10px;
          line-height: 1.5;
        }

        .summary-help {
          display: grid;
          grid-template-columns: auto minmax(0, 1fr);
          gap: 13px;
          margin-top: 22px;
          padding: 17px;
          border: 1px solid #bfdbfe;
          border-radius: 18px;
          background:
            linear-gradient(
              180deg,
              rgba(239, 246, 255, 0.96),
              rgba(248, 250, 252, 0.99)
            );
        }

        .summary-help-icon {
          width: 46px;
          height: 46px;
          display: grid;
          place-items: center;
          border-radius: 14px;
          background: white;
          color: #2563eb;
          box-shadow: 0 10px 24px rgba(37, 99, 235, 0.1);
        }

        .summary-help > div {
          min-width: 0;
          display: grid;
          gap: 5px;
        }

        .summary-help strong {
          color: #071226;
          font-size: 14px;
          font-weight: 900;
        }

        .summary-help span {
          color: #64748b;
          font-size: 10px;
        }

        .summary-help a {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          width: fit-content;
          color: #2563eb;
          font-size: 11px;
          font-weight: 900;
          text-decoration: none;
          overflow-wrap: anywhere;
        }

        .summary-help a:hover {
          text-decoration: underline;
        }

        .summary-help small {
          color: #64748b;
          font-size: 9px;
          line-height: 1.45;
        }

        @media (max-width: 850px) {
          .summary-card {
            position: static;
          }
        }

        @media (max-width: 620px) {
          .summary-card {
            padding: 24px 18px;
            border-radius: 24px;
          }

          .summary-price strong {
            font-size: 38px;
          }
        }
      `}</style>
    </aside>
  );
}

function Dato({
  titulo,
  valor,
  onCopiar,
}: {
  titulo: string;
  valor: string;
  onCopiar?: () => void;
}) {
  const t = useTranslations("pago.checkout");

  return (
    <div style={{
      display: "grid",
      gridTemplateColumns: "1fr auto",
      gap: "12px",
      alignItems: "center",
      padding: "13px 14px",
      border: "1px solid #dbe5f2",
      borderRadius: "14px",
      background: "#f8fafc",
    }}>
      <div style={{ display: "grid", gap: "4px", minWidth: 0 }}>
        <span style={{
          color: "#94a3b8",
          fontSize: "10px",
          fontWeight: 900,
          letterSpacing: "0.1em",
          textTransform: "uppercase",
        }}>{titulo}</span>
        <strong style={{ fontSize: "17px", fontWeight: 900, lineHeight: 1.25, overflowWrap: "anywhere" }}>
          {valor}
        </strong>
      </div>
      {onCopiar && (
        <button
          type="button"
          onClick={onCopiar}
          aria-label={t("copiar", { que: titulo })}
          style={{
            width: "36px",
            height: "36px",
            display: "grid",
            placeItems: "center",
            border: "1px solid #dbe5f2",
            borderRadius: "10px",
            background: "white",
            color: "#2563eb",
            cursor: "pointer",
          }}
        >
          <Clipboard size={15} />
        </button>
      )}
    </div>
  );
}
