"use client";

import { useId, useState } from "react";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { diaMesCorto } from "@/lib/eos/fecha-corta";
import { hoyEnParaguay } from "@/lib/fecha";
import type { Anotado, ClaseCaptura, Propuesta } from "@/lib/finanzas/captura";
import { DESTINOS } from "@/lib/finanzas/destinos";
import type { Ambito } from "@/lib/finanzas/ambito";
import { claveDeCategoria } from "@/lib/regional/textos";
import { useFormato } from "../regional/ProveedorRegional";
import { useErrores } from "../regional/useErrores";
import ElegirArchivo, { Leyendo } from "../shell/ElegirArchivo";
import Hoja from "../shell/Hoja";
import { Grupo, VerTodos } from "../shell/piezas";
import { useShell } from "../shell/ShellContext";
import { useLectura } from "../shell/useLectura";

type Leido = { captura: string; clase: ClaseCaptura; incompleta: boolean; movimientos: Propuesta[] };

type Renglon = Propuesta & {
  elegido: boolean;
  /** Solo si lo sabe una regla de la persona o lo eligió ella para este renglón. */
  ambito: Ambito | null;
  categoria: string;
};

type Guardado = { guardados: { indice: number }[]; ya_guardados: number; repetidos: { indice: number; con: Anotado }[] };

const AMBITOS = ["personal", "negocio"] as const;

/**
 * Leer un extracto, un ticket o un comprobante y elegir qué se anota.
 *
 * EOS propone y destilda lo que ya estaba; nada se guarda hasta que la persona
 * toca "Guardar". Lo que no se vio en el papel se pide, no se inventa.
 */
export default function LeerExtracto({ onGuardado }: { onGuardado: () => void }) {
  const t = useTranslations("extracto");
  const { estado, leer, reiniciar } = useLectura<Leido>("/api/finanzas/captura", t("no_leyo"));

  if (estado.tipo === "leyendo") return <Leyendo titulo={t("leyendo")} ayuda={t("leyendo_ayuda")} onCancelar={reiniciar} />;
  if (estado.tipo === "leido") return <Revisar key={estado.datos.captura} leido={estado.datos} onGuardado={onGuardado} onOtro={reiniciar} />;
  return (
    <>
      {estado.error ? (
        <p className="ta-ojo" role="alert">
          {estado.error}
        </p>
      ) : null}
      <ElegirArchivo
        acepta="image/*,application/pdf,.csv,text/csv"
        ayuda={t("acepta")}
        nota={t("nota")}
        onArchivo={(a) => void leer(a)}
      />
    </>
  );
}

