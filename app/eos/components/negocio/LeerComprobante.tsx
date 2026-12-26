"use client";

import { useState } from "react";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { diaYMes } from "@/lib/eos/fecha-corta";
import { claveDeAdvertencia } from "@/lib/erp/advertencias-comprobante";
import type { Candidata, Propuesta } from "@/lib/erp/conciliar-cobro";
import { hoyEnParaguay } from "@/lib/fecha";
import { useFormato } from "../regional/ProveedorRegional";
import { useErrores } from "../regional/useErrores";
import ElegirArchivo, { Leyendo } from "../shell/ElegirArchivo";
import { NumeroGrande, VerTodos } from "../shell/piezas";
import { useShell } from "../shell/ShellContext";
import { useLectura } from "../shell/useLectura";

type Leido = Propuesta & {
  comprobante: {
    numero: string | null;
    monto: number | null;
    moneda: string;
    fecha: string | null;
    pagador: string | null;
    entidad: string | null;
    destinatario: string | null;
    banco_destino: string | null;
  };
  /** Ventas que ya se cobraron con este mismo comprobante. */
  ya_usado: string[];
};

type Parte = { venta_id: string; monto: number };
/** `cobranza_id` vacío: ya estaba registrado de un intento anterior. */
type Hecho = Parte & { cobranza_id: string | null; saldo: number | null };

const REPARTO = "reparto";

/**
 * El comprobante que mandó un cliente: qué dice, de qué venta parece ser y el
 * cobro registrado con un toque. EOS propone; el cobro lo confirma la persona.
 */
export default function LeerComprobante({ onCobrado }: { onCobrado: () => void }) {
  const t = useTranslations("cobros.comprobante");
  const { estado, leer, reiniciar } = useLectura<Leido>("/api/erp/cobranzas/comprobante", t("no_leyo"));

  if (estado.tipo === "leyendo") return <Leyendo titulo={t("leyendo")} ayuda={t("leyendo_ayuda")} onCancelar={reiniciar} />;
  if (estado.tipo === "leido") return <Resultado leido={estado.datos} onCobrado={onCobrado} onOtro={reiniciar} />;
  return (
    <>
      {estado.error ? (
        <p className="ta-ojo" role="alert">
          {estado.error}
        </p>
      ) : null}
      <ElegirArchivo acepta="image/*,application/pdf" ayuda={t("acepta")} nota={t("nota")} onArchivo={(a) => void leer(a)} />
    </>
  );
}

