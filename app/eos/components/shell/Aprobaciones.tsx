"use client";

import { useCallback, useEffect, useState } from "react";
import { BadgeCheck } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { REGION } from "@/lib/regional/formato";

type Aprobacion = {
  id: string;
  accion: string;
  status: "pending" | "approved";
  reason: string | null;
  payload_snapshot: { mensaje?: string; datos?: Record<string, unknown> } | null;
  expires_at: string;
};

/** Una acción que no está en la lista se muestra con su nombre; `t.has` lo resuelve. */
const claveDeAccion = (a: Aprobacion) => `acciones.${a.accion}` as "acciones.CREAR_TAREA";

function detalleDe(a: Aprobacion): string | undefined {
  const datos = a.payload_snapshot?.datos ?? {};
  return (
    String(datos.titulo || datos.nombre || datos.name || "").trim() ||
    a.payload_snapshot?.mensaje
  );
}

/**
 * Lo que EOS quiere hacer y espera el sí de la persona.
 *
 * Es la misma lista que `/eos/autonomy`, que sigue existiendo porque los
 * enlaces que EOS ya mandó por chat y por WhatsApp apuntan ahí.
 */
export default function Aprobaciones({ onCambio }: { onCambio: () => void }) {
  const t = useTranslations("marco.aprobaciones");
  const tc = useTranslations("common");
  const idioma = useLocale();
  const [lista, setLista] = useState<Aprobacion[] | null>(null);
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");

  const cargar = useCallback(
    () =>
      fetch("/api/autonomy/approvals", { cache: "no-store" })
        .then(async (r) => {
          const datos = await r.json().catch(() => null);
          if (!r.ok) throw new Error(datos?.error || t("error_cargar"));
          setLista(Array.isArray(datos?.approvals) ? datos.approvals : []);
          setError("");
        })
        .catch((e) => {
          setLista((antes) => antes ?? []);
          setError(e instanceof Error ? e.message : t("error_cargar"));
        }),
    [t],
  );

  useEffect(() => {
    void cargar();
  }, [cargar]);

  async function decidir(id: string, status: "approved" | "rejected") {
    setOcupada(id);
    setError("");
    setAviso("");
    try {
      const r = await fetch(`/api/autonomy/approvals/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const datos = await r.json().catch(() => null);
      if (!r.ok) throw new Error(datos?.error || t("error_guardar"));
      setAviso(
        status === "rejected" ? t("rechazado") : datos?.executed === true ? t("hecho") : t("aprobado"),
      );
      await cargar();
      onCambio();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("error_guardar"));
    } finally {
      setOcupada(null);
    }
  }

  return (
    <>
      {error ? (
        <div className="neg-load-error" role="alert">
          <p>{error}</p>
          <button type="button" className="chip" onClick={() => void cargar()}>
            {tc("acciones.reintentar")}
          </button>
        </div>
      ) : null}
      {aviso ? (
        <p className="eo-nota" role="status">
          {aviso}
        </p>
      ) : null}

      {lista === null ? (
        <p className="empty-note" role="status">
          {tc("estados.cargando")}
        </p>
      ) : lista.length === 0 && !error ? (
        <div className="eo-nada">
          <BadgeCheck size={28} />
          <b>{t("nada")}</b>
          <p>{t("nada_ayuda")}</p>
        </div>
      ) : (
        lista.map((a) => (
          <div className="card" key={a.id}>
            <div className="card-title">{t.has(claveDeAccion(a)) ? t(claveDeAccion(a)) : a.accion.replaceAll("_", " ").toLowerCase()}</div>
            <p className="prose">{detalleDe(a) || t("sin_detalle")}</p>
            <div className="card-sub">
              {t("vence", {
                motivo: a.reason || t("motivo"),
                fecha: new Date(a.expires_at).toLocaleString(REGION[idioma], { dateStyle: "short", timeStyle: "short" }),
              })}
            </div>
            <div className="eo-par-botones">
              <button
                type="button"
                className="eo-boton"
                disabled={ocupada === a.id}
                onClick={() => void decidir(a.id, "approved")}
              >
                {ocupada === a.id ? tc("estados.un_momento") : a.status === "approved" ? t("hacer") : t("aprobar")}
              </button>
              {a.status === "pending" ? (
                <button
                  type="button"
                  className="eo-boton segundo"
                  disabled={ocupada === a.id}
                  onClick={() => void decidir(a.id, "rejected")}
                >
                  {t("no")}
                </button>
              ) : null}
            </div>
          </div>
        ))
      )}
    </>
  );
}