function Revisar({ leido, onGuardado, onOtro }: { leido: Leido; onGuardado: () => void; onOtro: () => void }) {
  const t = useTranslations("extracto");
  const tc = useTranslations("common");
  const idioma = useLocale();
  const { dinero } = useFormato();
  const { delServidor } = useErrores();
  const { irA } = useShell();
  const [renglones, setRenglones] = useState<Renglon[]>(() =>
    leido.movimientos.map((m) => ({
      ...m,
      elegido: m.incluir,
      ambito: m.etiqueta?.automatica ? m.etiqueta.ambito : null,
      categoria: "",
    })),
  );
  /** De quién es lo que no dice ninguna regla. Se pregunta una vez para todo el papel. */
  const [cuenta, setCuenta] = useState<Ambito | null>(null);
  const [editando, setEditando] = useState<Renglon | null>(null);
  const [viendo, setViendo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [cuantos, setCuantos] = useState<number | null>(null);
  const [repetidos, setRepetidos] = useState<number[]>([]);

  const cambiar = (indice: number, cambio: Partial<Renglon>) =>
    setRenglones((lista) => lista.map((r) => (r.indice === indice ? { ...r, ...cambio } : r)));

  const elegidos = renglones.filter((r) => r.elegido);
  const hayQuePreguntar = elegidos.some((r) => r.ambito === null);
  const faltaCuenta = hayQuePreguntar && cuenta === null;

  async function guardar(lista: Renglon[], aunqueRepetidos = false) {
    setGuardando(true);
    setError("");
    try {
      const r = await fetch("/api/finanzas/captura/confirmar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          captura: leido.captura,
          movimientos: lista.map((m) => ({
            indice: m.indice,
            tipo: m.tipo,
            monto: m.monto,
            moneda: m.moneda,
            fecha: m.fecha,
            descripcion: m.descripcion,
            ambito: m.ambito ?? cuenta,
            ...(m.categoria ? { categoria: m.categoria } : {}),
            // La persona lo tildó viendo que ya había uno igual.
            ...(aunqueRepetidos || m.repetido ? { aunque_repetido: true } : {}),
          })),
        }),
      });
      const cuerpo = (await r.json().catch(() => null)) as (Guardado & { error?: string }) | null;
      if (!r.ok || !cuerpo) return setError(delServidor(cuerpo?.error, t("no_guardo")));
      setCuantos((antes) => (antes ?? 0) + cuerpo.guardados.length + cuerpo.ya_guardados);
      setRepetidos(cuerpo.repetidos.map((x) => x.indice));
      onGuardado();
    } catch {
      setError(t("no_guardo"));
    } finally {
      setGuardando(false);
    }
  }

  if (cuantos !== null) {
    return (
      <>
        <div className="ta-exito" role="status">
          <CircleCheck size={28} />
          <b>{t("guardados", { n: cuantos })}</b>
          {repetidos.length > 0 ? <p>{t("quedaron", { n: repetidos.length })}</p> : null}
        </div>
        {error ? (
          <p className="eo-nota eo-error" role="alert">
            {error}
          </p>
        ) : null}
        {repetidos.length > 0 ? (
          <p className="ta-centro">
            <button
              type="button"
              className="eo-ver"
              disabled={guardando}
              onClick={() => void guardar(renglones.filter((r) => repetidos.includes(r.indice)), true)}
            >
              {t("igual")}
            </button>
          </p>
        ) : null}
        <div className="eo-par-botones">
          <button type="button" className="eo-boton segundo" onClick={onOtro}>
            {t("otro")}
          </button>
          <button type="button" className="eo-boton" onClick={() => irA("movimientos", "movimientos")}>
            {t("ver")}
          </button>
        </div>
      </>
    );
  }

  if (renglones.length === 0) {
    return (
      <div className="eo-nada">
        <b>{t("vacio")}</b>
        <p>{t("vacio_ayuda")}</p>
        <VerTodos onClick={onOtro}>{t("otro")}</VerTodos>
      </div>
    );
  }

  const sinFecha = renglones.filter((r) => r.fecha === null);
  const conFecha = renglones.filter((r) => r.fecha !== null);
  const yaEstaban = conFecha.filter((r) => r.repetido);
  const propios = conFecha.filter((r) => !r.repetido && r.entre_cuentas_propias);
  const nuevos = conFecha.filter((r) => !r.repetido && !r.entre_cuentas_propias);

  /** "Entran ₲ 7.200.000 · Salen ₲ 3.150.000", y lo mismo por cada moneda. */
  const sumas = (["PYG", "USD"] as const).flatMap((moneda) =>
    (["ingreso", "gasto"] as const).flatMap((tipo) => {
      const total = elegidos.filter((r) => r.moneda === moneda && r.tipo === tipo).reduce((s, r) => s + r.monto, 0);
      return total > 0 ? [t(tipo === "ingreso" ? "entran" : "salen", { monto: dinero(total, moneda) })] : [];
    }),
  );

  const detalle = (r: Renglon) => {
    if (r.repetido) return t("igual_a", { descripcion: r.repetido.descripcion || tc("estados.sin_detalle"), fecha: diaMesCorto(r.repetido.fecha, idioma) });
    return [
      r.fecha ? diaMesCorto(r.fecha, idioma) : t("poner_fecha"),
      r.ambito ? tc(`espacios.${r.ambito}`) : "",
      r.categoria && tc.has(claveDeCategoria(r.categoria)) ? tc(claveDeCategoria(r.categoria)) : "",
    ]
      .filter(Boolean)
      .join(" · ");
  };

  const editar = (r: Renglon) => {
    setEditando(r);
    setViendo(true);
  };

  const fila = (r: Renglon) => (
    <div key={r.indice} className={`ta-renglon${r.elegido ? "" : " sin-elegir"}`}>
      <label>
        <input
          type="checkbox"
          checked={r.elegido}
          disabled={guardando}
          aria-label={t("anotar", { descripcion: r.descripcion })}
          // Sin fecha no se puede guardar: primero se la pide.
          onChange={(e) => (r.fecha ? cambiar(r.indice, { elegido: e.target.checked }) : editar(r))}
        />
      </label>
      <button type="button" className="eo-fila" disabled={guardando} onClick={() => editar(r)}>
        <span className="eo-fila-texto">
          <b>{r.descripcion}</b>
          <small className={r.fecha ? undefined : "eo-atencion"}>{detalle(r)}</small>
        </span>
        <span className={`eo-fila-monto${r.tipo === "ingreso" ? " ta-entra" : ""}`}>
          {r.tipo === "ingreso" ? "+" : ""}
          {dinero(r.monto, r.moneda)}
        </span>
      </button>
    </div>
  );

  const grupo = (titulo: string, lista: Renglon[]) =>
    lista.length > 0 ? (
      <Grupo titulo={titulo} cantidad={lista.length}>
        <div className="ta-lista">{lista.map(fila)}</div>
      </Grupo>
    ) : null;

  return (
    <>
      <div className="eo-dato">
        <h2>{t(`clases.${leido.clase}`)}</h2>
        <p className="ta-cuantos">{t("para_guardar", { n: elegidos.length })}</p>
        <p>{sumas.join(" · ")}</p>
      </div>

      {leido.incompleta ? (
        <div className="ta-ojo" role="status">
          <TriangleAlert size={20} aria-hidden="true" />
          <p>{t("incompleta")}</p>
        </div>
      ) : null}

      {hayQuePreguntar ? (
        <fieldset className="ta-cuenta">
          <legend>{t("de_quien")}</legend>
          <div>
            {AMBITOS.map((a) => (
              <button key={a} type="button" aria-pressed={cuenta === a} disabled={guardando} onClick={() => setCuenta(a)}>
                {tc(`espacios.${a}`)}
              </button>
            ))}
          </div>
          <p>{t("de_quien_ayuda")}</p>
        </fieldset>
      ) : null}

      {grupo(t("grupos.sin_fecha"), sinFecha)}
      {grupo(t("grupos.nuevos"), nuevos)}
      {grupo(t("grupos.ya_estaban"), yaEstaban)}
      {grupo(t("grupos.propios"), propios)}

      <div className="ta-pie">
        {error ? (
          <p className="eo-nota eo-error" role="alert">
            {error}
          </p>
        ) : null}
        <button
          type="button"
          className="eo-boton ta-ancho"
          disabled={guardando || elegidos.length === 0 || faltaCuenta}
          onClick={() => void guardar(elegidos)}
        >
          {guardando
            ? tc("acciones.guardando")
            : elegidos.length === 0
              ? t("elegi_uno")
              : faltaCuenta
                ? t("elegi_cuenta")
                : t("guardar", { n: elegidos.length })}
        </button>
      </div>
      <p className="ta-centro">
        <button type="button" className="eo-ver" disabled={guardando} onClick={onOtro}>
          {t("otro")}
        </button>
      </p>

      <Hoja abierta={viendo} titulo={t("corregir")} onCerrar={() => setViendo(false)}>
        {editando ? (
          <Corregir
            key={editando.indice}
            renglon={editando}
            onListo={(cambio) => {
              setViendo(false);
              // Al ponerle la fecha que faltaba, queda para guardar.
              cambiar(editando.indice, { ...cambio, ...(editando.fecha === null ? { elegido: true } : {}) });
            }}
          />
        ) : null}
      </Hoja>
    </>
  );
}

