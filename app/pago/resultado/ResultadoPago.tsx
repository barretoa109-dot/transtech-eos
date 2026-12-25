"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "use-intl";
import { CheckCircle2, Clock3, Loader2, ShieldCheck, XCircle } from "lucide-react";

import { useFormato } from "@/app/eos/components/regional/ProveedorRegional";
import { dichoDe, useErrores, type Dicho } from "@/app/eos/components/regional/useErrores";
import type { Textos } from "@/lib/regional/textos";

type Estado = "cargando" | "revision" | "pagado" | "rechazado" | "error";

type Solicitud = {
  plan_codigo?: string;
  periodicidad?: string;
  monto?: number;
  estado?: string;
  referencia_interna?: string;
};

type Clave = keyof Textos["pago"]["resultado"];

const INTERVALO_REVISION_MS = 15_000;

export default function ResultadoPago() {
  const t = useTranslations("pago.resultado");
  const tListo = useTranslations("pago.listo");
  const formato = useFormato();
  const errores = useErrores();
  const router = useRouter();
  const params = useSearchParams();
  const solicitudId = params.get("solicitud") || "";
  /*
   * Bancard vuelve del desafío 3DS a esta pantalla con ?ref=<shop_process_id>:
   * el cobro con tarjeta guardada no pasa por el checkout que arma la URL con
   * ?solicitud=, así que sin esto la verificación del banco terminaba en un
   * error de pantalla aunque el pago hubiera salido bien.
   */
  const refBancard = params.get("ref") || "";

  /*
   * ============================================================
   * VOLVER A LA VENTANA GRANDE DESPUÉS DEL 3DS
   * ============================================================
   *
   * El desafío del banco se muestra DENTRO de un iframe en el checkout, y
   * Bancard lo cierra redirigiendo ese iframe a nuestra `return_url` — que es
   * esta pantalla. Sin esto, el resultado del pago se dibuja dentro de la
   * cajita del desafío: una página entera apretada en unos cientos de píxeles,
   * encima del checkout que quedó atrás.
   *
   * Así que si nos damos cuenta de que estamos embebidos, sacamos la ventana de
   * arriba a esta misma dirección. La página se vuelve a cargar completa, con
   * su `?ref=`, y sigue consultando el estado igual que siempre.
   *
   * El acceso a `window.top.location` puede fallar por origen cruzado; si eso
   * pasa, se sigue mostrando embebido, que es feo pero no rompe nada.
   */
  useEffect(() => {
    if (typeof window === "undefined" || window.top === window.self) return;

    try {
      window.top!.location.replace(window.location.href);
    } catch {
      /* Embebidos nos quedamos: el pago ya está resuelto igual. */
    }
  }, []);

  const [estado, setEstado] = useState<Estado>("cargando");
  const [mensaje, setMensaje] = useState<Dicho<Clave>>({ clave: "consultando_texto" });
  const [solicitud, setSolicitud] = useState<Solicitud | null>(null);

  useEffect(() => {
    let activo = true;
    let temporizador: ReturnType<typeof setTimeout> | null = null;

    function programarNuevaConsulta() {
      if (!activo) return;
      temporizador = setTimeout(consultar, INTERVALO_REVISION_MS);
    }

    async function consultar() {
      if (!solicitudId && !refBancard) {
        setEstado("error");
        setMensaje({ clave: "sin_id" });
        return;
      }

      try {
        const respuesta = refBancard
          ? await fetch(
              `/api/pagos/bancard/estado?ref=${encodeURIComponent(refBancard)}`,
              { cache: "no-store" },
            )
          : await fetch("/api/pagos/consultar", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ solicitud_id: solicitudId }),
              cache: "no-store",
            });

        const resultado = await respuesta.json().catch(() => null);

        if (!respuesta.ok) {
          throw new Error(resultado?.error ?? "");
        }

        if (!activo) return;

        const datos: Solicitud = refBancard
          ? {
              plan_codigo: resultado.plan,
              estado: resultado.estado,
              referencia_interna: refBancard,
            }
          : resultado.solicitud;

        setSolicitud(datos);

        const valor = datos?.estado;

        if (valor === "pagado") {
          setEstado("pagado");
          setMensaje({ clave: "pagado_texto" });
          return;
        }

        if (valor === "rechazado" || valor === "cancelado") {
          setEstado("rechazado");
          setMensaje({ clave: refBancard ? "rechazo_banco" : "rechazo_comprobante" });
          return;
        }

        setEstado("revision");
        setMensaje({ clave: refBancard ? "esperando_texto" : "gracias_texto" });
        programarNuevaConsulta();
      } catch (error) {
        if (!activo) return;
        setEstado("error");
        setMensaje(dichoDe("no_consulto", error));
      }
    }

    consultar();

    return () => {
      activo = false;
      if (temporizador) clearTimeout(temporizador);
    };
  }, [solicitudId, refBancard]);

  const monto =
    solicitud?.monto !== undefined
      ? `Gs. ${formato.numero(solicitud.monto, 0)}`
      : null;

  const icono =
    estado === "cargando" ? (
      <Loader2 className="spin" size={48} />
    ) : estado === "pagado" ? (
      <CheckCircle2 size={54} />
    ) : estado === "revision" ? (
      <Clock3 size={54} />
    ) : (
      <XCircle size={54} />
    );

  const titulo =
    estado === "cargando"
      ? t("consultando")
      : estado === "pagado"
        ? t("pagado")
        : estado === "revision"
          ? refBancard
            ? t("esperando")
            : t("gracias")
          : t("no_confirmo");

  return (
    <main className="page">
      <section className={`card ${estado}`}>
        <div className="icon">{icono}</div>
        <span className="brand">TRANSTECH EOS</span>
        <h1>{titulo}</h1>
        <p>{errores.delServidor(mensaje.delServidor, t(mensaje.clave))}</p>

        {solicitud && (
          <div className="detail">
            {solicitud.plan_codigo && (
              <div>
                <span>{solicitud.plan_codigo === "free" ? t("compra") : t("plan")}</span>
                {/* Un EOS armado a medida viaja con el código interno "free": no es un plan gratis. */}
                <strong>{solicitud.plan_codigo === "free" ? t("tus_funciones") : `EOS ${solicitud.plan_codigo}`}</strong>
              </div>
            )}
            {solicitud.periodicidad && (
              <div><span>{t("facturacion")}</span><strong>{t("periodo", { periodo: solicitud.periodicidad })}</strong></div>
            )}
            {monto && <div><span>{t("monto")}</span><strong>{monto}</strong></div>}
            {solicitud.referencia_interna && (
              <div><span>{t("referencia")}</span><strong>{solicitud.referencia_interna}</strong></div>
            )}
          </div>
        )}

        <div className="security">
          <ShieldCheck size={18} />
          <span>
            {t("seguridad")}
          </span>
        </div>

        <div className="actions">
          <button onClick={() => router.push("/eos/chat")}>{tListo("ir")}</button>
          <button className="secondary" onClick={() => router.push("/planes")}>{t("ver_planes")}</button>
        </div>
      </section>

      <style jsx>{`
        .page {
          min-height: 100vh;
          display: grid;
          place-items: center;
          padding: 22px;
          background: linear-gradient(180deg, #ffffff 0%, #f5f9ff 52%, #edf4ff 100%);
          color: #071226;
          font-family: Inter, Arial, sans-serif;
        }
        .card {
          width: min(590px, 100%);
          padding: 42px;
          border: 1px solid #dbe5f2;
          border-radius: 31px;
          background: white;
          text-align: center;
          box-shadow: 0 30px 90px rgba(15, 23, 42, 0.12);
        }
        .icon { color: #2563eb; }
        .pagado .icon { color: #16a34a; }
        .rechazado .icon, .error .icon { color: #dc2626; }
        .brand {
          display: block;
          margin-top: 20px;
          color: #2563eb;
          font-size: 9px;
          font-weight: 950;
          letter-spacing: 0.17em;
        }
        h1 {
          margin: 12px 0 0;
          font-size: clamp(34px, 7vw, 48px);
          letter-spacing: -0.05em;
        }
        p { color: #64748b; font-size: 13px; line-height: 1.7; }
        .detail {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px;
          margin-top: 26px;
          padding: 15px;
          border: 1px solid #dbe5f2;
          border-radius: 18px;
          background: #f8fafc;
          text-align: left;
        }
        .detail div { display: grid; gap: 4px; padding: 10px; }
        .detail span { color: #94a3b8; font-size: 8px; font-weight: 900; text-transform: uppercase; }
        .detail strong { font-size: 11px; overflow-wrap: anywhere; }
        .security {
          display: flex;
          justify-content: center;
          gap: 8px;
          margin-top: 22px;
          color: #64748b;
          font-size: 9px;
        }
        .actions {
          display: flex;
          justify-content: center;
          gap: 10px;
          margin-top: 27px;
        }
        button {
          min-height: 46px;
          padding: 0 19px;
          border: 0;
          border-radius: 14px;
          background: #2563eb;
          color: white;
          font-weight: 900;
          cursor: pointer;
        }
        button.secondary {
          border: 1px solid #dbe5f2;
          background: white;
          color: #334155;
        }
        .spin { animation: spin 800ms linear infinite; }
        @keyframes spin { to { transform: rotate(360deg); } }
        @media (max-width: 540px) {
          .card { padding: 31px 20px; }
          .detail { grid-template-columns: 1fr; }
          .actions { display: grid; }
        }
      `}</style>
    </main>
  );
}
