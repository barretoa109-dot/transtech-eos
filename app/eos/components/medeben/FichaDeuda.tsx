"use client";

import { useState, type CSSProperties } from "react";
import { CircleCheck, MessageCircle } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import type { MeDeben as Deuda } from "@/lib/finanzas/meDeben";
import { useFormato } from "../regional/ProveedorRegional";
import { useErrores } from "../regional/useErrores";
import { NumeroGrande } from "../shell/piezas";
import AnotarPago from "./AnotarPago";
import EditarDeuda from "./EditarDeuda";
import { dia } from "./textos";
import { pedir } from "./useMeDeben";

type AlTerminar = (aviso: string, movioPlata?: boolean) => void;

/** Una persona que debe: cuánto falta, qué fue devolviendo y las dos cosas que se pueden hacer. */
export default function FichaDeuda({
  deuda,
  situacion,
  hoy,
  onHecho,
}: {
  deuda: Deuda;
  situacion: string;
  hoy: string;
  onHecho: AlTerminar;
}) {
  const t = useTranslations("medeben");
  const idioma = useLocale();
  const { dinero } = useFormato();
  const [paso, setPaso] = useState<"ver" | "pago" | "recordar" | "editar">("ver");
  const volver = () => setPaso("ver");

  if (paso === "pago") return <AnotarPago deuda={deuda} hoy={hoy} onHecho={onHecho} onVolver={volver} />;
  if (paso === "editar") return <EditarDeuda deuda={deuda} hoy={hoy} onHecho={onHecho} onVolver={volver} />;
  if (paso === "recordar" && deuda.recordatorio) {
    return (
      <Recordar deuda={deuda} recordatorio={deuda.recordatorio} hoy={hoy} onHecho={onHecho} onVolver={volver} onEditar={() => setPaso("editar")} />
    );
  }

  const pagada = deuda.saldo === 0;
  return (
    <div className="ta-hoja">
      <div className="eo-dato">
        <NumeroGrande valor={pagada ? deuda.monto : deuda.saldo} moneda={deuda.moneda} />
        <p className={deuda.situacion === "vencido" ? "eo-atencion" : undefined}>{situacion}</p>
      </div>

      {deuda.cobrado > 0 && !pagada ? (
        <div className="md-avance">
          <span className="ps-barra" style={{ "--lleno": `${(deuda.cobrado / deuda.monto) * 100}%` } as CSSProperties}>
            <i />
          </span>
          <p className="eo-nota">
            {t("devolvio_de", { cobrado: dinero(deuda.cobrado, deuda.moneda), monto: dinero(deuda.monto, deuda.moneda) })}
          </p>
        </div>
      ) : null}
      {pagada ? (
        <p className="ta-hecho">
          <CircleCheck size={22} aria-hidden="true" /> {t("todo_devuelto")}
        </p>
      ) : (
        <div className="eo-par-botones md-par">
          <button type="button" className="eo-boton segundo" onClick={() => setPaso("recordar")}>
            {t("recordarle")}
          </button>
          <button type="button" className="eo-boton" onClick={() => setPaso("pago")}>
            {t("me_pago")}
          </button>
        </div>
      )}

      {deuda.pagos.length > 0 ? (
        <>
          <h3>{t("pagos")}</h3>
          <ul className="ta-renglones md-pagos">
            {deuda.pagos.map((p) => (
              <Pago key={p.id} deuda={deuda} pago={p} fecha={dia(p.fecha, hoy, idioma)} onHecho={onHecho} />
            ))}
          </ul>
        </>
      ) : null}

      <h3>{t("detalles")}</h3>
      <dl className="ta-datos">
        <div>
          <dt>{t("prestaste")}</dt>
          <dd>{dinero(deuda.monto, deuda.moneda)}</dd>
        </div>
        <div>
          <dt>{t("el_dia")}</dt>
          <dd>{dia(deuda.fecha, hoy, idioma)}</dd>
        </div>
        {deuda.vence_el ? (
          <div>
            <dt>{t("quedaron")}</dt>
            <dd>{dia(deuda.vence_el, hoy, idioma)}</dd>
          </div>
        ) : null}
        {deuda.nota ? (
          <div>
            <dt>{t("editar.nota")}</dt>
            <dd>{deuda.nota}</dd>
          </div>
        ) : null}
      </dl>
      <p className="ta-centro">
        <button type="button" className="eo-ver" onClick={() => setPaso("editar")}>
          {t("corregir")}
        </button>
      </p>
    </div>
  );
}

