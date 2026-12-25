"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CalendarClock, CalendarDays, Check, ChevronLeft, ChevronRight, Plus, Undo2 } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { diaCompleto, diaDeSemana, diaYMesCorto } from "@/lib/eos/fecha-corta";
import { hoyEnParaguay, sumarDias } from "@/lib/fecha";
import { nombreDelMes } from "@/lib/finanzas/formato";
import { enumerar } from "@/lib/regional/idiomas";
import {
  agruparPorDia,
  diasDeGrilla,
  mesDe,
  moverMes,
  type CategoriaAgenda,
  type EventoAgenda,
  type ResumenAgenda,
} from "@/lib/calendario/agenda";
import type { FuenteAgenda, TareaSinFecha } from "@/lib/calendario/fuentes";
import Confirmar from "./negocio/Confirmar";
import AvisosAgenda from "./calendario/AvisosAgenda";
import FormularioEvento, { type BorradorEvento } from "./calendario/FormularioEvento";
import SinFecha from "./calendario/SinFecha";
import { useFormato } from "./regional/ProveedorRegional";
import TextosDeSeccion from "./regional/TextosDeSeccion";
import { useErrores } from "./regional/useErrores";
import { useFrases } from "./regional/useFrases";

/**
 * El calendario: todo lo que tiene fecha, en un solo lugar.
 *
 * ============================================================
 * QUÉ JUNTA
 * ============================================================
 *
 * Lo que la persona anota a mano (citas, recordatorios, actividades,
 * seguimientos, trabajos) y lo que EOS ya sabe por las demás secciones: tareas y
 * cierres del CRM, cobros y pagos que vencen, ventas hechas, metas con fecha
 * límite, decisiones a revisar y las cuotas y tarjetas personales.
 *
 * Nada de eso se copia: la ruta `/api/calendario` lo lee de donde vive. Por eso
 * marcar una tarea como hecha desde acá la marca en el CRM, y al revés.
 *
 * ============================================================
 * LO QUE SE REPITE, Y LO QUE AVISA
 * ============================================================
 *
 * Un evento puede repetirse (cada día, semana, mes o año). Es UNA fila con su
 * regla; cada ocurrencia se calcula al leer y se marca hecha por separado.
 *
 * Cada mañana el cron diario avisa lo que la persona tiene ese día y el siguiente
 * (`lib/calendario/avisar-agenda.ts`). No avisa "30 minutos antes": corre una vez
 * por día. Está dicho en pantalla, en "Avisos de agenda", para que nadie confíe
 * en un aviso que el sistema no da.
 */

/** Un lunes cualquiera: de ahí salen los nombres de los días, de lunes a domingo. */
const UN_LUNES = "2026-01-05";

/** En el orden en que se ofrecen como filtro. */
const CATEGORIAS: CategoriaAgenda[] = [
  "agenda", "recordatorio", "seguimiento", "actividad", "cobro", "pago", "meta", "trabajo",
];

/** Cuántos eventos se dibujan dentro de una celda antes de "+N". */
const POR_CELDA = 3;

type Respuesta = {
  hoy: string;
  desde: string;
  hasta: string;
  modulos: { crm: boolean; erp: boolean; finanzas: boolean };
  eventos: EventoAgenda[];
  atrasados: EventoAgenda[];
  proximos: EventoAgenda[];
  sin_fecha: TareaSinFecha[];
  resumen: ResumenAgenda;
  fuentes_caidas: FuenteAgenda[];
};

/**
 * El id con el que la API de `/api/calendario` reconoce el evento: los propios
 * viajan sin prefijo; las tareas que EOS anotó desde el chat, con `tarea:`.
 */
function idParaApi(e: EventoAgenda): string {
  // Una ocurrencia de una serie lleva su día pegado (`<id>@<día>`): la API trabaja
  // con la SERIE, y el día viaja aparte cuando hace falta.
  const serie = e.id.split("@")[0];
  return e.origen === "tareas" ? serie : serie.replace(/^propio:/, "");
}

function enMayuscula(palabra: string): string {
  return palabra.charAt(0).toUpperCase() + palabra.slice(1);
}

/** Los que el calendario puede reabrir: los que son suyos o de las tareas del chat. */
function esReabrible(e: EventoAgenda): boolean {
  return e.origen === "propio" || e.origen === "tareas";
}

type Props = { onOpenChat?: () => void };

