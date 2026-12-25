"use client";

import { useCallback, useEffect, useState } from "react";
import { BellRing, Check, Clock, MessageCircle, Send, X } from "lucide-react";
import { useTranslations } from "use-intl";
import type { Seguimiento } from "@/lib/crm/seguimientos";
import type { Frase } from "@/lib/regional/frases";
import { useFormato } from "./regional/ProveedorRegional";
import { useErrores } from "./regional/useErrores";
import { useFrases } from "./regional/useFrases";

/**
 * A quién hay que retomar hoy, y con qué mensaje.
 *
 * Lo calcula el servidor (`/api/crm/seguimientos`, con `lib/crm/seguimientos.ts`); esta
 * pantalla lo muestra y deja actuar sin salir de acá:
 *
 *   "Sí, escribile"  abre el borrador de EOS EDITABLE. Nada sale sin que la persona lo vea y
 *                    apriete "Enviar": el mismo envío que la pantalla de conversaciones, con
 *                    la misma política (consentimiento, ventana de 24 horas, límites). Lo que
 *                    no pueda salir vuelve con su motivo, y no se marca como hecho.
 *   Hecho / Posponer / Descartar  se recuerdan: un aviso resuelto no vuelve mañana.
 *
 * Si no se pudieron calcular, NO se muestra "todo al día": esa sería la mentira que este panel
 * existe para evitar. Se dice que falló y se deja reintentar.
 */

type Respuesta = { hoy: string; titular: Frase | null; seguimientos: Seguimiento[] };

