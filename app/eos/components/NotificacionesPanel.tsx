"use client";

import { useEffect, useState } from "react";
import { BellRing } from "lucide-react";
import { useTranslations } from "use-intl";
import { useEsAppNativa } from "@/lib/app-nativa/cliente";
import type { ClaveDeNotificacion, PreferenciasDeNotificacion } from "@/lib/push/preferencias";
import TextosDeSeccion from "./regional/TextosDeSeccion";

/**
 * Elegir qué notificaciones llegan al teléfono, una por una.
 *
 * Reemplaza al interruptor único de "todo o nada" (`AvisosMotivacionalesPush`):
 * quien se cansaba de una sola notificación solo podía apagarlas todas, y con
 * eso dejaba de recibir también las que le servían.
 *
 * Solo se muestra dentro de la app nativa, que es el único lugar donde llegan
 * estas notificaciones. En la web no renderiza nada, para no ofrecer
 * interruptores de algo que a esa persona nunca le va a llegar.
 *
 * Cada fila dice CUÁNDO llega y QUÉ trae, con las palabras de la notificación
 * y no con el nombre interno: nadie sabe qué es una "franja".
 */

const FILAS: ClaveDeNotificacion[] = ["manana", "mediodia", "noche", "agenda", "riesgos"];

export default function NotificacionesPanel() {
  return (
    <TextosDeSeccion archivo="aprendizaje">
      <Interruptores />
    </TextosDeSeccion>
  );
}

function Interruptores() {
  const t = useTranslations("aprendizaje");
  const enApp = useEsAppNativa();
  const [preferencias, setPreferencias] = useState<PreferenciasDeNotificacion | null>(null);
  const [guardando, setGuardando] = useState<ClaveDeNotificacion | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!enApp) return;
    fetch("/api/push/preferencias", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("fallo"))))
      .then((p: PreferenciasDeNotificacion) => setPreferencias(p))
      .catch(() => setPreferencias(null));
  }, [enApp]);

  if (!enApp || preferencias === null) return null;

  async function cambiar(clave: ClaveDeNotificacion, valor: boolean) {
    const anterior = preferencias;
    if (!anterior) return;

    setGuardando(clave);
    setError("");
    setPreferencias({ ...anterior, [clave]: valor });

    try {
      const res = await fetch("/api/push/preferencias", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clave, valor }),
      });
      if (!res.ok) throw new Error("fallo");
    } catch {
      setPreferencias(anterior);
      setError(t("correo.no_guardo"));
    } finally {
      setGuardando(null);
    }
  }

  const encendidas = FILAS.filter((clave) => preferencias[clave]).length;

  return (
    <div className="card">
      <div className="card-title">
        <BellRing size={14} style={{ display: "inline", marginRight: 6, verticalAlign: -2 }} />
        {t("telefono.titulo")}
      </div>
      <p className="prose">
        {t(encendidas === 0 ? "telefono.ninguna" : "telefono.elegi")}
      </p>

      <div style={{ marginTop: 6 }}>
        {FILAS.map((clave) => {
          const activa = preferencias[clave];
          const titulo = t(`telefono.${clave}.titulo`);
          return (
            <div
              key={clave}
              style={{
                display: "flex",
                alignItems: "flex-start",
                justifyContent: "space-between",
                gap: 14,
                padding: "12px 0",
                borderTop: "1px solid var(--line, rgba(127,127,127,0.2))",
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{titulo}</div>
                <div className="prose" style={{ fontSize: 12, opacity: 0.75, marginTop: 2 }}>
                  {t(`telefono.${clave}.cuando`)}
                </div>
                <p className="prose" style={{ marginTop: 4 }}>
                  {t(`telefono.${clave}.detalle`)}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={activa}
                aria-label={t("telefono.estado", { titulo, activa: activa ? "si" : "no" })}
                onClick={() => void cambiar(clave, !activa)}
                disabled={guardando !== null}
                style={{
                  flex: "none",
                  width: 46,
                  height: 28,
                  borderRadius: 999,
                  border: "none",
                  padding: 3,
                  marginTop: 2,
                  cursor: guardando !== null ? "wait" : "pointer",
                  background: activa ? "var(--blue-solido, #2563eb)" : "rgba(127,127,127,0.35)",
                  transition: "background 0.15s",
                }}
              >
                <span
                  style={{
                    display: "block",
                    width: 22,
                    height: 22,
                    borderRadius: "50%",
                    background: "#fff",
                    transform: activa ? "translateX(18px)" : "translateX(0)",
                    transition: "transform 0.15s",
                  }}
                />
              </button>
            </div>
          );
        })}
      </div>

      {error && (
        <p className="prose" style={{ marginTop: 8, color: "var(--amber)" }}>
          {error}
        </p>
      )}
    </div>
  );
}
