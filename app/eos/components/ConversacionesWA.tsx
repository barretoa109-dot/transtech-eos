"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Check, CheckCheck, Clock, MessageCircle, Settings, ShieldAlert } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";
import type { Conversacion, MensajeVisible } from "@/lib/whatsapp-crm/conversaciones";
import AjustesCanalWA, { type CanalWA } from "./AjustesCanalWA";
import ConectarWhatsApp from "./ConectarWhatsApp";
import ResponderWA from "./ResponderWA";
import type { PlantillaWA } from "./PlantillasWA";

/**
 * Las conversaciones de WhatsApp de la empresa con sus clientes.
 *
 * De dónde sale todo: `GET /api/crm/whatsapp`, que lee `eos_wa_mensajes`,
 * `eos_wa_consentimientos` y `eos_wa_eventos` con la sesión de la persona (la
 * RLS decide qué ve). Nada de esto es un dato de muestra.
 *
 * Desde acá se hace todo el ciclo del canal:
 *   · sin canal → el formulario para conectarlo (`ConectarWhatsApp`);
 *   · con canal → sus ajustes y plantillas (`AjustesCanalWA`) y las conversaciones;
 *   · en cada conversación → la caja para contestar (`ResponderWA`), que solo aparece
 *     si el canal puede enviar y el cliente no pidió la baja.
 */

type Canal = CanalWA;

type Respuesta = {
  disponible: boolean;
  canal: Canal | null;
  plantillas?: PlantillaWA[];
  conversaciones: Conversacion[];
};

const INTENCIONES = ["consulta_precio", "interes", "confirma_compra", "lo_pensara", "pide_persona", "baja"] as const;

const ESTADOS_CANAL = ["pendiente", "activo", "pausado", "desconectado"] as const;

function useCuando() {
  const t = useTranslations("crm.chat.cuando");

  return (iso: string): string => {
    const momento = Date.parse(iso);
    if (!Number.isFinite(momento)) return "";
    const min = Math.round((Date.now() - momento) / 60_000);
    if (min < 1) return t("ahora");
    if (min < 60) return t("minutos", { n: min });
    const h = Math.round(min / 60);
    return h < 24 ? t("horas", { n: h }) : t("dias", { n: Math.round(h / 24) });
  };
}

function Estado({ m }: { m: MensajeVisible }) {
  const t = useTranslations("crm.chat");
  if (m.direccion !== "saliente") return null;
  const estilo = { verticalAlign: "-2px", marginLeft: 4 } as const;
  if (m.estado === "leido") return <CheckCheck size={13} style={{ ...estilo, color: "var(--blue)" }} aria-label={t("estado", { estado: "leido" })} />;
  if (m.estado === "entregado") return <CheckCheck size={13} style={estilo} aria-label={t("estado", { estado: "entregado" })} />;
  if (m.estado === "enviado") return <Check size={13} style={estilo} aria-label={t("estado", { estado: "enviado" })} />;
  if (m.estado === "en_cola" || m.estado === "pendiente_aprobacion") return <Clock size={13} style={estilo} aria-label={t("estado", { estado: "pendiente" })} />;
  return null;
}

