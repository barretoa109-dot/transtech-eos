"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import CerrarSesion from "./CerrarSesion";
import SelectorIdioma from "./SelectorIdioma";
import EliminarCuenta from "./EliminarCuenta";
import RehacerOnboarding from "./RehacerOnboarding";
import MisModulos from "./MisModulos";
import MisTarjetas from "./MisTarjetas";
import VincularWhatsApp from "./VincularWhatsApp";
import AvisosRiesgoCorreoToggle from "./AvisosRiesgoCorreoToggle";
import BriefingCorreoToggle from "./BriefingCorreoToggle";
import NotificacionesPanel from "./NotificacionesPanel";
import FinanzasBuzon from "./FinanzasBuzon";
import AvisosDescartados from "./AvisosDescartados";
import type { ControlTema, Tema } from "./useTema";
import { NUMERO_WHATSAPP_EOS, enlaceWhatsappEOS } from "@/lib/whatsapp/numero-eos";
import SoloEnWeb from "@/components/app-nativa/SoloEnWeb";

/** Las partes de "Cuenta y ajustes" que son de la persona. Los nombres viven en `espacios.ts`. */
export type ParteCuenta = "cuenta" | "plan" | "avisos" | "conexiones";

type ProfileViewProps = {
  parte: ParteCuenta;
  nombre: string;
  email: string;
  usuarioId: string;
  conversaciones: number;
  tema: ControlTema;
};

const TEMAS: { clave: Tema; etiqueta: string }[] = [
  { clave: "sistema", etiqueta: "Como el teléfono" },
  { clave: "claro", etiqueta: "Claro" },
  { clave: "oscuro", etiqueta: "Oscuro" },
];

type Uso = {
  plan_nombre: string | null;
  limite_mensajes: number | null;
  memoria_dias: number | null;
  usados: number;
  /** "dia" en el plan free (7 por día), "mes" en el resto. */
  ventana?: "dia" | "mes";
};

