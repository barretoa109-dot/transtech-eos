"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, CalendarClock, MessageCircle, Phone, StickyNote } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";
import { diaConAnio, diaDelMomento } from "@/lib/eos/fecha-corta";
import ResponderWA from "./ResponderWA";
import type { PlantillaWA } from "./PlantillasWA";
import type { Contacto } from "./negocio/tipos";
import { useEtapas } from "./negocio/useEtapas";
import { useFormato } from "./regional/ProveedorRegional";
import { useFrases } from "./regional/useFrases";
import { useErrores } from "./regional/useErrores";
import type { EntradaHistorial, ResumenFicha } from "@/lib/crm/ficha";

/**
 * La ficha de un cliente, entera en un solo lugar.
 *
 * Datos, historia (mensajes, llamadas, ventas, oportunidades) y lo que hay abierto con él. Desde
 * acá se le puede escribir por WhatsApp con las mismas reglas que en Conversaciones, anotar una
 * llamada o una nota, y cambiar cuándo hay que volver a hablarle.
 *
 * SI ALGO NO SE PUDO LEER, SE DICE: un historial que parece completo y no lo es lleva a creer que
 * «nunca se le escribió». El servidor devuelve `incompleto` y acá se muestra tal cual.
 */

type OportunidadFicha = {
  id: string;
  titulo: string;
  etapa: string;
  monto: number;
  moneda: string;
  probabilidad?: number | null;
  producto_servicio?: string | null;
  proxima_accion_en?: string | null;
  cierre_estimado: string | null;
};

type Datos = {
  contacto: Contacto;
  oportunidades: OportunidadFicha[];
  historial: EntradaHistorial[];
  resumen: ResumenFicha;
  whatsapp: { baja: boolean };
  incompleto: string[];
};

type Miembro = { id: string; nombre: string; yo: boolean };

const ESTADOS = ["prospecto", "activo", "inactivo"] as const;

function useFecha() {
  const idioma = useLocale();
  return (iso: string | null | undefined) => (iso ? diaConAnio(diaDelMomento(iso), idioma) : "—");
}