export default function SeguimientosCRM({ onIrAConversaciones }: { onIrAConversaciones?: () => void }) {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const escribir = useFrases();
  const { delServidor } = useErrores();
  const [datos, setDatos] = useState<Respuesta | null>(null);
  // Vacío si no falló; si no, lo que explicó el servidor (puede no haber explicado nada).
  const [falla, setFalla] = useState<{ motivo: unknown } | null>(null);
  const [cargando, setCargando] = useState(true);
  const [abierto, setAbierto] = useState<string | null>(null);

  const cargar = useCallback(() => {
    return fetch("/api/crm/seguimientos", { cache: "no-store" })
      .then(async (r) => {
        const cuerpo = await r.json().catch(() => null);

        if (r.status === 403) {
          setDatos({ hoy: "", titular: null, seguimientos: [] });
          setFalla(null);
          return;
        }
        if (!r.ok || !cuerpo) {
          setFalla({ motivo: cuerpo?.error });
          return;
        }

        setDatos(cuerpo as Respuesta);
        setFalla(null);
      })
      .catch(() => setFalla({ motivo: null }))
      .finally(() => setCargando(false));
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  if (cargando) return <p className="empty-note">{t("retomar.cargando")}</p>;

  if (falla) {
    return (
      <div className="neg-load-error" role="alert">
        <div>
          <strong>{t("retomar.sin_verificar")}</strong>
          <p>{delServidor(falla.motivo, t("retomar.no_calculo"))}</p>
          <button type="button" className="chip" onClick={() => { setFalla(null); setCargando(true); void cargar(); }}>
            {tc("acciones.otro_intento")}
          </button>
        </div>
      </div>
    );
  }

  const lista = datos?.seguimientos ?? [];

  if (lista.length === 0) {
    return (
      <div className="card">
        <div className="card-title">{t("retomar.al_dia")}</div>
        <p className="prose">
          {t("retomar.al_dia_detalle")}
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="card">
        <div className="card-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <BellRing size={16} /> {t("retomar.titulo")}
        </div>
        <div className="card-sub">{datos?.titular ? escribir(datos.titular) : null}</div>
      </div>

      {lista.map((s) => (
        <Fila
          key={s.clave}
          s={s}
          abierto={abierto === s.clave}
          onAbrir={() => setAbierto(abierto === s.clave ? null : s.clave)}
          onCambio={() => { setAbierto(null); void cargar(); }}
          onIrAConversaciones={onIrAConversaciones}
        />
      ))}
    </>
  );
}

function Fila({
  s,
  abierto,
  onAbrir,
  onCambio,
  onIrAConversaciones,
}: {
  s: Seguimiento;
  abierto: boolean;
  onAbrir: () => void;
  onCambio: () => void;
  onIrAConversaciones?: () => void;
}) {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const escribir = useFrases();
  const { dinero } = useFormato();
  const { delServidor } = useErrores();
  const [texto, setTexto] = useState(s.borrador ?? "");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");
  // Pasaron las 24 horas: se arregla con una plantilla, desde Conversaciones.
  const [conPlantilla, setConPlantilla] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  // Una clave por intento de envío: un doble clic o un reintento de red no manda dos mensajes.
  const [clave, setClave] = useState(() => crypto.randomUUID());

  async function recordar(estado: "hecho" | "pospuesto" | "descartado", dias?: number) {
    if (ocupado) return;
    setOcupado(true);
    setError("");

    try {
      const r = await fetch("/api/crm/seguimientos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clave: s.clave, estado, ...(dias ? { dias } : {}) }),
      });
      const cuerpo = await r.json().catch(() => null);
      if (!r.ok) throw new Error(delServidor(cuerpo?.error, t("retomar.no_guardo")));
      onCambio();
    } catch (e) {
      setError(e instanceof Error && !(e instanceof TypeError) ? e.message : t("sin_red"));
    } finally {
      setOcupado(false);
    }
  }

  async function enviar() {
    if (enviando || !s.contacto_id || !texto.trim()) return;
    setEnviando(true);
    setError("");
    setConPlantilla(false);

    try {
      const r = await fetch("/api/crm/whatsapp/enviar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contacto_id: s.contacto_id, clave, texto }),
      });
      const cuerpo = await r.json().catch(() => null);

      if (!r.ok) {
        // No salió: NO se marca como hecho. El motivo, tal cual lo dio el servidor.
        const pidePlantilla = /24 horas|plantilla/i.test(String(cuerpo?.error ?? ""));
        setConPlantilla(pidePlantilla);
        setError(delServidor(cuerpo?.error, t(pidePlantilla ? "retomar.fuera_de_ventana" : "retomar.no_envio")));
        setClave(crypto.randomUUID());
        return;
      }

      // Salió. Se recuerda para que no vuelva a aparecer.
      await recordar("hecho");
    } catch {
      setError(t("sin_red"));
      setClave(crypto.randomUUID());
    } finally {
      setEnviando(false);
    }
  }

  const monto = s.monto ? dinero(s.monto.valor, s.monto.moneda) : "";

  return (
    <div className="card" style={s.prioridad === 1 ? { borderLeft: "3px solid var(--accent, currentColor)" } : undefined}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
        <div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 4 }}>
            <span className="chip">{t(`retomar.tipo.${s.tipo}`)}</span>
            <span className="chip">{t("retomar.prioridad", { prioridad: String(s.prioridad) })}</span>
            {monto && <span className="chip">{monto}</span>}
          </div>
          <div className="card-title" style={{ marginBottom: 2 }}>{s.contacto_nombre}</div>
        </div>
      </div>

      <p className="prose" style={{ margin: "4px 0" }}>{escribir(s.frases.texto)}</p>
      <p className="prose" style={{ margin: "0 0 8px", color: "var(--muted)" }}>{escribir(s.frases.recomendacion)}</p>

      {abierto && s.borrador !== null && (
        <div style={{ borderTop: "1px solid var(--line-soft)", paddingTop: 10, marginTop: 4 }}>
          <label style={{ fontSize: 13, color: "var(--muted)" }} htmlFor={`borrador-${s.clave}`}>
            {t("retomar.va_a_leer", { nombre: s.contacto_nombre })}
          </label>
          <textarea
            id={`borrador-${s.clave}`}
            className="neg-input"
            rows={4}
            maxLength={1000}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            style={{ width: "100%", marginTop: 6 }}
          />
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <button type="button" className="reco-btn" disabled={enviando || !texto.trim()} onClick={enviar}>
              <Send size={14} style={{ marginRight: 6 }} />
              {t(enviando ? "retomar.enviando" : "retomar.enviar")}
            </button>
            <button type="button" className="ghost-btn" onClick={onAbrir}>{tc("acciones.cancelar")}</button>
          </div>
        </div>
      )}

      {error && (
        <p className="neg-error" role="alert" style={{ marginTop: 8 }}>
          {error}{" "}
          {onIrAConversaciones && conPlantilla && (
            <button type="button" className="chip" onClick={onIrAConversaciones}>{t("retomar.ir")}</button>
          )}
        </p>
      )}

      {!abierto && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
          {s.accion === "escribir" && s.puede_escribir && s.borrador !== null && (
            <button type="button" className="reco-btn" onClick={onAbrir}>
              <MessageCircle size={14} style={{ marginRight: 6 }} />
              {t("retomar.si_escribile")}
            </button>
          )}
          {s.accion === "escribir" && !s.puede_escribir && (
            <span className="prose" style={{ fontSize: 13, color: "var(--muted)", alignSelf: "center" }}>
              {t("retomar.no_se_puede")}
            </span>
          )}
          <button type="button" className="chip" disabled={ocupado} onClick={() => void recordar("hecho")}>
            <Check size={13} /> {t("retomar.hecho")}
          </button>
          <button type="button" className="chip" disabled={ocupado} onClick={() => void recordar("pospuesto", 3)}>
            <Clock size={13} /> {t("retomar.en_dias", { dias: 3 })}
          </button>
          <button type="button" className="chip" disabled={ocupado} onClick={() => void recordar("descartado")}>
            <X size={13} /> {t("retomar.descartar")}
          </button>
        </div>
      )}
    </div>
  );
}