export default function ProfileView({ parte, nombre, email, usuarioId, conversaciones, tema }: ProfileViewProps) {
  const [copiado, setCopiado] = useState(false);
  const [uso, setUso] = useState<Uso | null>(null);
  // Arranca con el número de EOS ya puesto: la fila no puede depender de que una
  // llamada de red responda ni de que una variable de entorno esté cargada. La
  // respuesta del endpoint solo lo corrige si el número cambió.
  const [numeroEOS, setNumeroEOS] = useState<string>(NUMERO_WHATSAPP_EOS);

  useEffect(() => {
    let activo = true;

    fetch("/api/eos-uso", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (activo && payload && !payload.error) setUso(payload);
      })
      .catch(() => {
        /* la tarjeta de uso simplemente no se muestra */
      });

    // Mismo endpoint que ya consulta `VincularWhatsApp`: si se migra de número,
    // `WHATSAPP_DISPLAY_NUMBER` lo cambia sin tocar código (ver
    // `lib/whatsapp/numero-eos.ts`).
    fetch("/api/whatsapp/vincular", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (activo && payload?.numero_whatsapp_eos) setNumeroEOS(payload.numero_whatsapp_eos);
      })
      .catch(() => {
        /* el número de arranque ya está en pantalla */
      });

    return () => {
      activo = false;
    };
  }, []);

  async function copiarUsuarioId() {
    if (!usuarioId || !navigator.clipboard) return;

    try {
      await navigator.clipboard.writeText(usuarioId);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 1800);
    } catch (error) {
      console.error("No se pudo copiar el ID del usuario:", error);
    }
  }

  const limite = uso?.limite_mensajes ?? null;
  const usados = uso?.usados ?? 0;
  const ilimitado = limite === null || limite < 0;
  const porcentaje = ilimitado || limite === 0 ? 0 : Math.min(100, Math.round((usados / limite) * 100));

  if (parte === "plan") {
    return (
      <>
        {/* Las tarjetas van junto a los módulos: qué estoy pagando y con qué. */}
        <MisModulos />
        <MisTarjetas />

        <div className="card">
          <div className="card-title">Plan y uso</div>
          {uso === null ? (
            <p className="empty-note">Cargando uso del plan…</p>
          ) : ilimitado ? (
            /*
              Sin barra y sin decir "sin límite": todo plan tiene un tope, que el
              cliente no ve pero que tampoco se le niega (regla del dueño,
              26/09/2026). Una barra llena al 100 % además se leía como agotado.
            */
            <div className="usage-text">
              {usados} {usados === 1 ? "mensaje usado" : "mensajes usados"} este mes · incluidos en tu plan
            </div>
          ) : (
            <>
              <div className="usage-text">
                {usados} de {limite} mensajes usados {uso.ventana === "dia" ? "hoy" : "este mes"}
              </div>
              <div className="usage-bar">
                <div className="usage-fill" style={{ width: `${porcentaje}%` }} />
              </div>
            </>
          )}
          <SoloEnWeb>
            <Link href="/planes" className="reco-btn" style={{ display: "inline-flex", marginTop: 10 }}>
              Cambiar mi cupo de mensajes
            </Link>
          </SoloEnWeb>
        </div>
      </>
    );
  }

  if (parte === "avisos") {
    return (
      <>
        <NotificacionesPanel />
        <AvisosRiesgoCorreoToggle />
        <BriefingCorreoToggle />
      </>
    );
  }

  if (parte === "conexiones") {
    return (
      <>
        <VincularWhatsApp />
        <AvisosDescartados />
        <FinanzasBuzon explicarAusencia />
      </>
    );
  }

  return (
    <>
      <div className="card">
        <div className="card-title">Información de la cuenta</div>
        <div className="field-row">
          <span className="field-label">Usuario</span>
          <span className="field-value">{nombre || "Usuario"}</span>
        </div>
        <div className="field-row">
          <span className="field-label">Correo</span>
          <span className="field-value">{email || "—"}</span>
        </div>

        <div className="field-row">
          <span className="field-label">
            WhatsApp de EOS
            <span className="field-hint">Para escribirle a EOS desde WhatsApp</span>
          </span>
          <a
            href={enlaceWhatsappEOS(numeroEOS)}
            target="_blank"
            rel="noopener noreferrer"
            className="field-value"
            style={{ color: "var(--blue)", textDecoration: "none" }}
          >
            {numeroEOS}
          </a>
        </div>

        <div className="field-row">
          <span className="field-label">ID de usuario</span>
          <button
            type="button"
            onClick={copiarUsuarioId}
            className="field-value"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              background: "none",
              border: "none",
              cursor: "pointer",
              color: copiado ? "var(--green)" : "var(--blue)",
            }}
          >
            {copiado ? <Check size={13} /> : <Copy size={13} />}
            {copiado ? "Copiado" : usuarioId ? `${usuarioId.slice(0, 8)}…` : "No disponible"}
          </button>
        </div>
      </div>

      <div className="card">
        <div className="card-title">Aspecto</div>
        <div className="chip-row" role="group" aria-label="Aspecto de la app" style={{ marginTop: 12, marginBottom: 0 }}>
          {TEMAS.map((t) => (
            <button
              key={t.clave}
              type="button"
              className={`chip${tema.preferencia === t.clave ? " active" : ""}`}
              aria-pressed={tema.preferencia === t.clave}
              onClick={() => tema.elegir(t.clave)}
            >
              {t.etiqueta}
            </button>
          ))}
        </div>
      </div>

      <SelectorIdioma />

      <div className="card">
        <div className="card-title">Memoria y contexto</div>
        <div className="field-row">
          <span className="field-label">
            Memoria contextual
            <span className="field-hint">EOS recuerda tu contexto entre conversaciones</span>
          </span>
          <span className="field-value">
            {uso?.memoria_dias === null || uso?.memoria_dias === undefined
              ? "Según tu plan"
              : uso.memoria_dias < 0
                ? "Incluida en tu plan"
                : `${uso.memoria_dias} días`}
          </span>
        </div>
        <div className="field-row">
          <span className="field-label">
            Conversaciones guardadas
            <span className="field-hint">Las encontrás en Chat, con el reloj de arriba</span>
          </span>
          <span className="field-value">{conversaciones}</span>
        </div>

        {/*
          Rehacer la configuración inicial.

          Hasta ahora `completado_en` se ponía una vez y no se limpiaba
          nunca: quien se equivocó al principio —o cambió de situación, que
          con el tiempo es lo normal— quedaba con una configuración que ya no
          lo representa y sin forma de rehacerla.
        */}
        <RehacerOnboarding />
      </div>

      {/*
        Salir va ANTES de eliminar y separado.

        Son las dos formas de irse de EOS y no se parecen en nada: una se
        deshace volviendo a entrar y la otra no se deshace. Ponerlas juntas,
        con el mismo aspecto, es pedirle a alguien apurado que destruya su
        cuenta cuando sólo quería cerrar la sesión.
      */}
      <div className="cerrar-sesion-fila">
        <CerrarSesion />
      </div>

      <EliminarCuenta />
    </>
  );
}