type Cambio = Pick<Renglon, "tipo" | "monto" | "fecha" | "descripcion" | "ambito" | "categoria">;

function Corregir({ renglon, onListo }: { renglon: Renglon; onListo: (cambio: Cambio) => void }) {
  const t = useTranslations("extracto");
  const tc = useTranslations("common");
  const f = useFormato();
  const id = useId();
  const [descripcion, setDescripcion] = useState(renglon.descripcion);
  const [monto, setMonto] = useState(() => f.paraEditar(renglon.monto, renglon.moneda));
  const [fecha, setFecha] = useState(renglon.fecha ?? "");
  const [tipo, setTipo] = useState(renglon.tipo);
  const [ambito, setAmbito] = useState<Ambito | "">(renglon.ambito ?? "");
  const [categoria, setCategoria] = useState(renglon.categoria);
  const [error, setError] = useState("");

  function listo() {
    const leido = f.leerDinero(monto, renglon.moneda);
    if (leido === null || leido <= 0) return setError(tc("monto.ilegible", { ejemplo: f.numero(1500000) }));
    if (!fecha || fecha > hoyEnParaguay()) return setError(t("falta_fecha"));
    onListo({
      tipo,
      monto: leido,
      fecha,
      descripcion: descripcion.trim() || renglon.descripcion,
      ambito: ambito || null,
      categoria: tipo === "gasto" ? categoria : "",
    });
  }

  return (
    <form
      className="ta-hoja"
      onSubmit={(e) => {
        e.preventDefault();
        listo();
      }}
    >
      <div className="eo-campos">
        <label>
          {t("campos.descripcion")}
          <input type="text" maxLength={200} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} />
        </label>
        <label>
          {t("campos.monto", { moneda: renglon.moneda })}
          <input
            type="text"
            inputMode="decimal"
            autoComplete="off"
            aria-describedby={error ? id : undefined}
            value={monto}
            onChange={(e) => setMonto(e.target.value)}
          />
        </label>
        <label>
          {t("campos.fecha")}
          <input type="date" max={hoyEnParaguay()} value={fecha} onChange={(e) => setFecha(e.target.value)} />
        </label>
        <label>
          {t("campos.tipo")}
          <select value={tipo} onChange={(e) => setTipo(e.target.value as Renglon["tipo"])}>
            <option value="gasto">{tc("movimiento.gasto")}</option>
            <option value="ingreso">{tc("movimiento.ingreso")}</option>
          </select>
        </label>
        <label>
          {t("campos.ambito")}
          <select value={ambito} onChange={(e) => setAmbito(e.target.value as Ambito | "")}>
            <option value="">{t("campos.como_todos")}</option>
            {AMBITOS.map((a) => (
              <option key={a} value={a}>
                {tc(`espacios.${a}`)}
              </option>
            ))}
          </select>
        </label>
        {tipo === "gasto" ? (
          <label>
            {t("campos.categoria")}
            <select value={categoria} onChange={(e) => setCategoria(e.target.value)}>
              <option value="">{t("campos.la_pone_eos")}</option>
              {DESTINOS.filter((d) => d.clave !== "otros").map((d) => (
                <option key={d.clave} value={d.clave}>
                  {tc.has(claveDeCategoria(d.clave)) ? tc(claveDeCategoria(d.clave)) : d.etiqueta}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      {error ? (
        <p className="eo-nota eo-error" id={id} role="alert">
          {error}
        </p>
      ) : null}
      <button type="submit" className="eo-boton ta-ancho">
        {t("campos.listo")}
      </button>
    </form>
  );
}