export default function ConversacionesWA() {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const idioma = useLocale();
  const cuando = useCuando();
  const [datos, setDatos] = useState<Respuesta | null>(null);
  const [error, setError] = useState<"" | "sesion" | "no_cargo">("");
  const [cargando, setCargando] = useState(true);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [ajustes, setAjustes] = useState(false);

  const cargar = useCallback(() => {
    return fetch("/api/crm/whatsapp", { cache: "no-store" })
      .then(async (r) => {
        if (r.status === 401) throw new Error("SESSION_EXPIRED");
        if (!r.ok) throw new Error("UNAVAILABLE");
        setDatos((await r.json()) as Respuesta);
        setError("");
      })
      .catch((err) => {
        console.error("No se pudieron cargar las conversaciones:", err);
        setError(
          err instanceof Error && err.message === "SESSION_EXPIRED"
            ? "sesion"
            : "no_cargo",
        );
      })
      .finally(() => setCargando(false));
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  if (cargando) return <p className="empty-note">{t("chat.cargando")}</p>;

  if (error) {
    return (
      <div className="neg-load-error" role="alert">
        <div>
          <strong>{t("sin_verificar")}</strong>
          <p>{t(`chat.${error}`)}</p>
          <button type="button" className="chip" onClick={() => { setError(""); setCargando(true); void cargar(); }}>
            {tc("acciones.otro_intento")}
          </button>
        </div>
      </div>
    );
  }

  // La función todavía no está disponible en esta cuenta (migración sin aplicar).
  if (!datos || !datos.disponible) {
    return (
      <div className="card">
        <div className="card-title">{t("chat.no_disponible")}</div>
        <p className="prose">
          {t("chat.no_disponible_detalle")}
        </p>
      </div>
    );
  }

  // Sin canal conectado: el formulario para conectarlo.
  if (!datos.canal) {
    return <ConectarWhatsApp onConectado={() => void cargar()} />;
  }

  const { canal, conversaciones } = datos;
  const plantillas = datos.plantillas ?? [];
  const esperando = conversaciones.filter((c) => c.esperando).length;
  const estado = ESTADOS_CANAL.find((e) => e === canal.estado);
  const estadoCanal = estado ? t(`chat.canal.${estado}`) : canal.estado;
  const resumenDe = (m: MensajeVisible) => m.texto || (m.tipo === "texto" ? "" : t("chat.adjunto", { tipo: m.tipo }));
  const seleccionada = conversaciones.find((c) => c.clave === abierta) ?? null;

  return (
    <>
      <div className="card" style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <MessageCircle size={18} />
        <div style={{ flex: 1, minWidth: 200 }}>
          <div className="card-title" style={{ marginBottom: 2 }}>
            {canal.nombre || t("chat.de_la_empresa")}
            {canal.telefono ? ` · +${canal.telefono}` : ""}
          </div>
          <div className="card-sub" style={{ margin: 0 }}>
            {t(canal.respuesta_automatica ? "chat.responde" : "chat.registra", { estado: estadoCanal })}
          </div>
        </div>
        {esperando > 0 && (
          <span className="chip" style={{ color: "var(--amber)", borderColor: "var(--amber)" }}>
            {t("chat.esperan", { cantidad: esperando })}
          </span>
        )}
        <button type="button" className="ghost-btn" onClick={() => setAjustes((a) => !a)} aria-expanded={ajustes}>
          <Settings size={14} /> {t(ajustes ? "chat.cerrar_ajustes" : "chat.ajustes")}
        </button>
      </div>

      {ajustes && <AjustesCanalWA canal={canal} plantillas={plantillas} onCambio={() => void cargar()} />}

      {!canal.puede_enviar && (
        <p className="prose" style={{ color: "var(--muted)", fontSize: 13 }}>
          {canal.estado === "pausado"
            ? t("chat.pausado")
            : t("chat.sin_envio")}
        </p>
      )}

      {conversaciones.length === 0 ? (
        <p className="empty-note">{t("chat.vacio")}</p>
      ) : (
        <div
          style={{
            display: "grid",
            // Dos columnas cuando hay lugar; una sobre otra en el teléfono.
            gridTemplateColumns: seleccionada ? "repeat(auto-fit, minmax(min(100%, 300px), 1fr))" : "minmax(0, 1fr)",
            gap: 12,
            alignItems: "start",
          }}
        >
          <div className="card" style={{ padding: 0, overflow: "hidden" }}>
            {conversaciones.map((c) => (
              <button
                key={c.clave}
                type="button"
                onClick={() => setAbierta(c.clave)}
                aria-current={c.clave === abierta ? "true" : undefined}
                style={{
                  display: "block",
                  width: "100%",
                  textAlign: "left",
                  padding: "12px 14px",
                  border: 0,
                  borderBottom: "1px solid var(--line-soft)",
                  background: c.clave === abierta ? "var(--blue-light)" : "transparent",
                  color: "inherit",
                  cursor: "pointer",
                  font: "inherit",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <strong style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.nombre}</strong>
                  <small style={{ color: "var(--muted)", whiteSpace: "nowrap" }}>{cuando(c.ultimo.ocurrio_en)}</small>
                </div>
                <div style={{ color: "var(--muted)", fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {c.ultimo.direccion === "saliente"
                    ? t("chat.vos", { texto: resumenDe(c.ultimo) })
                    : resumenDe(c.ultimo)}
                </div>
                <div style={{ display: "flex", gap: 6, marginTop: 4, flexWrap: "wrap" }}>
                  {c.esperando && <small style={{ color: "var(--amber)" }}>{t("chat.espera")}</small>}
                  {c.consentimiento === "revocado" && <small style={{ color: "var(--red)" }}>{t("chat.pidio_baja")}</small>}
                </div>
              </button>
            ))}
          </div>

          {seleccionada && (
            <div className="card">
              <button type="button" className="ghost-btn" onClick={() => setAbierta(null)} style={{ marginBottom: 10 }}>
                <ArrowLeft size={14} /> {t("chat.volver")}
              </button>

              <div className="card-title">{seleccionada.nombre}</div>
              <div className="card-sub">
                {seleccionada.consentimiento === "revocado"
                  ? t("chat.baja", { telefono: seleccionada.telefono })
                  : `+${seleccionada.telefono}`}
              </div>

              {seleccionada.consentimiento === "revocado" && (
                <p className="neg-error" role="note" style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <ShieldAlert size={15} /> {t("chat.baja_nota")}
                </p>
              )}

              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
                {seleccionada.mensajes.map((m) => {
                  const mio = m.direccion === "saliente";
                  const intencion = INTENCIONES.find((i) => i === m.intencion);
                  return (
                    <div key={m.id} style={{ alignSelf: mio ? "flex-end" : "flex-start", maxWidth: "85%" }}>
                      <div
                        style={{
                          padding: "8px 12px",
                          borderRadius: 12,
                          background: mio ? "var(--blue-light)" : "var(--panel)",
                          border: "1px solid var(--line-soft)",
                          whiteSpace: "pre-wrap",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {resumenDe(m) || <em style={{ color: "var(--muted)" }}>{t("chat.sin_texto")}</em>}
                      </div>
                      <small style={{ color: "var(--muted)", display: "block", textAlign: mio ? "right" : "left" }}>
                        {cuando(m.ocurrio_en)}
                        {intencion ? ` · ${t(`chat.intencion.${intencion}`)}` : ""}
                        {m.estado === "bloqueado" ? ` · ${t("chat.no_salio")}` : ""}
                        <Estado m={m} />
                      </small>
                      {m.motivo && (m.estado === "bloqueado" || m.estado === "fallido") && (
                        <small style={{ color: "var(--red)", display: "block", textAlign: mio ? "right" : "left" }}>
                          {idioma === "es" ? m.motivo : t("chat.no_salio_detalle")}
                        </small>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Contestar: solo con un canal que puede enviar, un cliente con ficha y sin baja.
                  Las demás reglas (ventana de 24 horas, límites) las aplica el servidor y
                  vuelven con su motivo. */}
              {canal.puede_enviar && (
                <ResponderWA
                  key={seleccionada.clave}
                  contactoId={seleccionada.contacto_id ?? ""}
                  nombre={seleccionada.nombre}
                  plantillas={plantillas}
                  bloqueado={
                    !seleccionada.contacto_id
                      ? t("chat.sin_ficha")
                      : seleccionada.consentimiento === "revocado"
                        ? t("chat.baja_no_escribir")
                        : undefined
                  }
                  onEnviado={() => void cargar()}
                />
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}