function Resultado({ leido, onCobrado, onOtro }: { leido: Leido; onCobrado: () => void; onOtro: () => void }) {
  const t = useTranslations("cobros.comprobante");
  const tc = useTranslations("common");
  const idioma = useLocale();
  const { dinero } = useFormato();
  const { delServidor } = useErrores();
  const { irA } = useShell();
  const { comprobante: c, candidatas, reparto, advertencias, ya_usado } = leido;
  const yaUsado = ya_usado.length > 0;
  const disponibles = candidatas.filter((v) => !ya_usado.includes(v.venta_id));
  const partes = reparto?.some((p) => ya_usado.includes(p.venta_id)) ? null : reparto;

  // Con el comprobante ya usado no viene nada elegido: lo normal es que sea el mismo.
  const [elegida, setElegida] = useState<string | null>(yaUsado ? null : leido.sugerida);
  const [hechos, setHechos] = useState<Hecho[]>([]);
  const [listo, setListo] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");

  const nombre = (v: Pick<Candidata, "cliente"> | undefined) => v?.cliente ?? t("sin_nombre");
  const deVenta = (id: string) => candidatas.find((v) => v.venta_id === id);
  const plan: Parte[] =
    elegida === REPARTO ? (partes ?? []) : disponibles.filter((v) => v.venta_id === elegida).map(({ venta_id, monto }) => ({ venta_id, monto }));
  const aCobrar = plan.reduce((suma, p) => suma + p.monto, 0);

  async function registrar() {
    setOcupado(true);
    setError("");
    const van = [...hechos];
    try {
      for (const parte of plan) {
        if (van.some((h) => h.venta_id === parte.venta_id)) continue;
        const r = await fetch("/api/erp/cobranzas", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            venta_id: parte.venta_id,
            monto: parte.monto,
            // Una fecha futura es un error de lectura: el cobro queda con la de hoy.
            ...(c.fecha && c.fecha <= hoyEnParaguay() ? { fecha: c.fecha } : {}),
            ...(c.numero ? { comprobante: c.numero } : {}),
            ...(yaUsado || van.length > 0 ? { comprobante_repartido: true } : {}),
          }),
        });
        const cuerpo = await r.json().catch(() => null);
        if (r.ok) {
          van.push({ ...parte, cobranza_id: cuerpo?.cobranza_id ?? null, saldo: cuerpo?.saldo_actual ?? null });
        } else if (r.status === 409 && cuerpo?.motivo === "comprobante-usado" && cuerpo.ventas?.includes(parte.venta_id)) {
          // Entró en un intento que se cortó antes de contestar.
          van.push({ ...parte, cobranza_id: null, saldo: null });
        } else {
          setError(delServidor(cuerpo?.error, t("no_registro")));
          return;
        }
      }
      setListo(true);
    } catch {
      // Sin número de operación nada frena un cobro repetido: que mire antes de insistir.
      setError(c.numero ? t("no_registro") : t("sin_respuesta"));
    } finally {
      setHechos(van);
      setOcupado(false);
      if (van.length > hechos.length) onCobrado();
    }
  }

  async function deshacer() {
    setOcupado(true);
    setError("");
    let quedan = hechos;
    try {
      for (const h of hechos) {
        if (!h.cobranza_id) continue;
        const r = await fetch(`/api/erp/cobranzas?id=${h.cobranza_id}`, { method: "DELETE" });
        if (!r.ok) throw new Error();
        quedan = quedan.filter((q) => q !== h);
      }
      setListo(false);
    } catch {
      setError(t("no_deshizo"));
    } finally {
      setHechos(quedan);
      setOcupado(false);
      onCobrado();
    }
  }

  if (listo) {
    const sePuedeDeshacer = hechos.length > 0 && hechos.every((h) => h.cobranza_id);
    return (
      <>
        <div className="ta-exito" role="status">
          <CircleCheck size={28} />
          <b>{t("registrado", { monto: dinero(hechos.reduce((s, h) => s + h.monto, 0), c.moneda) })}</b>
          {hechos.map((h) => (
            <p key={h.venta_id}>
              {h.saldo === null
                ? nombre(deVenta(h.venta_id))
                : h.saldo === 0
                  ? t("saldada", { cliente: nombre(deVenta(h.venta_id)) })
                  : t("falta", { cliente: nombre(deVenta(h.venta_id)), monto: dinero(h.saldo, c.moneda) })}
            </p>
          ))}
        </div>
        {error ? (
          <p className="eo-nota eo-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="eo-par-botones">
          {sePuedeDeshacer ? (
            <button type="button" className="eo-boton segundo" disabled={ocupado} onClick={() => void deshacer()}>
              {tc("acciones.deshacer")}
            </button>
          ) : null}
          <button type="button" className="eo-boton" disabled={ocupado} onClick={onOtro}>
            {t("otro")}
          </button>
        </div>
      </>
    );
  }

  const opcion = (clave: string, titulo: string, detalle: string, monto: number) => (
    <label key={clave} className="ta-opcion">
      <input type="radio" name="venta" checked={elegida === clave} disabled={ocupado || hechos.length > 0} onChange={() => setElegida(clave)} />
      <span className="eo-fila-texto">
        <b>{titulo}</b>
        <small>{detalle}</small>
      </span>
      <span className="eo-fila-monto">{dinero(monto, c.moneda)}</span>
    </label>
  );

  const datos = (
    [
      ["de", [c.pagador, c.entidad].filter(Boolean).join(" · ")],
      ["para", [c.destinatario, c.banco_destino].filter(Boolean).join(" · ")],
      ["fecha", c.fecha ? diaYMes(c.fecha, idioma) : ""],
      ["operacion", c.numero ?? ""],
    ] as const
  ).filter(([, valor]) => valor);

  return (
    <>
      <div className="eo-dato">
        <h2>{t("dice")}</h2>
        {c.monto === null ? <p className="ta-sin-dato">{t("sin_monto")}</p> : <NumeroGrande valor={c.monto} moneda={c.moneda} />}
      </div>
      {datos.length > 0 ? (
        <dl className="ta-datos">
          {datos.map(([clave, valor]) => (
            <div key={clave}>
              <dt>{t(clave)}</dt>
              <dd>{valor}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {yaUsado || advertencias.length > 0 ? (
        <div className="ta-ojo" role="alert">
          <TriangleAlert size={20} aria-hidden="true" />
          <div>
            {yaUsado ? <p>{t("ya_usado")}</p> : null}
            {advertencias.map((a) => {
              const clave = claveDeAdvertencia(a);
              return <p key={a}>{clave ? t(`advertencias.${clave}`) : a}</p>;
            })}
          </div>
        </div>
      ) : null}

      {disponibles.length > 0 ? (
        <>
          <h2 className="ta-titulo">{t("que_venta")}</h2>
          <div className="eo-tarjeta" role="radiogroup" aria-label={t("que_venta")}>
            {partes
              ? opcion(
                  REPARTO,
                  t("repartir", { n: partes.length }),
                  t("repartir_ayuda", { cliente: nombre(deVenta(partes[0].venta_id)) }),
                  partes.reduce((s, p) => s + p.monto, 0),
                )
              : null}
            {disponibles.map((v) =>
              opcion(
                v.venta_id,
                nombre(v),
                [t("del", { fecha: diaYMes(v.fecha, idioma) }), v.exacta ? t("exacta") : v.saldo > v.monto ? t("debe", { monto: dinero(v.saldo, c.moneda).replace(" ", "\u00a0") }) : ""].filter(Boolean).join(" · "),
                v.monto,
              ),
            )}
          </div>

          {elegida === REPARTO && partes ? (
            <ul className="ta-renglones">
              {partes.map((p) => (
                <li key={p.venta_id}>
                  <span>{t("venta_del", { fecha: diaYMes(deVenta(p.venta_id)?.fecha ?? "", idioma) })}</span>
                  <b>{hechos.some((h) => h.venta_id === p.venta_id) ? t("ya_entro") : dinero(p.monto, c.moneda)}</b>
                </li>
              ))}
            </ul>
          ) : null}
          {plan.length > 0 && c.monto !== null && c.monto > aCobrar ? (
            <p className="eo-nota">{t("sobra", { monto: dinero(c.monto - aCobrar, c.moneda) })}</p>
          ) : null}

          {error ? (
            <p className="eo-nota eo-error" role="alert">
              {error}
            </p>
          ) : null}
          <button type="button" className="eo-boton ta-ancho" disabled={plan.length === 0 || ocupado} onClick={() => void registrar()}>
            {ocupado ? tc("estados.un_momento") : plan.length > 0 ? t("registrar", { monto: dinero(aCobrar, c.moneda) }) : t("elegi")}
          </button>
        </>
      ) : yaUsado ? null : (
        <div className="eo-nada">
          <b>{t("sin_ventas")}</b>
          <p>{t("sin_ventas_ayuda")}</p>
          <VerTodos onClick={() => irA("ventas", "ventas")}>{t("a_ventas")}</VerTodos>
        </div>
      )}
      <p className="ta-centro">
        <button type="button" className="eo-ver" disabled={ocupado} onClick={onOtro}>
          {t("otro")}
        </button>
      </p>
    </>
  );
}
