"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, Check } from "lucide-react";
import { DIAS_AVISO_VENCIMIENTO } from "@/lib/modulos/catalogo";
import SoloEnWeb from "@/components/app-nativa/SoloEnWeb";
import { useEsAppNativa } from "@/lib/app-nativa/cliente";
import { usePuedeComprarEnLaTienda } from "@/lib/app-nativa/compras";

/**
 * Qué funciones tiene contratadas el usuario, y hasta cuándo.
 *
 * ============================================================
 * POR QUÉ ESTO NO PUEDE FALTAR
 * ============================================================
 *
 * Desde que el plan lo arma el usuario, "Plan Pro" dejó de significar algo:
 * alguien puede estar pagando el panel, el briefing y el ERP, y ninguna de esas
 * tres cosas se llama "Pro". Una pantalla de cuenta que muestre el nombre de un
 * plan interno le está diciendo al usuario algo que no se corresponde con lo
 * que compró ni con lo que paga.
 *
 * Y hay un motivo más duro: los módulos VENCEN. Si el único lugar donde eso se
 * puede ver es el cobro que no entró, el usuario se entera de que se le venció
 * el ERP cuando abre el ERP y no está. Por eso el aviso sale diez días antes
 * —alcanza para renovar sin apuro y no es tanto como para volverse ruido— y por
 * eso vive en la pantalla de cuenta, que es donde alguien va a buscar
 * justamente esto.
 */

type Modulo = {
  codigo: string;
  nombre: string;
  descripcion: string | null;
  contratado: boolean;
  vencimiento?: string | null;
  dias_restantes?: number | null;
  por_vencer?: boolean;
  origen?: string;
};