export default function FichaCliente({ contactoId, onVolver }: { contactoId: string; onVolver: () => void }) {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const idioma = useLocale();
  const { dinero } = useFormato();
  const { delServidor } = useErrores();
  const fecha = useFecha();
  const [datos, setDatos] = useState<Datos | null>(null);
  const [falla, setFalla] = useState<{ motivo: unknown } | null>(null);
  const [cargando, setCargando] = useState(true);
  const [seccion, setSeccion] = useState<"historial" | "datos" | "oportunidades">("historial");
  const [equipo, setEquipo] = useState<Miembro[]>([]);
  const [plantillas, setPlantillas] = useState<PlantillaWA[]>([]);

  const cargar = useCallback(() => {
    return fetch(`/api/crm/contactos/${contactoId}/ficha`, { cache: "no-store" })
      .then(async (r) => {
        const cuerpo = await r.json().catch(() => null);
        if (!r.ok || !cuerpo) {
          setFalla({ motivo: cuerpo?.error });
          return;
        }
        setDatos(cuerpo as Datos);
        setFalla(null);
      })
      .catch(() => setFalla({ motivo: null }))
      .finally(() => setCargando(false));
  }, [contactoId]);

  useEffect(() => {
    void cargar();
    // Lo de abajo es accesorio: si falla, la ficha sigue siendo útil.
    fetch("/api/crm/equipo", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setEquipo(d?.equipo ?? []))
      .catch(() => {});
    fetch("/api/crm/whatsapp/plantillas", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setPlantillas(d?.plantillas ?? []))
      .catch(() => {});
  }, [cargar]);

  if (cargando) return <p className="empty-note">{t("ficha.cargando")}</p>;

  if (falla || !datos) {
    return (
      <div className="neg-load-error" role="alert">
        <div>
          <strong>{t("ficha.no_abrio")}</strong>
          <p>{delServidor(falla?.motivo, t("ficha.no_cargo"))}</p>
          <button type="button" className="chip" onClick={() => { setFalla(null); setCargando(true); void cargar(); }}>{tc("acciones.otro_intento")}</button>{" "}
          <button type="button" className="chip" onClick={onVolver}>{tc("acciones.volver")}</button>
        </div>
      </div>
    );
  }

  const { contacto, resumen } = datos;
  const estado = ESTADOS.find((e) => e === contacto.estado_relacion) ?? "activo";
  const sumas = (m: Record<string, number>) =>
    Object.entries(m)
      .map(([moneda, n]) => dinero(n, moneda))
      .join(" + ") || "—";

  return (
    <>
      <div className="card">
        <button type="button" className="ghost-btn" onClick={onVolver} style={{ marginBottom: 8 }}>
          <ArrowLeft size={14} style={{ marginRight: 4 }} /> {t("ficha.contactos")}
        </button>

        <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
          <div className="card-title" style={{ marginBottom: 0 }}>{contacto.nombre}</div>
          <span className="chip">{t(`ficha.estado.${estado}`)}</span>
        </div>
        <div className="card-sub">
          {[contacto.empresa, contacto.telefono, contacto.email].filter(Boolean).join(" · ") || t("ficha.sin_datos")}
        </div>

        <div className="neg-resumen" style={{ marginTop: 12 }}>
          <div className="neg-resumen-card">
            <span>{t("ficha.ultimo")}</span>
            <strong>{fecha(resumen.ultimo_contacto)}</strong>
            <small>
              {resumen.sin_respuesta_dias !== null
                ? t("ficha.sin_respuesta", { dias: resumen.sin_respuesta_dias })
                : t("ficha.al_dia")}
            </small>
          </div>
          <div className="neg-resumen-card">
            <span>{t("ficha.proximo")}</span>
            <strong>{fecha(contacto.proxima_interaccion_en)}</strong>
            <small>{t("ficha.agendado", { agendado: contacto.proxima_interaccion_en ? "si" : "no" })}</small>
          </div>
          <div className="neg-resumen-card">
            <span>{t("ficha.compras")}</span>
            <strong>{resumen.ventas.cantidad}</strong>
            <small>{sumas(resumen.ventas.por_moneda)}</small>
          </div>
          <div className="neg-resumen-card">
            <span>{t("embudo.en_juego")}</span>
            <strong>{resumen.oportunidades_abiertas.cantidad}</strong>
            <small>{sumas(resumen.oportunidades_abiertas.por_moneda)}</small>
          </div>
        </div>
      </div>

      {datos.incompleto.length > 0 && (
        <div className="neg-load-error" role="alert">
          <div>
            <strong>{t("ficha.incompleto")}</strong>
            <p>{t("ficha.incompleto_detalle", { que: idioma === "es" ? datos.incompleto.join(", ") : "nada" })}</p>
            <button type="button" className="chip" onClick={() => void cargar()}>{tc("acciones.otro_intento")}</button>
          </div>
        </div>
      )}

      <div className="neg-nav" role="tablist" aria-label={t("ficha.secciones")}>
        {(
          [
            ["historial", t("ficha.historial")],
            ["oportunidades", t("ficha.oportunidades", { cantidad: datos.oportunidades.length })],
            ["datos", t("ficha.datos")],
          ] as const
        ).map(([clave, etiqueta]) => (
          <button
            key={clave}
            type="button"
            role="tab"
            aria-selected={seccion === clave}
            className={`neg-nav-item ${seccion === clave ? "active" : ""}`}
            onClick={() => setSeccion(clave)}
          >
            <span>{etiqueta}</span>
          </button>
        ))}
      </div>

      {seccion === "historial" && (
        <Historial datos={datos} plantillas={plantillas} contactoId={contactoId} onCambio={() => void cargar()} />
      )}
      {seccion === "oportunidades" && <Oportunidades lista={datos.oportunidades} />}
      {seccion === "datos" && <Editar contacto={contacto} equipo={equipo} onGuardado={() => void cargar()} />}
    </>
  );
}

// -------------------------------------------------------------------- historial

const ICONO: Record<EntradaHistorial["tipo"], string> = {
  mensaje_recibido: "←",
  mensaje_enviado: "→",
  mensaje_no_salio: "✕",
  actividad: "•",
  pendiente: "○",
  oportunidad_creada: "＋",
  oportunidad_ganada: "✓",
  oportunidad_perdida: "✗",
  venta: "₲",
};

