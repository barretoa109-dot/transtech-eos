"use client";

import { useState, type CSSProperties } from "react";
import { ChartPie, ChevronLeft, ChevronRight, Plus, WifiOff } from "lucide-react";
import { useFormatter, useTranslations } from "use-intl";

import { hoyEnParaguay } from "@/lib/fecha";
import type { Espacio } from "../espacios";
import { NegocioSinLeer, SinGestion } from "../NegocioView";
import { useFormato } from "../regional/ProveedorRegional";
import { useCategoria } from "../regional/useCategoria";
import Hoja from "../shell/Hoja";
import { Grupo, NumeroGrande, plata } from "../shell/piezas";
import EditarPartida from "./EditarPartida";
import { esDelMes, usePresupuesto, type Detalle, type Falla, type FilaComparada, type Partida } from "./usePresupuesto";

type Renglon = Partida & FilaComparada & { conDetalle: boolean };

/** Primero lo que pide atención; el resto, en el orden que eligió la persona. */
const URGENCIA: Record<FilaComparada["estado"], number> = { pasado: 0, cerca: 1, bien: 2 };

function renglones({ partidas, comparado }: Detalle, clase: Partida["clase"]): Renglon[] {
  const filas = new Map(comparado.map((f) => [f.partida_id, f]));
  return partidas
    .filter((p) => p.padre_id === null && p.clase === clase)
    .flatMap((p) => {
      const fila = filas.get(p.id);
      return fila ? [{ ...p, ...fila, conDetalle: partidas.some((h) => h.padre_id === p.id) }] : [];
    })
    .sort((a, b) => (clase === "gasto" ? URGENCIA[a.estado] - URGENCIA[b.estado] : 0) || a.orden - b.orden);
}

const TEXTO_FALLA = {
  no_se_guardo: "estados.no_se_guardo",
  sin_historial: "vacio.sin_historial",
  repetida: "editar.repetida",
  cambio: "estados.cambio",
} as const satisfies Record<Falla, string>;

const diasHasta = (desde: string, hasta: string) => Math.round((Date.parse(hasta) - Date.parse(desde)) / 86_400_000);

const sumar = (lista: Renglon[], campo: "previsto" | "real") => lista.reduce((total, r) => total + r[campo], 0);