export default function MisModulos() {
  const [modulos, setModulos] = useState<Modulo[] | null>(null);
  const enApp = useEsAppNativa();
  // Dentro de la app de iPhone con la compra de Apple disponible (ver lib/app-nativa/compras.ts).
  const tiendaEnApp = usePuedeComprarEnLaTienda();
  // La suscripción vigente se paga en la App Store: en la web no se ofrece cambiarla (pagaría dos veces).
  const [deLaTienda, setDeLaTienda] = useState(false);
  // La suscripción vigente se paga en la web con Polar (v269): se administra en su portal.
  const [deLaWeb, setDeLaWeb] = useState(false);
  const [abriendoPortal, setAbriendoPortal] = useState(false);
  const [errorPortal, setErrorPortal] = useState("");

  async function abrirPortal() {
    setAbriendoPortal(true);
    setErrorPortal("");
    try {
      const r = await fetch("/api/suscripciones/polar/portal", { method: "POST" });
      const datos = await r.json().catch(() => null);
      if (!r.ok || !datos?.url) throw new Error(datos?.error || "No pudimos abrir el portal.");
      window.location.href = datos.url;
    } catch (err) {
      setErrorPortal(err instanceof Error ? err.message : "No pudimos abrir el portal.");
      setAbriendoPortal(false);
    }
  }

  useEffect(() => {
    let activo = true;
    fetch("/api/suscripciones/estado", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((e) => {
        if (activo && e) {
          setDeLaTienda(Boolean(e.tiendaVigente));
          setDeLaWeb(Boolean(e.webVigente));
        }
      })
      .catch(() => {});
    return () => {
      activo = false;
    };
  }, []);

  useEffect(() => {
    let activo = true;

    fetch("/api/modulos", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("No disponible"))))
      .then((payload) => {
        if (activo) setModulos(Array.isArray(payload.modulos) ? payload.modulos : []);
      })
      .catch(() => {
        /* La tarjeta simplemente no se muestra. */
      });

    return () => {
      activo = false;
    };
  }, []);

  if (modulos === null) return null;

  const activos = modulos.filter((m) => m.contratado);
  // La prueba de un mes (v264) avisa sola, con su propio texto: no es una
  // función que "vence" y hay que renovar, es un mes gratis que se termina.
  const enPrueba = activos.filter((m) => m.origen === "prueba");
  const diasDePrueba = enPrueba.reduce<number | null>(
    (max, m) => (typeof m.dias_restantes === "number" && (max === null || m.dias_restantes > max) ? m.dias_restantes : max),
    null,
  );
  const porVencerPronto = activos.filter((m) => m.por_vencer === true && m.origen !== "prueba");

  return (
    <div className="card">
      <div className="card-title">Tu EOS</div>
      <div className="card-sub">
        {activos.length === 0
          ? "Todavía no tenés funciones activas."
          : `${activos.length} ${activos.length === 1 ? "función activa" : "funciones activas"}`}
      </div>

      {activos.length === 0 ? (
        <p className="prose">
          Estás en el plan Gratis: 10 mensajes por día y el panel de tu plata. Cuando quieras más,
          elegí el plan para tu plata, para tu negocio o los dos.
        </p>
      ) : (
        <div className="mod-lista">
          {activos.map((m) => {
            const dias = m.dias_restantes ?? null;
            const avisa = m.por_vencer === true;

            return (
              <div className={`mod-fila ${avisa ? "is-avisa" : ""}`} key={m.codigo}>
                <span className={`mod-punto ${avisa ? "is-avisa" : ""}`}>
                  {avisa ? <AlertTriangle size={12} /> : <Check size={12} />}
                </span>

                <span className="mod-nombre">{m.nombre}</span>

                <span className="mod-vence">
                  {/*
                    Sin vencimiento son las cortesías y el uso interno del
                    ecosistema. Decir "sin vencimiento" es más honesto que dejar
                    el espacio vacío, que se lee como un dato que falta.
                  */}
                  {/*
                    `origen: "empresa"` (v115) son los que llegan porque el
                    dueño del negocio los contrató, no porque los haya
                    contratado esta persona. Decirlo importa: si no, un
                    invitado cree que son suyos y no entiende por qué los
                    pierde el día que cambia de empresa o lo sacan del equipo.
                  */}
                  {m.origen === "empresa"
                    ? "de tu empresa"
                    : m.origen === "prueba" && dias !== null && dias > 0
                      ? `prueba, ${dias} ${dias === 1 ? "día" : "días"}`
                    : dias === null
                      ? m.origen === "cortesia"
                        ? "de cortesía"
                        : "sin vencimiento"
                      : dias <= 0
                        ? "vencida"
                        : `vence en ${dias} ${dias === 1 ? "día" : "días"}`}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {diasDePrueba !== null && diasDePrueba > 0 && (
        <p className="prose" style={{ marginTop: 10, fontSize: 13 }}>
          Estás probando EOS Full gratis. Te {diasDePrueba === 1 ? "queda 1 día" : `quedan ${diasDePrueba} días`};
          después seguís en el plan Gratis, sin cobros.
          <SoloEnWeb> Si te está sirviendo, elegí tu plan antes de que termine.</SoloEnWeb>
        </p>
      )}

      {porVencerPronto.length > 0 && (
        <p className="prose" style={{ marginTop: 10, color: "var(--amber)", fontSize: 13 }}>
          {porVencerPronto.length === 1
            ? `${porVencerPronto[0].nombre} vence pronto.`
            : `${porVencerPronto.length} funciones vencen dentro de ${DIAS_AVISO_VENCIMIENTO} días.`}
          <SoloEnWeb> Renovalas antes de que dejen de andar.</SoloEnWeb>
        </p>
      )}

      {deLaTienda ? (
        !enApp && (
          <p className="prose" style={{ marginTop: 10, fontSize: 13, opacity: 0.8 }}>
            Tu suscripción se paga con la App Store. Para cambiarla o cancelarla, entrá desde tu iPhone a Ajustes →
            tu nombre → Suscripciones.
          </p>
        )
      ) : deLaWeb ? (
        <SoloEnWeb>
          {/* Cambiar la tarjeta, ver facturas o cancelar: en el portal de Polar. */}
          <button
            type="button"
            className="reco-btn"
            onClick={abrirPortal}
            disabled={abriendoPortal}
            style={{ display: "inline-flex", marginTop: 12 }}
          >
            {abriendoPortal ? "Abriendo..." : "Administrar suscripción"}
          </button>
          {errorPortal && (
            <p className="prose" role="alert" style={{ marginTop: 8, fontSize: 13, color: "var(--amber)" }}>
              {errorPortal}
            </p>
          )}
        </SoloEnWeb>
      ) : (
        <SoloEnWeb>
          <Link className="reco-btn" href="/planes" style={{ display: "inline-flex", marginTop: 12 }}>
            {activos.length === 0 || diasDePrueba !== null ? "Ver planes" : "Cambiar de plan"}
          </Link>
        </SoloEnWeb>
      )}

      {/*
        En la app de iPhone con la compra de Apple: se contrata ahí mismo, con
        la App Store (lo que permite 3.1.1). Nada de esto lleva a la web.
      */}
      {tiendaEnApp && (
        <Link className="reco-btn" href="/eos/suscripcion" style={{ display: "inline-flex", marginTop: 12 }}>
          {deLaTienda ? "Tu suscripción" : "Ver planes"}
        </Link>
      )}

      {/*
        Dentro de la app no puede haber botón, enlace ni invitación a comprar
        afuera (Apple 3.1.1(a), fuera de EE. UU.). Pero una tarjeta que dice
        "elegís las funciones" y no ofrece cómo, parece rota: quien la lee cree
        que EOS no tiene nada para contratar. Esta frase dice lo único que se
        puede decir —que desde acá no se hace— sin nombrar la web, sin enlace y
        sin ser tocable. Cómo se contrata se le cuenta fuera de la app, en el
        correo de bienvenida.
      */}
      {enApp && !tiendaEnApp && (
        <p className="prose" style={{ marginTop: 10, fontSize: 13, opacity: 0.8 }}>
          Desde la app no se pueden contratar ni cambiar funciones.
        </p>
      )}
    </div>
  );
}