function Historial({
  datos,
  plantillas,
  contactoId,
  onCambio,
}: {
  datos: Datos;
  plantillas: PlantillaWA[];
  contactoId: string;
  onCambio: () => void;
}) {
  const escribir = useFrases();
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const { delServidor } = useErrores();
  const fecha = useFecha();
  const { contacto } = datos;
  const [escribiendo, setEscribiendo] = useState(false);
  const [nota, setNota] = useState("");
  const [tipoNota, setTipoNota] = useState<"nota" | "llamada" | "reunion">("nota");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  async function anotar() {
    if (!nota.trim() || guardando) return;
    setGuardando(true);
    setError("");

    try {
      const r = await fetch("/api/crm/actividades", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contacto_id: contactoId, tipo: tipoNota, detalle: nota }),
      });
      const cuerpo = await r.json().catch(() => null);
      if (!r.ok) throw new Error(delServidor(cuerpo?.error, t("ficha.no_guardo_nota")));
      setNota("");
      onCambio();
    } catch (e) {
      setError(e instanceof Error && !(e instanceof TypeError) ? e.message : t("sin_red"));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <>
      <div className="card">
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="reco-btn" onClick={() => setEscribiendo((v) => !v)}>
            <MessageCircle size={14} style={{ marginRight: 6 }} />
            {t("ficha.escribirle")}
          </button>
          {contacto.telefono && (
            <a className="chip" href={`tel:${contacto.telefono}`} style={{ alignSelf: "center" }}>
              <Phone size={12} /> {t("llamar")}
            </a>
          )}
        </div>

        {escribiendo && (
          <ResponderWA
            contactoId={contactoId}
            nombre={contacto.nombre}
            plantillas={plantillas}
            bloqueado={datos.whatsapp.baja ? t("ficha.baja") : undefined}
            onEnviado={() => { setEscribiendo(false); onCambio(); }}
          />
        )}

        <div style={{ borderTop: "1px solid var(--line-soft)", marginTop: 12, paddingTop: 12 }}>
          <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
            {(["nota", "llamada", "reunion"] as const).map((tipo) => (
              <button key={tipo} type="button" className={`chip ${tipoNota === tipo ? "active" : ""}`} onClick={() => setTipoNota(tipo)}>
                {t("ficha.tipo", { tipo })}
              </button>
            ))}
          </div>
          <textarea
            className="neg-input"
            rows={2}
            maxLength={4000}
            placeholder={t("ficha.que_paso")}
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            style={{ width: "100%" }}
          />
          {error && <p className="neg-error" role="alert">{error}</p>}
          <button type="button" className="chip" disabled={guardando || !nota.trim()} onClick={anotar} style={{ marginTop: 6 }}>
            <StickyNote size={12} /> {guardando ? tc("acciones.guardando") : tc("acciones.anotar")}
          </button>
        </div>
      </div>

      <div className="card">
        <div className="card-title">{t("ficha.historia_con", { nombre: contacto.nombre })}</div>
        {datos.historial.length === 0 ? (
          <p className="empty-note">{t("ficha.sin_historia")}</p>
        ) : (
          <div className="neg-lista">
            {datos.historial.map((e) => (
              <div className="neg-fila" key={e.clave}>
                <div aria-hidden="true" style={{ width: 22, textAlign: "center", color: e.tipo === "mensaje_no_salio" ? "var(--danger, #b00020)" : "var(--muted)" }}>
                  {ICONO[e.tipo]}
                </div>
                <div className="neg-fila-texto">
                  <strong>{escribir(e.titulo)}</strong>
                  {e.detalle && <small>{typeof e.detalle === "string" ? e.detalle : escribir(e.detalle)}</small>}
                </div>
                <span className="neg-estado">{fecha(e.cuando)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

// ----------------------------------------------------------------- oportunidades

function Oportunidades({ lista }: { lista: OportunidadFicha[] }) {
  const t = useTranslations("crm");
  const { dinero, porcentaje } = useFormato();
  const nombreDeEtapa = useEtapas();
  const fecha = useFecha();
  if (lista.length === 0) {
    return (
      <div className="card">
        <p className="empty-note">{t("ficha.sin_oportunidades")}</p>
      </div>
    );
  }

  return (
    <div className="card">
      <div className="neg-lista">
        {lista.map((o) => (
          <div className="neg-fila" key={o.id}>
            <div className="neg-fila-texto">
              <strong>{o.titulo}</strong>
              <small>
                {[
                  o.producto_servicio,
                  o.monto > 0 ? dinero(o.monto, o.moneda) : t("ficha.sin_monto"),
                  typeof o.probabilidad === "number" ? t("probabilidad", { porcentaje: porcentaje(o.probabilidad, 0) }) : null,
                  o.proxima_accion_en ? t("ficha.paso", { fecha: fecha(o.proxima_accion_en) }) : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
            </div>
            <span className="neg-estado">{nombreDeEtapa(o.etapa)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------ datos

/**
 * Lo que hay que mandar: los datos de siempre, y los de la ficha SOLO si cambiaron. Así una base
 * a la que todavía le falta la v185 sigue guardando el teléfono o las notas, y solo avisa
 * que no puede cuando de verdad se le pidió cambiar algo de la ficha nueva.
 */
function cambiosDe(f: Record<string, string>, original: Contacto): Record<string, unknown> {
  const envio: Record<string, unknown> = {
    nombre: f.nombre,
    telefono: f.telefono,
    email: f.email,
    direccion: f.direccion,
    ciudad: f.ciudad,
    notas: f.notas,
  };

  if (f.empresa !== (original.empresa ?? "")) envio.empresa = f.empresa;
  if (f.estado_relacion !== (original.estado_relacion ?? "activo")) envio.estado_relacion = f.estado_relacion;
  // Vacío = sin fecha / sin responsable: el servidor lo entiende como «borrar».
  if (f.proxima_interaccion_en !== (original.proxima_interaccion_en ?? "")) envio.proxima_interaccion_en = f.proxima_interaccion_en || null;
  if (f.responsable_id !== (original.responsable_id ?? "")) envio.responsable_id = f.responsable_id || null;

  return envio;
}

function Editar({ contacto, equipo, onGuardado }: { contacto: Contacto; equipo: Miembro[]; onGuardado: () => void }) {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const { delServidor } = useErrores();
  const [f, setF] = useState({
    nombre: contacto.nombre,
    empresa: contacto.empresa ?? "",
    estado_relacion: contacto.estado_relacion ?? "activo",
    proxima_interaccion_en: contacto.proxima_interaccion_en ?? "",
    responsable_id: contacto.responsable_id ?? "",
    telefono: contacto.telefono ?? "",
    email: contacto.email ?? "",
    direccion: contacto.direccion ?? "",
    ciudad: contacto.ciudad ?? "",
    notas: contacto.notas ?? "",
  });
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [ok, setOk] = useState(false);

  const poner = (campo: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    setF((prev) => ({ ...prev, [campo]: e.target.value }));
    setOk(false);
  };

  async function guardar() {
    if (guardando || !f.nombre.trim()) return;
    setGuardando(true);
    setError("");

    try {
      const r = await fetch(`/api/erp/contactos/${contacto.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cambiosDe(f, contacto)),
      });
      const cuerpo = await r.json().catch(() => null);
      if (!r.ok) throw new Error(delServidor(cuerpo?.error, t("ficha.no_guardo")));
      setOk(true);
      onGuardado();
    } catch (e) {
      setError(e instanceof Error && !(e instanceof TypeError) ? e.message : t("sin_red"));
    } finally {
      setGuardando(false);
    }
  }

  const campo = (etiqueta: string, control: React.ReactNode) => (
    <label style={{ display: "block", marginBottom: 10 }}>
      <span style={{ display: "block", fontSize: 13, color: "var(--muted)", marginBottom: 3 }}>{etiqueta}</span>
      {control}
    </label>
  );

  return (
    <div className="card">
      {campo(t("contacto.nombre"), <input className="neg-input" style={{ width: "100%" }} maxLength={160} value={f.nombre} onChange={poner("nombre")} />)}
      {campo(t("ficha.donde_trabaja"), <input className="neg-input" style={{ width: "100%" }} maxLength={160} value={f.empresa} onChange={poner("empresa")} />)}
      {campo(
        t("ficha.relacion"),
        <select className="neg-input" style={{ width: "100%" }} value={f.estado_relacion} onChange={poner("estado_relacion")}>
          {ESTADOS.map((e) => (
            <option key={e} value={e}>{t(`ficha.estado.${e}`)}</option>
          ))}
        </select>,
      )}
      {campo(
        t("ficha.cuando"),
        <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <CalendarClock size={16} />
          <input className="neg-input" type="date" value={f.proxima_interaccion_en} onChange={poner("proxima_interaccion_en")} />
        </span>,
      )}
      {campo(
        t("ficha.quien"),
        <select className="neg-input" style={{ width: "100%" }} value={f.responsable_id} onChange={poner("responsable_id")}>
          <option value="">{t("ficha.sin_asignar")}</option>
          {equipo.map((m) => (
            <option key={m.id} value={m.id}>{m.yo ? t("ficha.yo", { nombre: m.nombre }) : m.nombre}</option>
          ))}
        </select>,
      )}
      {campo(t("contacto.telefono"), <input className="neg-input" style={{ width: "100%" }} maxLength={40} value={f.telefono} onChange={poner("telefono")} />)}
      {campo(t("ficha.email"), <input className="neg-input" style={{ width: "100%" }} type="email" maxLength={180} value={f.email} onChange={poner("email")} />)}
      {campo(t("contacto.direccion"), <input className="neg-input" style={{ width: "100%" }} maxLength={200} value={f.direccion} onChange={poner("direccion")} />)}
      {campo(t("contacto.ciudad"), <input className="neg-input" style={{ width: "100%" }} maxLength={80} value={f.ciudad} onChange={poner("ciudad")} />)}
      {campo(t("ficha.notas"), <textarea className="neg-input" style={{ width: "100%" }} rows={3} maxLength={2000} value={f.notas} onChange={poner("notas")} />)}

      {error && <p className="neg-error" role="alert">{error}</p>}
      {ok && <p className="prose" style={{ color: "var(--muted)" }}>{t("ficha.guardado")}</p>}

      <button type="button" className="reco-btn" disabled={guardando || !f.nombre.trim()} onClick={guardar}>
        {guardando ? tc("acciones.guardando") : t("ficha.guardar")}
      </button>
    </div>
  );
}
