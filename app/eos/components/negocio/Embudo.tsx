"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CalendarDays, Check, Plus, RefreshCw, Target } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";
import { siguienteEtapa } from "@/lib/crm/embudo";
import { diaConAnio } from "@/lib/eos/fecha-corta";
import { hoyEnParaguay } from "@/lib/fecha";
import { leerCasilla, MontoIlegible } from "@/lib/regional/formato";
import type { Actividad, Contacto, Oportunidad } from "./tipos";
import { useFormato } from "../regional/ProveedorRegional";
import { useErrores } from "../regional/useErrores";
import { useEscape } from "../useEscape";
import { useEtapas } from "./useEtapas";
import ConfigurarEtapas, { type EtapaCfg } from "./ConfigurarEtapas";
import TarjetaOportunidad from "./TarjetaOportunidad";
import SoloEnWeb from "@/components/app-nativa/SoloEnWeb";

/**
 * El embudo y la agenda del CRM.
 *
 * ============================================================
 * DOS CIFRAS ARRIBA, NO UNA
 * ============================================================
 *
 * "En juego" es lo que suma el embudo entero. Es cierto y no significa nada
 * solo: un embudo con diez oportunidades nuevas de un millón dice "diez
 * millones" y no va a entrar nada parecido.
 *
 * "Esperado" pondera cada una por su etapa. Es la que se puede mirar sin
 * planificar sobre plata que no existe, y es la razón por la que este panel
 * muestra las dos: la primera para saber el tamaño de la cancha, la segunda
 * para decidir.
 *
 * ============================================================
 * MOVER UNA TARJETA ES UN CLIC
 * ============================================================
 *
 * Es la única operación que se hace todos los días. Si costara abrir un
 * formulario, elegir en un desplegable y guardar, el embudo dejaría de estar al
 * día en una semana — y un embudo desactualizado miente peor que no tenerlo.
 */

/*
 * ============================================================
 * Y UN EMBUDO POR MONEDA, NO UNO SOLO
 * ============================================================
 *
 * Antes había un único "en juego" con la moneda de la primera oportunidad de
 * la lista pegada al lado. Alcanzaba con tener una en dólares para que la cifra
 * dejara de existir: guaraníes sumados a dólares no dan nada. Ahora cada moneda
 * tiene su bloque, con la del negocio primero.
 *
 * Los conteos por etapa sí van juntos: "tres en propuesta" se puede contar
 * entre monedas porque no es plata, es cuántas hay.
 */
type EmbudoDeMoneda = {
  moneda: string;
  abiertas: number;
  en_juego: number;
  esperado: number;
  ganadas: number;
  ganado: number;
  por_etapa: { clave: string; etiqueta: string; cantidad: number; monto: number }[];
};

