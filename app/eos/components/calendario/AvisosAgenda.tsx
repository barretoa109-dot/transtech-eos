"use client";

import { useEffect, useState } from "react";
import { BellRing, Check } from "lucide-react";
import { useTranslations } from "use-intl";

/**
 * Apagar o volver a encender el aviso de cada mañana.
 *
 * Arranca ENCENDIDO: son recordatorios que la persona misma anotó, no un boletín.
 * Pero tiene que haber una salida a la vista, y es ésta, en la misma pantalla donde
 * se ven los recordatorios.
 *
 * Dice la verdad sobre lo que hace: avisa UNA vez por mañana, no "en 30 minutos".
 * Prometer una hora exacta que el sistema no cumple es peor que no avisar.
 */
export default function AvisosAgenda() {
  const t = useTranslations("agenda.avisos");
  const tc = useTranslations("common.acciones");
  const [activo, setActivo] = useState<boolean | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [fallo, setFallo] = useState(false);

  useEffect(() => {
    fetch("/api/calendario/preferencias", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("fallo"))))
      // Sin dato es "sí": es el valor con el que arranca todo el mundo.
      .then((p) => setActivo(p.avisos_agenda !== false))
      .catch(() => setActivo(null));
  }, []);

  if (activo === null) return null;

  async function cambiar(valor: boolean) {
    setGuardando(true);
    setFallo(false);
    setActivo(valor);

    try {
      const res = await fetch("/api/calendario/preferencias", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avisos_agenda: valor }),
      });
      if (!res.ok) throw new Error("fallo");
    } catch {
      setActivo(!valor);
      setFallo(true);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="card cal-avisos">
      <div className="card-title">
        <BellRing size={14} style={{ display: "inline", marginRight: 6, verticalAlign: -2 }} />
        {t("titulo")}
      </div>
      <p className="prose">
        {activo
          ? t("activo")
          : t("apagado")}
      </p>
      <button
        type="button"
        className="chip"
        onClick={() => void cambiar(!activo)}
        disabled={guardando}
        style={{ marginTop: 10, display: "inline-flex", alignItems: "center", gap: 6, cursor: guardando ? "wait" : "pointer" }}
      >
        {activo && <Check size={12} />}
        {guardando ? tc("guardando") : activo ? t("activados") : t("activar")}
      </button>
      {fallo && (
        <p className="prose" style={{ marginTop: 8, color: "var(--amber)" }}>
          {t("no_guardo")}
        </p>
      )}
    </div>
  );
}