/** La vista General: lo previsto contra lo real, por categoría. */
export default function Presupuestos({ espacio }: { espacio: Espacio }) {
  const t = useTranslations("budgets");
  const tc = useTranslations("common");
  const palabras = useFormatter();
  const f = useFormato();
  const categoria = useCategoria();
  const { carga, reintentar, verMes, crear, activar, borrar, sumar: agregar, cambiar, quitar } = usePresupuesto(espacio);
  /** La partida que muestra la hoja, o una nueva. Sigue puesta mientras la hoja baja. */
  const [abierta, setAbierta] = useState<Renglon | "nueva">("nueva");
  const [hoja, setHoja] = useState(false);
  const [falla, setFalla] = useState<Falla | null>(null);
  const [porBorrar, setPorBorrar] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  if (carga.tipo === "cargando") return <Cargando texto={tc("estados.cargando")} />;
  if (carga.tipo === "sin_modulo") return <SinGestion />;
  if (carga.tipo === "sin_permiso") return <p className="eo-vacio">{t("estados.sin_permiso")}</p>;
  if (carga.tipo === "error") {
    if (!carga.sinConexion) return <NegocioSinLeer error={t("estados.error")} onReintentar={reintentar} />;
    return (
      <div className="eo-nada" role="alert">
        <WifiOff size={28} />
        <p>{t("estados.sin_conexion")}</p>
        <button type="button" className="eo-ver" onClick={reintentar}>
          {tc("acciones.reintentar")}
        </button>
      </div>
    );
  }

  const { permiso, meses, detalle, viejo, leidoA } = carga;
  const hoy = hoyEnParaguay();
  /** Solo para mostrar: al guardar viaja `nombre` como está. */
  const nombreDe = (r: Renglon) => (r.clave_nombre ? categoria(r.clave_nombre, r.nombre) : r.nombre);
  const nombreMes = (iso: string) =>
    palabras.dateTime(new Date(`${iso.slice(0, 7)}-01T00:00:00Z`), { month: "long", year: "numeric", timeZone: "UTC" });
  /** Sin el año, donde ya se sabe de cuál se habla. */
  const soloMes = (iso: string) =>
    palabras.dateTime(new Date(`${iso.slice(0, 7)}-01T00:00:00Z`), { month: "long", timeZone: "UTC" });
  // Con datos viejos se mira, pero un cambio se haría sobre algo que quizás ya no es así.
  const puede = permiso === "editar" && viejo === null;

  async function hacer(tarea: () => Promise<Falla | null>): Promise<boolean> {
    if (ocupado) return false;
    setFalla(null);
    setOcupado(true);
    const resultado = await tarea();
    setFalla(resultado);
    setOcupado(false);
    return resultado === null;
  }

  const desde = detalle?.presupuesto.desde ?? `${hoy.slice(0, 7)}-01`;
  const anterior = meses.filter((p) => p.desde < desde).at(-1);
  const siguiente = meses.find((p) => p.desde > desde);

  const cabeza = (
    <>
      {espacio === "negocio" ? <h2 className="ps-negocio">{t("negocio")}</h2> : null}
      {viejo ? (
        <p className="ps-viejo" role="status">
          <WifiOff size={18} />
          {t(viejo === "sin_conexion" ? "estados.viejo" : "estados.no_actualizo", {
            hora: palabras.dateTime(leidoA, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
          })}
        </p>
      ) : null}
      <div className="ps-mes">
        <button
          type="button"
          disabled={!anterior}
          aria-label={anterior ? t("mes.anterior", { mes: nombreMes(anterior.desde) }) : undefined}
          onClick={() => anterior && verMes(anterior.id)}
        >
          <ChevronLeft size={20} />
        </button>
        <b>{nombreMes(desde)}</b>
        <button
          type="button"
          // Desde un mes viejo siempre se puede volver a este, tenga presupuesto o no.
          disabled={!siguiente && desde.slice(0, 7) >= hoy.slice(0, 7)}
          aria-label={t("mes.siguiente", { mes: nombreMes(siguiente?.desde ?? hoy) })}
          onClick={() => verMes(siguiente && !esDelMes(siguiente, hoy) ? siguiente.id : null)}
        >
          <ChevronRight size={20} />
        </button>
      </div>
    </>
  );

  const aviso = falla ? (
    <p className={`eo-nota${falla === "sin_historial" ? "" : " eo-error"}`} role="alert">
      {t(TEXTO_FALLA[falla])}
    </p>
  ) : null;

  if (!detalle) {
    return (
      <div className="ps">
        {cabeza}
        <div className="eo-nada">
          <ChartPie size={28} />
          <b>{t("vacio.titulo", { mes: soloMes(hoy) })}</b>
          <p>{t(permiso === "editar" ? "vacio.ayuda" : "vacio.ayuda_ver")}</p>
          {aviso}
          {puede ? (
            <div className="ps-empezar">
              {falla === "sin_historial" ? null : (
                <button type="button" className="eo-boton" disabled={ocupado} onClick={() => void hacer(() => crear({ desde: "propuesta" }))}>
                  {t("vacio.proponer")}
                </button>
              )}
              {anterior ? (
                <button
                  type="button"
                  className="eo-boton segundo"
                  disabled={ocupado}
                  onClick={() => void hacer(() => crear({ desde: "copia", copiado_de: anterior.id }))}
                >
                  {t("vacio.copiar", { mes: soloMes(anterior.desde) })}
                </button>
              ) : null}
              <button type="button" className="eo-ver" disabled={ocupado} onClick={() => void hacer(() => crear({ desde: "cero" }))}>
                {t("vacio.cero")}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  const { presupuesto, sin_presupuestar: afuera } = detalle;
  const { moneda } = presupuesto;
  const dinero = (n: number) => f.dinero(n, moneda);
  const gastos = renglones(detalle, "gasto");
  const ingresos = renglones(detalle, "ingreso");
  const previsto = sumar(gastos, "previsto");
  const real = sumar(gastos, "real") + afuera.gasto;
  const queda = previsto - real;
  const esteMes = esDelMes(presupuesto, hoy);
  // El mes que ya pasó queda como se armó.
  const editable = puede && presupuesto.estado !== "cerrado" && presupuesto.hasta >= hoy;
  const otras = detalle.otras_monedas.filter((o) => o.gasto > 0);

  const abrir = (r: Renglon | "nueva") => {
    setFalla(null);
    setAbierta(r);
    setHoja(true);
  };

  const fila = (r: Renglon) => {
    const pct = r.consumido_pct ?? (r.real > 0 ? 100 : 0);
    const ingreso = r.clase === "ingreso";
    const resta = r.previsto - r.real;
    const texto = ingreso
      ? resta > 0
        ? t("fila.falta_entrar", { monto: dinero(resta) })
        : resta < 0
          ? t("fila.entro_de_mas", { monto: dinero(-resta) })
          : t("fila.entro")
      : resta < 0
        ? t("fila.pasado", { monto: dinero(-resta) })
        : resta === 0
          ? t("fila.justo")
          : r.estado === "cerca"
            ? t("fila.cerca", { pct: f.porcentaje(pct, 0), monto: dinero(resta) })
            : t("fila.queda", { monto: dinero(resta) });
    const adentro = (
      <>
        <span className="ps-renglon">
          <b>{nombreDe(r)}</b>
          <span className="eo-plata">{t("fila.de", { real: dinero(r.real), previsto: dinero(r.previsto) })}</span>
        </span>
        <Barra
          pct={pct}
          estado={ingreso ? "bien" : r.estado}
          etiqueta={t(ingreso ? "fila.barra_ingreso" : "fila.barra", { pct: f.porcentaje(pct, 0), nombre: nombreDe(r) })}
        />
        <small>{texto}</small>
      </>
    );
    const clase = `ps-fila ${ingreso ? "bien" : r.estado}`;
    return editable ? (
      <button key={r.id} type="button" className={clase} onClick={() => abrir(r)}>
        {adentro}
      </button>
    ) : (
      <div key={r.id} className={clase}>
        {adentro}
      </div>
    );
  };

  return (
    <div className="ps">
      {cabeza}

      <section className="ps-total">
        <h2>{t(previsto === 0 ? "numero.sin_topes" : queda < 0 ? "numero.pasado" : "numero.queda")}</h2>
        <NumeroGrande valor={previsto === 0 ? real : Math.abs(queda)} moneda={moneda} />
        {previsto > 0 ? (
          <Barra
            pct={(real / previsto) * 100}
            estado={queda < 0 ? "pasado" : "bien"}
            etiqueta={t("fila.barra", { pct: f.porcentaje((real / previsto) * 100, 0), nombre: nombreMes(desde) })}
          />
        ) : null}
        <p>
          {previsto > 0 ? <span>{t.rich("numero.gastaste", { real: dinero(real), previsto: dinero(previsto), plata })}</span> : null}
          <span>{esteMes ? t("numero.dias", { n: diasHasta(hoy, presupuesto.hasta) }) : presupuesto.hasta < hoy ? t("numero.cerrado") : null}</span>
        </p>
      </section>

      {presupuesto.estado === "borrador" && detalle.partidas.length > 0 ? (
        <section className="ps-propuesta">
          <b>{t("propuesta.titulo")}</b>
          <p>{t("propuesta.ayuda")}</p>
          {puede ? (
            <button type="button" className="eo-boton" disabled={ocupado} onClick={() => void hacer(activar)}>
              {t("propuesta.usar")}
            </button>
          ) : null}
        </section>
      ) : null}

      {hoja || porBorrar ? null : aviso}
      {permiso === "ver" ? <p className="eo-nota">{t("estados.solo_ver")}</p> : null}

      {gastos.length === 0 && ingresos.length === 0 ? (
        <div className="eo-nada">
          <ChartPie size={28} />
          <b>{t("cero.titulo")}</b>
          <p>{t("cero.ayuda")}</p>
        </div>
      ) : null}

      {otras.length > 0 ? (
        <p className="eo-nota">
          {t("otras_monedas", { montos: palabras.list(otras.map((o) => f.dinero(o.gasto, o.moneda))) })}
        </p>
      ) : null}

      <div className="ps-grupos">
        {gastos.length > 0 || afuera.gasto > 0 ? (
          <Grupo titulo={t("grupos.gastos")}>
            {gastos.map(fila)}
            {afuera.gasto > 0 ? (
              <div className="ps-fila afuera">
                <span className="ps-renglon">
                  <b>{t("sin_presupuestar.titulo")}</b>
                  <span className="eo-plata">{dinero(afuera.gasto)}</span>
                </span>
                <small>{t("sin_presupuestar.gasto")}</small>
              </div>
            ) : null}
          </Grupo>
        ) : null}
        {ingresos.length > 0 ? <Grupo titulo={t("grupos.ingresos")}>{ingresos.map(fila)}</Grupo> : null}
      </div>

      {editable ? (
        <button type="button" className="eo-boton segundo ps-sumar" onClick={() => abrir("nueva")}>
          <Plus size={20} /> {t("editar.sumar")}
        </button>
      ) : null}

      {editable && esteMes ? (
        porBorrar ? (
          <section className="ps-borrar" role="group" aria-label={t("borrar.boton")}>
            <p>{t("borrar.ayuda", { mes: soloMes(desde) })}</p>
            {aviso}
            <button
              type="button"
              className="ps-quitar"
              disabled={ocupado}
              onClick={async () => {
                if (await hacer(borrar)) setPorBorrar(false);
              }}
            >
              {t("borrar.confirmar")}
            </button>
            <button
              type="button"
              className="eo-ver"
              disabled={ocupado}
              onClick={() => {
                setPorBorrar(false);
                setFalla(null);
              }}
            >
              {tc("acciones.cancelar")}
            </button>
          </section>
        ) : (
          <button
            type="button"
            className="ps-de-nuevo"
            onClick={() => {
              setFalla(null);
              setPorBorrar(true);
            }}
          >
            {t("borrar.boton")}
          </button>
        )
      ) : null}

      <Hoja
        abierta={hoja}
        titulo={abierta !== "nueva" ? nombreDe(abierta) : t("editar.sumar")}
        onCerrar={() => {
          setHoja(false);
          setFalla(null);
        }}
      >
        <EditarPartida
          key={abierta === "nueva" ? "nueva" : abierta.id}
          partida={abierta === "nueva" ? null : abierta}
          moneda={moneda}
          espacio={espacio}
          usadas={[...gastos, ...ingresos].map((r) => ({ ...r, nombre: nombreDe(r) }))}
          ocupado={ocupado}
          falla={falla && t(TEXTO_FALLA[falla])}
          onGuardar={async (cambio) => {
            const listo = await hacer(() => (abierta === "nueva" ? agregar(cambio) : cambiar(abierta.id, cambio)));
            if (listo) setHoja(false);
          }}
          onQuitar={
            abierta === "nueva"
              ? undefined
              : async () => {
                  if (await hacer(() => quitar(abierta.id))) setHoja(false);
                }
          }
        />
      </Hoja>
    </div>
  );
}

function Barra({ pct, estado, etiqueta }: { pct: number; estado: FilaComparada["estado"]; etiqueta: string }) {
  const ancho = Math.min(100, Math.max(0, pct));
  return (
    <span className={`ps-barra ${estado}`} role="img" aria-label={etiqueta}>
      <i style={{ "--lleno": `${ancho}%` } as CSSProperties} />
    </span>
  );
}

/** El lugar de cada cosa mientras llega, para que nada salte al aparecer. */
function Cargando({ texto }: { texto: string }) {
  return (
    <div className="ps ps-cargando" role="status" aria-label={texto}>
      <span className="ps-hueco grande" />
      <span className="ps-hueco" />
      {[1, 2, 3, 4].map((n) => (
        <span key={n} className="ps-hueco fila" />
      ))}
    </div>
  );
}
