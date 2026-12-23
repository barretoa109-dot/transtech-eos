"use client";

import { useCallback, useEffect, useState } from "react";
import { BadgeCheck } from "lucide-react";

type Aprobacion = {
  id: string;
  accion: string;
  status: "pending" | "approved";
  reason: string | null;
  payload_snapshot: { mensaje?: string; datos?: Record<string, unknown> } | null;
  expires_at: string;
};

const ACCIONES: Record<string, string> = {
  CREAR_OBJETIVO: "Crear un objetivo",
  CREAR_TAREA: "Crear una tarea",
  GUARDAR_MEMORIA: "Guardar en la memoria",
  REGISTRAR_VENTA: "Registrar una venta",
  AJUSTAR_STOCK: "Actualizar el stock",
  CREAR_CONTACTO: "Crear un contacto",
};

function detalleDe(a: Aprobacion): string {
  const datos = a.payload_snapshot?.datos ?? {};
  return (
    String(datos.titulo || datos.nombre || datos.name || "").trim() ||
    a.payload_snapshot?.mensaje ||
    "Una acción que EOS preparó"
  );
}

/**
 * Lo que EOS quiere hacer y espera el sí de la persona.
 *
 * Es la misma lista que `/eos/autonomy`, que sigue existiendo porque los
 * enlaces que EOS ya mandó por chat y por WhatsApp apuntan ahí.
 */
export default function Aprobaciones({ onCambio }: { onCambio: () => void }) {
  const [lista, setLista] = useState<Aprobacion[] | null>(null);
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");

  const cargar = useCallback(
    () =>
      fetch("/api/autonomy/approvals", { cache: "no-store" })
        .then(async (r) => {
          const datos = await r.json().catch(() => null);
          if (!r.ok) throw new Error(datos?.error || "No pudimos cargar las aprobaciones.");
          setLista(Array.isArray(datos?.approvals) ? datos.approvals : []);
          setError("");
        })
        .catch((e) => {
          setLista((antes) => antes ?? []);
          setError(e instanceof Error ? e.message : "No pudimos cargar las aprobaciones.");
        }),
    [],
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
      if (!r.ok) throw new Error(datos?.error || "No pudimos guardar tu respuesta.");
      setAviso(
        status === "rejected" ? "Listo, EOS no lo va a hacer." : datos?.executed === true ? "Aprobado y hecho." : "Aprobado.",
      );
      await cargar();
      onCambio();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos guardar tu respuesta.");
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
            Probar de nuevo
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
          Cargando…
        </p>
      ) : lista.length === 0 && !error ? (
        <div className="eo-nada">
          <BadgeCheck size={28} />
          <b>No hay nada esperando tu sí</b>
          <p>Cuando EOS quiera hacer algo importante, te lo va a preguntar acá.</p>
        </div>
      ) : (
        lista.map((a) => (
          <div className="card" key={a.id}>
            <div className="card-title">{ACCIONES[a.accion] ?? a.accion.replaceAll("_", " ").toLowerCase()}</div>
            <p className="prose">{detalleDe(a)}</p>
            <div className="card-sub">
              {a.reason || "Esta acción necesita tu aprobación."} Vence el{" "}
              {new Date(a.expires_at).toLocaleString("es-PY", { dateStyle: "short", timeStyle: "short" })}
            </div>
            <div className="eo-par-botones">
              <button
                type="button"
                className="eo-boton"
                disabled={ocupada === a.id}
                onClick={() => void decidir(a.id, "approved")}
              >
                {ocupada === a.id ? "Un momento…" : a.status === "approved" ? "Hacerlo ahora" : "Aprobar"}
              </button>
              {a.status === "pending" ? (
                <button
                  type="button"
                  className="eo-boton segundo"
                  disabled={ocupada === a.id}
                  onClick={() => void decidir(a.id, "rejected")}
                >
                  No hacerlo
                </button>
              ) : null}
            </div>
          </div>
        ))
      )}
    </>
  );
}