export default function Embudo({ contactos }: { contactos: Contacto[] }) {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const { dinero } = useFormato();
  const { delServidor } = useErrores();
  const nombreDeEtapa = useEtapas();
  const [oportunidades, setOportunidades] = useState<Oportunidad[]>([]);
  const [actividades, setActividades] = useState<Actividad[]>([]);
  const [embudos, setEmbudos] = useState<EmbudoDeMoneda[]>([]);
  const [sinModulo, setSinModulo] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState("");
  const [moviendo, setMoviendo] = useState<string | null>(null);
  // Cómo llama esta empresa a cada etapa (v185). Vacío = las de fábrica.
  const [etapasCfg, setEtapasCfg] = useState<EtapaCfg[]>([]);

  const cargar = useCallback(() => {
    return Promise.all([
      fetch("/api/crm/oportunidades", { cache: "no-store" }),
      fetch("/api/crm/actividades", { cache: "no-store" }),
    ])
      .then(async (respuestas) => {
        // 403 no es un error: es "no contrataste el CRM".
        if (respuestas.some((r) => r.status === 403)) {
          setSinModulo(true);
          return;
        }

        if (respuestas.some((r) => !r.ok)) {
          throw new Error("CRM_UNAVAILABLE");
        }

        setErrorCarga("");

        const [oportunidadesData, actividadesData] = await Promise.all(
          respuestas.map((r) => r.json().catch(() => null)),
        );

        setOportunidades(oportunidadesData?.oportunidades ?? []);
        setEmbudos(oportunidadesData?.embudos ?? []);
        setEtapasCfg(oportunidadesData?.etapas_config ?? []);
        setActividades(actividadesData?.actividades ?? []);
      })
      .catch((err) => {
        console.error("No se pudo cargar el embudo:", err);
        setErrorCarga("sin_datos");
      })
      .finally(() => setCargando(false));
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  async function mover(oportunidad: Oportunidad, etapa: string, motivo?: string) {
    if (moviendo) return;
    setMoviendo(oportunidad.id);
    setErrorCarga("");
    try {
      const respuesta = await fetch("/api/crm/oportunidades", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: oportunidad.id, etapa, ...(motivo ? { motivo_perdida: motivo } : {}) }),
      });
      const datos = await respuesta.json().catch(() => null);
      if (!respuesta.ok) throw new Error(delServidor(datos?.error, t("embudo.no_actualizo")));
      await cargar();
    } catch (err) {
      setErrorCarga(err instanceof Error && !(err instanceof TypeError) ? err.message : t("sin_red"));
    } finally {
      setMoviendo(null);
    }
  }

  if (sinModulo) {
    return (
      <div className="card">
        <div className="card-title">{t("embudo.aparte")}</div>
        <p className="prose">
          {t("embudo.aparte_detalle")}
        </p>
        <SoloEnWeb>
          <a className="reco-btn" href="/planes" style={{ display: "inline-flex", marginTop: 12 }}>
            {t("como_sumarlo")}
          </a>
        </SoloEnWeb>
      </div>
    );
  }

  if (cargando) return <p className="empty-note">{t("embudo.cargando")}</p>;

  if (errorCarga && oportunidades.length === 0) {
    return (
      <div className="card neg-empty-state" role="alert">
        <AlertCircle size={24} />
        <div>
          <div className="card-title">{t("embudo.no_cargo")}</div>
          <p className="card-sub">{t("embudo.no_cargo_detalle")}</p>
        </div>
        <button type="button" className="reco-btn" onClick={() => void cargar()}>
          <RefreshCw size={14} /> {tc("acciones.otro_intento")}
        </button>
      </div>
    );
  }

  // El nombre que la empresa le puso a la etapa; si no configuró nada, el de siempre.
  const etiqueta = (clave: string) => nombreDeEtapa(clave, etapasCfg.find((e) => e.clave === clave)?.etiqueta);

  // Las columnas, en el orden de la empresa. Una etapa OCULTA que todavía tiene oportunidades
  // se sigue mostrando: ocultarla no las borra, y que desaparezcan tarjetas sería peor.
  const columnas = (etapasCfg.length > 0 ? etapasCfg.map((e) => e.clave) : ["nueva", "contactado", "propuesta", "negociacion", "ganada", "perdida"]).filter(
    (clave) => etapasCfg.find((e) => e.clave === clave)?.visible !== false || oportunidades.some((o) => o.etapa === clave),
  );

  // A dónde va con un clic: la siguiente etapa VISIBLE según el orden de la empresa.
  const siguiente = (actual: string) => {
    if (etapasCfg.length === 0) {
      const clave = siguienteEtapa(actual);
      return { clave, etiqueta: etiqueta(clave) };
    }
    const orden = etapasCfg.map((e) => e.clave);
    const desde = orden.indexOf(actual);
    const proxima = orden.slice(desde + 1).find((c) => etapasCfg.find((e) => e.clave === c)?.visible !== false && c !== "perdida") ?? "ganada";
    return { clave: proxima, etiqueta: etiqueta(proxima) };
  };

  const hoy = hoyEnParaguay();

  const abiertasTotales = embudos.reduce((t, e) => t + e.abiertas, 0);
  const variasMonedas = embudos.length > 1;

  // Los conteos por etapa se suman entre monedas: son cuántas hay, no plata.
  const etapas = (embudos[0]?.por_etapa ?? []).map((etapa) => ({
    ...etapa,
    cantidad: embudos.reduce(
      (t, e) => t + (e.por_etapa.find((x) => x.clave === etapa.clave)?.cantidad ?? 0),
      0,
    ),
  }));

  return (
    <>
      {abiertasTotales > 0 && (
        <div className="card">
          <div className="card-title">{t("embudo.titulo")}</div>
          <div className="card-sub">
            {t("embudo.abiertas", { cantidad: abiertasTotales, monedas: embudos.length })}
          </div>

          {embudos.map((e) => (
            <div key={e.moneda}>
              {/* El nombre de la moneda solo aparece si hay más de una: con una
                  sola sería ruido, con dos es la diferencia entre entender y no. */}
              {variasMonedas && (
                <div className="card-sub" style={{ marginTop: 14, fontWeight: 600 }}>
                  {e.moneda}
                </div>
              )}

              <div className="kpi-grid" style={{ marginTop: 10 }}>
                <div className="kpi-card">
                  <div className="l">{t("embudo.en_juego")}</div>
                  <div className="v">{dinero(e.en_juego, e.moneda)}</div>
                  <div className="d">{t("embudo.en_juego_detalle")}</div>
                </div>
                <div className="kpi-card">
                  <div className="l">{t("embudo.esperado")}</div>
                  <div className="v">{dinero(e.esperado, e.moneda)}</div>
                  <div className="d">{t("embudo.esperado_detalle")}</div>
                </div>
                <div className="kpi-card">
                  <div className="l">{t("embudo.ganado")}</div>
                  <div className="v">{dinero(e.ganado, e.moneda)}</div>
                  <div className="d">
                    {t("embudo.cerradas", { cantidad: e.ganadas })}
                  </div>
                </div>
              </div>
            </div>
          ))}

          {/* Una etapa vacía también informa: "no hay nada en propuesta"
              explica por qué el mes que viene va a estar flojo. */}
          <div className="neg-etapas">
            {etapas
              .filter((e) => e.clave !== "perdida")
              .map((e) => (
                <div className="neg-etapa" key={e.clave}>
                  <span className="neg-etapa-nombre">{etiqueta(e.clave)}</span>
                  <span className="neg-etapa-cantidad">{e.cantidad}</span>
                </div>
              ))}
          </div>
        </div>
      )}

      {errorCarga && (
        <p className="neg-error" role="alert">{errorCarga === "sin_datos" ? t("embudo.sin_datos") : errorCarga}</p>
      )}

      <NuevaOportunidad contactos={contactos} onCreada={() => void cargar()} />

      <div className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <div className="card-title" style={{ marginBottom: 0 }}>{t("embudo.oportunidades")}</div>
        </div>
        <ConfigurarEtapas key={JSON.stringify(etapasCfg)} etapas={etapasCfg} onGuardado={() => void cargar()} />

        {oportunidades.length === 0 ? (
          <div className="neg-empty-state">
            <Target size={28} />
            <div>
              <strong>{t("embudo.primera")}</strong>
              <p>{t("embudo.primera_detalle")}</p>
            </div>
          </div>
        ) : (
          <div className="crm-pipeline" aria-label={t("embudo.nombre")}>
            {columnas.map((etapa) => {
              const deEtapa = oportunidades.filter((o) => o.etapa === etapa);
              return (
                <section className="crm-columna" key={etapa}>
                  <header>
                    <span>{etiqueta(etapa)}</span>
                    <strong>{deEtapa.length}</strong>
                  </header>
                  <div className="crm-columna-lista">
                  {deEtapa.length === 0 && <p className="crm-columna-vacia">{t("embudo.columna_vacia")}</p>}
                  {deEtapa.map((o) => (
                    <TarjetaOportunidad
                      key={o.id}
                      oportunidad={o}
                      hoy={hoy}
                      moviendo={moviendo === o.id}
                      siguiente={siguiente(o.etapa)}
                      onMover={(etapa, motivo) => void mover(o, etapa, motivo)}
                      onGuardado={() => void cargar()}
                    />
                  ))}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>

      <Agenda actividades={actividades} contactos={contactos} onCambio={() => void cargar()} />
    </>
  );
}

function NuevaOportunidad({
  contactos,
  onCreada,
}: {
  contactos: Contacto[];
  onCreada: () => void;
}) {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const formato = useFormato();
  const { deGuardado, delServidor } = useErrores();
  const [abierto, setAbierto] = useState(false);

  useEscape(abierto, () => setAbierto(false));
  const [titulo, setTitulo] = useState("");
  const [monto, setMonto] = useState("");
  const [detalle, setDetalle] = useState("");
  const [moneda, setMoneda] = useState("PYG");
  const [contactoId, setContactoId] = useState("");
  const [cierre, setCierre] = useState("");
  const [producto, setProducto] = useState("");
  const [probabilidad, setProbabilidad] = useState("");
  const [proximo, setProximo] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  async function guardar() {
    if (!titulo.trim() || guardando) return;

    setGuardando(true);
    setError("");

    try {
      const respuesta = await fetch("/api/crm/oportunidades", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          titulo,
          detalle,
          monto: leerCasilla(formato, monto, moneda) ?? 0,
          moneda,
          contacto_id: contactoId || null,
          cierre_estimado: cierre || null,
          // Solo si los completó: vacío es «sin estimar», no cero.
          ...(producto.trim() ? { producto_servicio: producto } : {}),
          ...(probabilidad !== "" ? { probabilidad: Number(probabilidad) } : {}),
          ...(proximo ? { proxima_accion_en: proximo } : {}),
        }),
      });

      const resultado = await respuesta.json().catch(() => null);
      if (!respuesta.ok) throw new Error(delServidor(resultado?.error, t("no_guardo")));

      setTitulo("");
      setMonto("");
      setDetalle("");
      setCierre("");
      setProducto("");
      setProbabilidad("");
      setProximo("");
      setAbierto(false);
      onCreada();
    } catch (err) {
      setError(
        err instanceof MontoIlegible
          ? deGuardado(err)
          : err instanceof Error && !(err instanceof TypeError)
            ? err.message
            : t("sin_red"),
      );
    } finally {
      setGuardando(false);
    }
  }

  if (!abierto) {
    return (
      <div className="card">
        <button type="button" className="reco-btn" onClick={() => setAbierto(true)}>
          <Plus size={14} /> {t("nueva.titulo")}
        </button>
      </div>
    );
  }

  return (
    <div className="card">
      <div className="card-title">{t("nueva.titulo")}</div>

      <div className="neg-form">
        <label className="neg-field">
          <span>{t("nueva.oportunidad")}</span>
        <input
          className="neg-input"
          placeholder={t("nueva.que_se_negocia")}
          value={titulo}
          maxLength={200}
          onChange={(e) => setTitulo(e.target.value)}
        />
        </label>
        <label className="neg-field neg-field-wide">
          <span>{t("nueva.detalle")}</span>
          <input className="neg-input" placeholder={t("nueva.detalle_ejemplo")} value={detalle} maxLength={2000} onChange={(e) => setDetalle(e.target.value)} />
        </label>
        <label className="neg-field">
          <span>{t("nueva.valor")}</span>
        <input
          className="neg-input"
          placeholder={t("nueva.monto")}
          inputMode="decimal"
          value={monto}
          onChange={(e) => setMonto(e.target.value)}
        />
        </label>
        <label className="neg-field neg-field-small">
          <span>{t("nueva.moneda")}</span>
          <select className="neg-input" value={moneda} onChange={(e) => setMoneda(e.target.value)}>
            <option value="PYG">{t("nueva.guaranies")}</option><option value="USD">{t("nueva.dolares")}</option>
          </select>
        </label>
        <label className="neg-field">
          <span>{t("nueva.cliente")}</span>
        <select
          className="neg-input"
          value={contactoId}
          onChange={(e) => setContactoId(e.target.value)}
        >
          <option value="">{t("sin_cliente")}</option>
          {contactos.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
            </option>
          ))}
        </select>
        </label>
        <label className="neg-field">
          <span>{t("que_se_vende")}</span>
          <input className="neg-input" placeholder={t("nueva.producto")} value={producto} maxLength={200} onChange={(e) => setProducto(e.target.value)} />
        </label>
        <label className="neg-field neg-field-small">
          <span>{t("nueva.probabilidad")}</span>
          <input
            className="neg-input"
            placeholder={t("nueva.sin_estimar")}
            inputMode="numeric"
            value={probabilidad}
            onChange={(e) => setProbabilidad(e.target.value.replace(/[^0-9]/g, "").slice(0, 3))}
          />
        </label>
        <label className="neg-field">
          <span>{t("proximo_paso")}</span>
          <input className="neg-input" type="date" value={proximo} onChange={(e) => setProximo(e.target.value)} />
        </label>
        <label className="neg-field">
          <span>{t("nueva.cierre")}</span>
        <input
          className="neg-input"
          type="date"
          value={cierre}
          onChange={(e) => setCierre(e.target.value)}
        />
        </label>
      </div>

      {error && <p className="neg-error" role="alert">{error}</p>}

      <div className="chip-row">
        <button type="button" className="reco-btn" disabled={guardando} onClick={guardar}>
          {guardando ? tc("acciones.guardando") : tc("acciones.agregar")}
        </button>
        <button type="button" className="chip" onClick={() => setAbierto(false)}>
          {tc("acciones.cancelar")}
        </button>
      </div>
    </div>
  );
}