export default function CalendarioView(props: Props) {
  return (
    <TextosDeSeccion archivo="agenda">
      <Calendario {...props} />
    </TextosDeSeccion>
  );
}

function Calendario({ onOpenChat }: Props) {
  const t = useTranslations("agenda");
  const rotular = useRotulo();
  const tc = useTranslations("common.acciones");
  const idioma = useLocale();
  const { delServidor } = useErrores();
  const hoyLocal = hoyEnParaguay();

  const [mes, setMes] = useState(() => mesDe(hoyLocal));
  const [seleccionado, setSeleccionado] = useState(hoyLocal);
  const [datos, setDatos] = useState<Respuesta | null>(null);
  const [error, setError] = useState<"sesion_vencida" | "no_cargo" | null>(null);
  // El mes (`anio-mes`) para el que ya hubo una respuesta, buena o mala. Con esto
  // "cargando" es una CUENTA y no otro estado que hay que acordarse de prender
  // y apagar: se está cargando cuando se mira un mes que todavía no contestó.
  const [listoPara, setListoPara] = useState<string | null>(null);
  const [ocultas, setOcultas] = useState<Set<CategoriaAgenda>>(new Set());
  const [formulario, setFormulario] = useState<BorradorEvento | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [errorAccion, setErrorAccion] = useState("");

  // Si el usuario cambia de mes rápido, una respuesta lenta del mes anterior no
  // tiene que pisar la del actual.
  const pedido = useRef(0);

  const cargar = useCallback((anio: number, mesNumero: number) => {
    const numero = ++pedido.current;
    const grilla = diasDeGrilla(anio, mesNumero);

    // Con `.then` y no con `await`: es la forma en que el resto de las pantallas
    // cargan desde un efecto, y la que la regla de React sabe que no dispara
    // `setState` dentro del propio efecto.
    return fetch(`/api/calendario?desde=${grilla[0]}&hasta=${grilla[grilla.length - 1]}`, {
      cache: "no-store",
    })
      .then(async (respuesta) => {
        if (respuesta.status === 401) throw new Error("SESSION_EXPIRED");
        if (!respuesta.ok) throw new Error("CALENDAR_UNAVAILABLE");

        const cuerpo = (await respuesta.json()) as Respuesta;
        if (numero !== pedido.current) return;

        setDatos(cuerpo);
        setError(null);
      })
      .catch((err) => {
        if (numero !== pedido.current) return;

        console.error("No se pudo cargar el calendario:", err);
        setError(
          err instanceof Error && err.message === "SESSION_EXPIRED"
            ? "sesion_vencida"
            : "no_cargo",
        );
      })
      .finally(() => {
        if (numero === pedido.current) setListoPara(`${anio}-${mesNumero}`);
      });
  }, []);

  useEffect(() => {
    void cargar(mes.anio, mes.mes);
  }, [cargar, mes]);

  const cargando = listoPara !== `${mes.anio}-${mes.mes}`;

  const hoy = datos?.hoy ?? hoyLocal;

  const visibles = useMemo(
    () => (datos?.eventos ?? []).filter((e) => !ocultas.has(e.categoria)),
    [datos, ocultas],
  );
  const porDia = useMemo(() => agruparPorDia(visibles), [visibles]);
  const dias = useMemo(() => diasDeGrilla(mes.anio, mes.mes), [mes]);

  const delDia = porDia.get(seleccionado) ?? [];

  /** Cuántos eventos hay de cada categoría en la grilla: para los filtros. */
  const conteo = useMemo(() => {
    const c = new Map<CategoriaAgenda, number>();
    for (const e of datos?.eventos ?? []) c.set(e.categoria, (c.get(e.categoria) ?? 0) + 1);
    return c;
  }, [datos]);

  function irAMes(delta: number) {
    const siguiente = moverMes(mes.anio, mes.mes, delta);
    setMes(siguiente);
    setSeleccionado(`${siguiente.anio}-${String(siguiente.mes).padStart(2, "0")}-01`);
  }

  function irAHoy() {
    setMes(mesDe(hoy));
    setSeleccionado(hoy);
  }

  function irAlDia(fecha: string) {
    const destino = mesDe(fecha);
    if (destino.anio !== mes.anio || destino.mes !== mes.mes) setMes(destino);
    setSeleccionado(fecha);
  }

  function alternarCategoria(c: CategoriaAgenda) {
    setOcultas((previas) => {
      const nuevas = new Set(previas);
      if (nuevas.has(c)) nuevas.delete(c);
      else nuevas.add(c);
      return nuevas;
    });
  }

  function nuevoEvento(fecha: string) {
    setFormulario({
      titulo: "",
      categoria: "agenda",
      fecha,
      hora_inicio: "",
      hora_fin: "",
      contacto_nombre: "",
      detalle: "",
      repite: "",
      repite_hasta: "",
    });
  }

  function editar(e: EventoAgenda) {
    setFormulario({
      id: idParaApi(e),
      esTarea: e.origen === "tareas",
      titulo: e.titulo,
      categoria: e.categoria as BorradorEvento["categoria"],
      // Editar una serie edita la serie entera: la fecha es la de la PRIMERA vez, no
      // la de la ocurrencia que se tocó.
      fecha: e.serie_desde ?? e.fecha,
      hora_inicio: e.hora ?? "",
      hora_fin: e.hora_fin ?? "",
      contacto_nombre: e.contacto ?? "",
      detalle: e.detalle ?? "",
      repite: e.repite ?? "",
      repite_hasta: e.serie_hasta ?? "",
    });
  }

  function ponerFecha(t: TareaSinFecha) {
    setFormulario({
      id: t.id,
      esTarea: true,
      titulo: t.titulo,
      categoria: "recordatorio",
      fecha: hoy,
      hora_inicio: "",
      hora_fin: "",
      contacto_nombre: "",
      detalle: t.detalle ?? "",
      repite: "",
      repite_hasta: "",
    });
  }

  function tareaSinFechaHecha(t: TareaSinFecha) {
    return llamar(t.id, () =>
      fetch("/api/calendario", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: t.id, estado: "hecho" }),
      }),
    );
  }

  function borrarTareaSinFecha(t: TareaSinFecha) {
    return llamar(t.id, () => fetch(`/api/calendario?id=${encodeURIComponent(t.id)}`, { method: "DELETE" }));
  }

  async function llamar(clave: string, peticion: () => Promise<Response>) {
    setOcupado(clave);
    setErrorAccion("");

    try {
      const respuesta = await peticion();
      if (!respuesta.ok) {
        const cuerpo = await respuesta.json().catch(() => null);
        setErrorAccion(delServidor(cuerpo?.error, t("accion_fallo")));
        return;
      }
      await cargar(mes.anio, mes.mes);
    } catch {
      setErrorAccion(t("accion_fallo"));
    } finally {
      setOcupado(null);
    }
  }

  function cambiarEstado(e: EventoAgenda, estado: "hecho" | "pendiente") {
    if (esReabrible(e)) {
      return llamar(e.id, () =>
        fetch("/api/calendario", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          // `ocurrencia` solo viaja si el evento se repite: marca ESE día y deja
          // los demás como estaban.
          body: JSON.stringify({ id: idParaApi(e), estado, ...(e.ocurrencia ? { ocurrencia: e.ocurrencia } : {}) }),
        }),
      );
    }

    // Una tarea del CRM se completa con el mismo PATCH que usa el CRM: es la
    // misma fila, y así los dos lugares no pueden discrepar.
    return llamar(e.id, () =>
      fetch("/api/crm/actividades", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: e.id.replace(/^crm:/, ""), hecha: true }),
      }),
    );
  }

  function borrar(e: EventoAgenda) {
    return llamar(e.id, () =>
      fetch(`/api/calendario?id=${encodeURIComponent(idParaApi(e))}`, { method: "DELETE" }),
    );
  }

  const sinNada = !cargando && !error && datos !== null && datos.eventos.length === 0;

  return (
    <div className="view" id="view-calendario">
      <div className="page page-in">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
          <div className="page-header">
            <div className="page-eyebrow">{t("espacio")}</div>
            <div className="page-title">{t("titulo")}</div>
            <div className="page-sub">
              {t("sub")}
            </div>
          </div>
          <div className="cal-encabezado-acciones">
            <button type="button" className="reco-btn" onClick={() => nuevoEvento(seleccionado)}>
              <Plus size={14} /> {t("nuevo")}
            </button>
            {onOpenChat && (
              <button type="button" className="ghost-btn" onClick={onOpenChat}>
                {t("preguntar")}
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="neg-load-error" role="alert">
            <div>
              <strong>{t("no_vacio")}</strong>
              <p>{t(error)}</p>
              <button
                type="button"
                className="chip"
                onClick={() => {
                  setError(null);
                  void cargar(mes.anio, mes.mes);
                }}
              >
                {tc("otro_intento")}
              </button>
            </div>
          </div>
        )}

        {datos && datos.fuentes_caidas.length > 0 && (
          <div className="neg-load-error" role="status">
            <div>
              <strong>{t("falta.titulo")}</strong>
              <p>
                {t("falta.explica", {
                  fuentes: enumerar(datos.fuentes_caidas.map((f) => t(`falta.fuentes.${f}`)), idioma),
                })}
              </p>
            </div>
          </div>
        )}

        {datos && (
          <div className="cal-resumen" aria-label={t("resumen.titulo")}>
            <div className={`cal-resumen-card${datos.resumen.atrasados > 0 ? " es-alerta" : ""}`}>
              <AlertTriangle size={16} />
              <span>{t("resumen.atrasado")}</span>
              <strong>{datos.resumen.atrasados}</strong>
              <small>{t("resumen.vencidos", { cantidad: datos.resumen.atrasados })}</small>
            </div>
            <div className="cal-resumen-card">
              <CalendarClock size={16} />
              <span>{t("resumen.hoy")}</span>
              <strong>{datos.resumen.hoy}</strong>
              <small>{t("resumen.por_hacer", { cantidad: datos.resumen.hoy })}</small>
            </div>
            <div className="cal-resumen-card">
              <CalendarDays size={16} />
              <span>{t("resumen.proximos")}</span>
              <strong>{datos.resumen.proximos7}</strong>
              <small>{t("resumen.por_hacer", { cantidad: datos.resumen.proximos7 })}</small>
            </div>
          </div>
        )}

        {errorAccion && (
          <p className="neg-error" role="alert">
            {errorAccion}
          </p>
        )}

        {formulario && (
          <FormularioEvento
            key={formulario.id ?? "nuevo"}
            inicial={formulario}
            onCancelar={() => setFormulario(null)}
            onGuardado={(fecha) => {
              setFormulario(null);
              setSeleccionado(fecha);

              // Si el evento cae en otro mes, cambiar de mes ya dispara la carga.
              const destino = mesDe(fecha);
              if (destino.anio !== mes.anio || destino.mes !== mes.mes) setMes(destino);
              else void cargar(mes.anio, mes.mes);
            }}
          />
        )}

        <div className="card cal-card">
          <div className="cal-barra">
            <div className="cal-nav">
              <button type="button" className="cal-nav-btn" onClick={() => irAMes(-1)} aria-label={t("mes.anterior")}>
                <ChevronLeft size={16} />
              </button>
              <h2 className="cal-mes" aria-live="polite">
                {t("mes.nombre", {
                  mes: nombreDelMes(`${mes.anio}-${String(mes.mes).padStart(2, "0")}`, true, idioma),
                  anio: String(mes.anio),
                })}
              </h2>
              <button type="button" className="cal-nav-btn" onClick={() => irAMes(1)} aria-label={t("mes.siguiente")}>
                <ChevronRight size={16} />
              </button>
            </div>
            <button type="button" className="chip" onClick={irAHoy}>
              {t("resumen.hoy")}
            </button>
          </div>

          <div className="cal-filtros" role="group" aria-label={t("mostrar")}>
            {// Solo las que tienen algo, más las que se apagaron (para poder prenderlas de nuevo).
            CATEGORIAS.filter((c) => (conteo.get(c) ?? 0) > 0 || ocultas.has(c)).map((c) => (
              <button
                key={c}
                type="button"
                className={`cal-filtro cat-${c}${ocultas.has(c) ? " apagado" : ""}`}
                aria-pressed={!ocultas.has(c)}
                onClick={() => alternarCategoria(c)}
              >
                <span className="cal-punto" aria-hidden="true" />
                {t(`categorias.${c}`)}
                <small>{conteo.get(c) ?? 0}</small>
              </button>
            ))}
          </div>

          {cargando && !datos ? (
            <p className="empty-note">{t("cargando")}</p>
          ) : (
            <>
              <div className="cal-semana" aria-hidden="true">
                {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                  <span key={i}>{enMayuscula(diaDeSemana(sumarDias(UN_LUNES, i), idioma, "short"))}</span>
                ))}
              </div>

              <div className={`cal-grilla${cargando ? " cargando" : ""}`} role="grid" aria-label={t("mes.calendario")}>
                {dias.map((dia) => {
                  const lista = porDia.get(dia) ?? [];
                  const delMes = mesDe(dia).mes === mes.mes;
                  const clases = [
                    "cal-dia",
                    delMes ? "" : "fuera",
                    dia === hoy ? "es-hoy" : "",
                    dia === seleccionado ? "es-seleccionado" : "",
                  ]
                    .filter(Boolean)
                    .join(" ");

                  const atrasoEnElDia = lista.some((e) => e.estado === "pendiente" && e.fecha < hoy);

                  return (
                    <button
                      key={dia}
                      type="button"
                      role="gridcell"
                      className={clases}
                      onClick={() => setSeleccionado(dia)}
                      aria-label={t("dia_con_eventos", {
                        dia: diaCompleto(dia, idioma),
                        eventos: t("eventos", { cantidad: lista.length }),
                      })}
                      aria-selected={dia === seleccionado}
                    >
                      <span className="cal-num">{Number(dia.slice(8))}</span>
                      <span className="cal-chips">
                        {lista.slice(0, POR_CELDA).map((e) => (
                          <span
                            key={e.id}
                            className={`cal-chip cat-${e.categoria}${e.estado !== "pendiente" ? " terminado" : ""}${
                              atrasoEnElDia && e.estado === "pendiente" ? " atrasado" : ""
                            }`}
                          >
                            {rotular(e).titulo}
                          </span>
                        ))}
                        {lista.length > POR_CELDA && <span className="cal-mas">+{lista.length - POR_CELDA}</span>}
                      </span>
                      {lista.length > 0 && (
                        <span className="cal-puntos" aria-hidden="true">
                          {lista.slice(0, 4).map((e) => (
                            <span key={e.id} className={`cal-punto cat-${e.categoria}`} />
                          ))}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {sinNada && (
          <p className="empty-note">
            {t("mes_vacio")}
          </p>
        )}

        <div className="cal-columnas">
          <div className="card">
            <div className="cal-titulo-dia">
              <div>
                <div className="card-title cal-dia-titulo">
                  {diaCompleto(seleccionado, idioma)}
                </div>
                <div className="card-sub">
                  {delDia.length === 0
                    ? t("dia_vacio")
                    : t("eventos", { cantidad: delDia.length })}
                </div>
              </div>
              <button type="button" className="chip" onClick={() => nuevoEvento(seleccionado)}>
                <Plus size={12} /> {tc("agregar")}
              </button>
            </div>

            {delDia.length > 0 && (
              <ul className="cal-lista">
                {delDia.map((e) => (
                  <FilaEvento
                    key={e.id}
                    evento={e}
                    hoy={hoy}
                    ocupado={ocupado === e.id}
                    onCambiarEstado={cambiarEstado}
                    onEditar={editar}
                    onBorrar={borrar}
                  />
                ))}
              </ul>
            )}
          </div>

          <div className="cal-lateral">
            {datos && (
              <SinFecha
                tareas={datos.sin_fecha ?? []}
                ocupado={ocupado}
                onPonerFecha={ponerFecha}
                onHecho={tareaSinFechaHecha}
                onBorrar={borrarTareaSinFecha}
              />
            )}

            {datos && datos.atrasados.length > 0 && (
              <div className="card cal-alerta">
                <div className="card-title">{t("resumen.atrasado")}</div>
                <div className="card-sub">{t("atrasados_sub")}</div>
                <ul className="cal-lista compacta">
                  {datos.atrasados.slice(0, 8).map((e) => (
                    <li key={e.id}>
                      <button type="button" className="cal-salto" onClick={() => irAlDia(e.fecha)}>
                        <span className={`cal-punto cat-${e.categoria}`} aria-hidden="true" />
                        <span className="cal-salto-titulo">{rotular(e).titulo}</span>
                        <small>{diaYMesCorto(e.fecha, idioma)}</small>
                      </button>
                    </li>
                  ))}
                </ul>
                {datos.atrasados.length > 8 && (
                  <p className="empty-note">{t("y_mas", { cantidad: String(datos.atrasados.length - 8) })}</p>
                )}
              </div>
            )}

            <div className="card">
              <div className="card-title">{t("viene.titulo")}</div>
              <div className="card-sub">{t("viene.sub")}</div>
              {datos && datos.proximos.length > 0 ? (
                <ul className="cal-lista compacta">
                  {datos.proximos.slice(0, 10).map((e) => (
                    <li key={e.id}>
                      <button type="button" className="cal-salto" onClick={() => irAlDia(e.fecha)}>
                        <span className={`cal-punto cat-${e.categoria}`} aria-hidden="true" />
                        <span className="cal-salto-titulo">{rotular(e).titulo}</span>
                        <small>{e.fecha === hoy ? t("resumen.hoy") : diaYMesCorto(e.fecha, idioma)}</small>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="empty-note">{t("viene.nada")}</p>
              )}
            </div>
          </div>
        </div>

        <AvisosAgenda />
      </div>
    </div>
  );
}

/** Cómo se llama un evento en el idioma de la persona. Lo que escribió ella queda como está. */
function useRotulo() {
  const escribir = useFrases();
  return (e: EventoAgenda) => ({
    titulo: e.frases?.titulo ? escribir(e.frases.titulo) : e.titulo,
    detalle: e.frases?.detalle ? e.frases.detalle.map(escribir).join(" · ") : e.detalle,
  });
}

function FilaEvento({
  evento: e,
  hoy,
  ocupado,
  onCambiarEstado,
  onEditar,
  onBorrar,
}: {
  evento: EventoAgenda;
  hoy: string;
  ocupado: boolean;
  onCambiarEstado: (e: EventoAgenda, estado: "hecho" | "pendiente") => void;
  onEditar: (e: EventoAgenda) => void;
  onBorrar: (e: EventoAgenda) => void;
}) {
  const { titulo, detalle } = useRotulo()(e);
  const t = useTranslations("agenda");
  const tc = useTranslations("common.acciones");
  const { dinero } = useFormato();
  const atrasado = e.estado === "pendiente" && e.fecha < hoy;
  // Se marca hecho lo pendiente que se pueda completar (los propios, las tareas del
  // chat y las del CRM); se reabre lo hecho que sea propio o del chat. Una tarea del
  // CRM ya hecha no se reabre desde acá: eso es una decisión del CRM.
  const puedeHecho = e.estado === "pendiente" && e.completable;
  const puedeReabrir = e.estado === "hecho" && esReabrible(e);

  return (
    <li className={`cal-item cat-${e.categoria}${e.estado !== "pendiente" ? " terminado" : ""}`}>
      <div className="cal-item-cuerpo">
        <div className="cal-item-meta">
          <span className={`cal-etiqueta cat-${e.categoria}`}>{t(`categorias.${e.categoria}`)}</span>
          <span>{e.hora ? (e.hora_fin ? `${e.hora} – ${e.hora_fin}` : e.hora) : t("evento.todo_el_dia")}</span>
          {e.repite && <span className="cal-repite">↻ {t(`repite.${e.repite}`)}</span>}
          {atrasado && <span className="cal-atrasado">{t("resumen.atrasado")}</span>}
          {e.estado === "hecho" && <span className="cal-hecho">{t("evento.hecho")}</span>}
          {e.estado === "cancelado" && <span>{t("evento.cancelado")}</span>}
        </div>

        <div className="cal-item-titulo">{titulo}</div>

        {(e.contacto || e.monto !== null) && (
          <div className="cal-item-sub">
            {e.contacto && <span>{e.contacto}</span>}
            {e.monto !== null && <strong>{dinero(e.monto, e.moneda ?? "PYG")}</strong>}
          </div>
        )}

        {detalle && <div className="cal-item-detalle">{detalle}</div>}
      </div>

      <div className="cal-item-acciones">
        {puedeReabrir && (
          <button type="button" className="chip" disabled={ocupado} onClick={() => onCambiarEstado(e, "pendiente")}>
            <Undo2 size={12} /> {t("evento.reabrir")}
          </button>
        )}

        {puedeHecho && (
          <button type="button" className="chip" disabled={ocupado} onClick={() => onCambiarEstado(e, "hecho")}>
            <Check size={12} /> {t("evento.hecho")}
          </button>
        )}

        {e.editable && (
          <>
            <button type="button" className="chip" disabled={ocupado} onClick={() => onEditar(e)}>
              {tc("editar")}
            </button>
            <Confirmar
              etiqueta={tc("borrar")}
              consecuencia={
                e.repite
                  ? t("evento.borra_serie", { titulo })
                  : t("evento.borra", { titulo })
              }
              confirmar={t("evento.borrar")}
              peligro
              ocupado={ocupado}
              onConfirmar={() => onBorrar(e)}
            />
          </>
        )}
      </div>
    </li>
  );
}