/** Un pago anotado. Borrarlo pide un segundo toque, con lo que se va con él. */
function Pago({
  deuda,
  pago,
  fecha,
  onHecho,
}: {
  deuda: Deuda;
  pago: Deuda["pagos"][number];
  fecha: string;
  onHecho: AlTerminar;
}) {
  const t = useTranslations("medeben");
  const tc = useTranslations("common");
  const { dinero } = useFormato();
  const { delServidor } = useErrores();
  const [seguro, setSeguro] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");

  async function borrar() {
    setOcupado(true);
    setError("");
    const r = await pedir("DELETE", `/${deuda.id}/pagos?pago=${pago.id}`);
    setOcupado(false);
    if (r.ok || r.codigo === "no_existe") return onHecho(t("pago_borrado"), pago.movimiento_id !== null);
    setError(delServidor(r.error, t("editar.no_borro")));
  }

  return (
    <li>
      <span>{fecha}</span>
      <b>{dinero(pago.monto, deuda.moneda)}</b>
      <button type="button" className="eo-ver" aria-expanded={seguro} onClick={() => setSeguro((v) => !v)}>
        {tc(seguro ? "acciones.cancelar" : "acciones.borrar")}
      </button>
      {seguro ? (
        <div className="md-seguro">
          <p className="eo-nota">{t(pago.movimiento_id ? "borrar_pago_con_ingreso" : "borrar_pago")}</p>
          {error ? (
            <p className="eo-nota eo-error" role="alert">
              {error}
            </p>
          ) : null}
          <button type="button" className="eo-boton segundo md-peligro" disabled={ocupado} onClick={() => void borrar()}>
            {t("si_borrar_pago")}
          </button>
        </div>
      ) : null}
    </li>
  );
}

/** El mensaje escrito. Queda anotado recién cuando la persona dice que lo mandó. */
function Recordar({
  deuda,
  recordatorio: r,
  hoy,
  onHecho,
  onVolver,
  onEditar,
}: {
  deuda: Deuda;
  recordatorio: NonNullable<Deuda["recordatorio"]>;
  hoy: string;
  onHecho: AlTerminar;
  onVolver: () => void;
  onEditar: () => void;
}) {
  const t = useTranslations("medeben");
  const tc = useTranslations("common");
  const idioma = useLocale();
  const { delServidor } = useErrores();
  /** Ya se fue a WhatsApp o copió el mensaje: falta saber si lo mandó. */
  const [preguntar, setPreguntar] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");

  async function copiar() {
    try {
      await navigator.clipboard.writeText(r.mensaje);
      setError("");
      setPreguntar(true);
    } catch {
      setError(t("mensaje.no_copio"));
    }
  }

  async function anotar() {
    setOcupado(true);
    setError("");
    const res = await pedir("PATCH", `/${deuda.id}`, { recordado: true });
    setOcupado(false);
    if (res.ok) return onHecho(t("mensaje.anotado"));
    setError(delServidor(res.error, t("mensaje.no_anoto")));
  }

  return (
    <div className="ta-hoja">
      {r.ultimo && !r.conviene ? (
        <p className="ta-ojo">{t("mensaje.esperar", { fecha: dia(r.ultimo, hoy, idioma) })}</p>
      ) : null}
      {/* Lo lee quien debe, no quien usa la app: va siempre en español. */}
      <p className="ta-mensaje" lang="es">
        {r.mensaje}
      </p>
      {error ? (
        <p className="eo-nota eo-error" role="alert">
          {error}
        </p>
      ) : null}

      {preguntar ? (
        <div className="ta-pregunta" role="status">
          <b>{t("mensaje.lo_mandaste")}</b>
          <div className="eo-par-botones md-par">
            <button type="button" className="eo-boton segundo" disabled={ocupado} onClick={() => setPreguntar(false)}>
              {t("mensaje.todavia_no")}
            </button>
            <button type="button" className="eo-boton" disabled={ocupado} onClick={() => void anotar()}>
              {t("mensaje.si_lo_mande")}
            </button>
          </div>
        </div>
      ) : (
        <>
          {r.enlace ? (
            <>
              <a className="eo-boton ta-ancho" href={r.enlace} target="_blank" rel="noopener noreferrer" onClick={() => setPreguntar(true)}>
                <MessageCircle size={20} /> {t("mensaje.abrir")}
              </a>
              <p className="eo-nota ta-centro">{t("mensaje.nota")}</p>
            </>
          ) : (
            <>
              <button type="button" className="eo-boton ta-ancho" onClick={() => void copiar()}>
                {t("mensaje.copiar")}
              </button>
              <p className="eo-nota ta-centro">
                {t(deuda.telefono ? "mensaje.celular_raro" : "mensaje.sin_celular")}{" "}
                <button type="button" className="eo-ver" onClick={onEditar}>
                  {t(deuda.telefono ? "mensaje.corregirlo" : "mensaje.cargarlo")}
                </button>
              </p>
            </>
          )}
          <p className="ta-centro">
            <button type="button" className="eo-ver" onClick={onVolver}>
              {tc("acciones.volver")}
            </button>
          </p>
        </>
      )}
    </div>
  );
}