/**
 * Lo que se habló y lo que falta hacer, en una sola lista.
 *
 * El usuario no piensa en dos listas: piensa en "lo del cliente". Una llamada
 * que ya ocurrió y un "llamarlo el martes" son la misma cosa vista desde dos
 * momentos, y separarlas obliga a decidir dónde va cada apunte antes de
 * escribirlo — que es la decisión chiquita, repetida veinte veces por día, que
 * hace que la gente deje de anotar.
 */
function Agenda({
  actividades,
  contactos,
  onCambio,
}: {
  actividades: Actividad[];
  contactos: Contacto[];
  onCambio: () => void;
}) {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const idioma = useLocale();
  const { delServidor } = useErrores();
  const [detalle, setDetalle] = useState("");
  const [contactoId, setContactoId] = useState("");
  const [esTarea, setEsTarea] = useState(false);
  const [fecha, setFecha] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  async function guardar() {
    if (!detalle.trim() || guardando) return;

    setGuardando(true);
    setError("");

    try {
      const respuesta = await fetch("/api/crm/actividades", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          detalle,
          contacto_id: contactoId || null,
          tipo: esTarea ? "tarea" : "nota",
          fecha: fecha || undefined,
        }),
      });
      const datos = await respuesta.json().catch(() => null);
      if (!respuesta.ok) throw new Error(delServidor(datos?.error, t("anotar.no_guardo")));

      setDetalle("");
      setFecha("");
      onCambio();
    } catch (err) {
      setError(err instanceof Error && !(err instanceof TypeError) ? err.message : t("sin_red"));
    } finally {
      setGuardando(false);
    }
  }

  async function marcar(actividad: Actividad) {
    setError("");
    const respuesta = await fetch("/api/crm/actividades", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: actividad.id, hecha: !actividad.hecha }),
    });
    if (respuesta.ok) onCambio();
    else setError(t("anotar.no_actualizo"));
  }

  return (
    <div className="card">
      <div className="card-title">{t("anotar.titulo")}</div>
      <div className="card-sub">{t("anotar.detalle")}</div>

      <div className="neg-form">
        <input
          className="neg-input"
          placeholder={t(esTarea ? "anotar.que_hacer" : "anotar.que_se_hablo")}
          value={detalle}
          maxLength={4000}
          onChange={(e) => setDetalle(e.target.value)}
        />
        <select
          className="neg-input"
          value={contactoId}
          onChange={(e) => setContactoId(e.target.value)}
        >
          <option value="">{t("sin_cliente")}</option>
          {contactos.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
            </option>
          ))}
        </select>
        <label className="neg-check">
          <input
            type="checkbox"
            checked={esTarea}
            onChange={(e) => setEsTarea(e.target.checked)}
          />
          {t("anotar.pendiente")}
        </label>
        {esTarea && (
          <input
            className="neg-input"
            type="date"
            value={fecha}
            onChange={(e) => setFecha(e.target.value)}
          />
        )}
        <button type="button" className="reco-btn" disabled={guardando} onClick={guardar}>
          {guardando ? tc("acciones.guardando") : tc("acciones.anotar")}
        </button>
      </div>

      {error && <p className="neg-error" role="alert">{error}</p>}

      {actividades.length === 0 ? (
        <div className="neg-empty-state compact">
          <CalendarDays size={22} />
          <p>{t("anotar.vacio")}</p>
        </div>
      ) : (
        <div className="neg-lista">
          {actividades.map((a) => (
            <div className="neg-fila" key={a.id}>
              <button
                type="button"
                className={`p-check ${a.hecha ? "done" : ""}`}
                onClick={() => marcar(a)}
                aria-label={t("anotar.marcar", { hecha: a.hecha ? "si" : "no" })}
              >
                {a.hecha && <Check size={12} />}
              </button>

              <div className="neg-fila-texto">
                <strong style={{ fontWeight: a.hecha ? 500 : 700 }}>{a.detalle}</strong>
                <small>
                  {a.contacto?.nombre ? `${a.contacto.nombre} · ` : ""}
                  {diaConAnio(a.fecha, idioma)}
                </small>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

