"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Clock3, Loader2 } from "lucide-react";

import { planPorCodigo } from "@/lib/modulos/planes";
import textosDePlanes from "@/mensajes/es/planes.json";

/*
 * A dónde vuelve Polar después de cobrar (`success_url`).
 *
 * Volver acá NO da acceso: cualquiera puede escribir esta dirección. El acceso
 * lo da el webhook de Polar (`/api/suscripciones/polar`), que activa los
 * módulos en la base. Esta pantalla pregunta a la base hasta que lo ve, y
 * recién ahí dice "listo".
 */

type EstadoWeb = {
  web: { plan: string; interval: string; status: string; current_period_ends_at: string | null } | null;
  webVigente: boolean;
};

const CADA_MS = 2_500;
const HASTA_MS = 90_000;

export default function PagoListo() {
  const router = useRouter();
  const [estado, setEstado] = useState<"esperando" | "listo" | "demora">("esperando");
  const [plan, setPlan] = useState<string | null>(null);

  useEffect(() => {
    let activo = true;
    const inicio = Date.now();
    let temporizador: ReturnType<typeof setTimeout> | undefined;

    async function consultar() {
      try {
        const r = await fetch("/api/suscripciones/estado", { cache: "no-store" });
        if (r.status === 401) {
          router.replace(`/login?redirect=${encodeURIComponent("/pago/listo")}`);
          return;
        }
        const e = (r.ok ? await r.json() : null) as EstadoWeb | null;
        if (!activo) return;
        if (e?.webVigente && e.web) {
          setPlan(e.web.plan);
          setEstado("listo");
          return;
        }
      } catch {
        // Un corte de red no cambia nada: se vuelve a preguntar.
      }
      if (!activo) return;
      if (Date.now() - inicio > HASTA_MS) {
        setEstado("demora");
        return;
      }
      temporizador = setTimeout(consultar, CADA_MS);
    }

    consultar();
    return () => {
      activo = false;
      if (temporizador) clearTimeout(temporizador);
    };
  }, [router]);

  const elegido = planPorCodigo(plan);
  const nombrePlan = elegido ? textosDePlanes[elegido.codigo].nombre : undefined;

  return (
    <main className="page">
      <section className={`card ${estado}`}>
        <div className="icon">
          {estado === "listo" ? (
            <CheckCircle2 size={48} />
          ) : estado === "demora" ? (
            <Clock3 size={48} />
          ) : (
            <Loader2 className="spin" size={48} />
          )}
        </div>
        <span className="brand">TRANSTECH EOS</span>
        <h1>
          {estado === "listo" ? "¡Listo!" : estado === "demora" ? "Ya casi" : "Confirmando tu pago"}
        </h1>
        <p>
          {estado === "listo"
            ? `Tu plan ${nombrePlan ? `${nombrePlan} ` : ""}ya está activo. Se renueva solo y lo podés cancelar cuando quieras desde tu perfil.`
            : estado === "demora"
              ? "Recibimos tu pago, pero la confirmación está tardando más de lo normal. Se va a activar sola en unos minutos; no hace falta pagar de nuevo. Si en un rato no la ves activa, escribinos."
              : "Estamos esperando la confirmación del cobro. Suele tardar unos segundos; no cierres esta pantalla."}
        </p>

        {estado !== "esperando" && (
          <div className="actions">
            <button onClick={() => router.push("/eos/chat")}>Ir a EOS</button>
          </div>
        )}
      </section>

      <style jsx>{`
        .page {
          min-height: 100vh;
          display: grid;
          place-items: center;
          padding: 22px 16px;
          background: linear-gradient(180deg, #ffffff 0%, #f5f9ff 52%, #edf4ff 100%);
          color: #071226;
          font-family: Inter, Arial, sans-serif;
        }
        .card {
          width: min(560px, 100%);
          padding: 42px;
          border: 1px solid #dbe5f2;
          border-radius: 31px;
          background: white;
          text-align: center;
          box-shadow: 0 30px 90px rgba(15, 23, 42, 0.12);
        }
        .icon { color: #2563eb; }
        .listo .icon { color: #16a34a; }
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
          font-size: clamp(32px, 7vw, 44px);
          letter-spacing: -0.05em;
        }
        p { color: #64748b; font-size: 14px; line-height: 1.7; }
        .actions { display: flex; justify-content: center; margin-top: 24px; }
        button {
          min-height: 46px;
          padding: 0 22px;
          border: 0;
          border-radius: 14px;
          background: #2563eb;
          color: white;
          font-weight: 900;
          cursor: pointer;
        }
        .icon :global(.spin) { animation: spin 800ms linear infinite; }
        @keyframes spin { to { transform: rotate(360deg); } }
        @media (max-width: 540px) {
          .card { padding: 31px 20px; }
        }
      `}</style>
    </main>
  );
}
