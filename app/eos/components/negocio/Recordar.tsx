"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronRight, MessageCircle, CircleCheck } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { diaYMes } from "@/lib/eos/fecha-corta";
import type { Recordatorio } from "@/lib/erp/recordatorios";
import { hoyEnParaguay } from "@/lib/fecha";
import { NegocioSinLeer, SinGestion } from "../NegocioView";
import { useFormato } from "../regional/ProveedorRegional";
import { useErrores } from "../regional/useErrores";
import Hoja from "../shell/Hoja";
import { Grupo, NumeroGrande, VerTodos } from "../shell/piezas";
import { useShell } from "../shell/ShellContext";

type Datos = { recordatorios: Recordatorio[]; sin_historial?: boolean };
type Carga = { tipo: "cargando" } | { tipo: "sin_modulo" } | { tipo: "error"; error: string } | { tipo: "listo"; datos: Datos };

/** Uno por cliente y moneda: es como los arma el servidor. */
const claveDe = (r: Recordatorio) => `${r.contacto_id}-${r.moneda}`;

/** Lo que se debe, por moneda, con los guaraníes primero. */
function totales(lista: Recordatorio[]): { moneda: string; total: number }[] {
  const suma = new Map<string, number>();
  for (const r of lista) suma.set(r.moneda, (suma.get(r.moneda) ?? 0) + r.total);
  return [...suma]
    .map(([moneda, total]) => ({ moneda, total }))
    .sort((a, b) => Number(b.moneda === "PYG") - Number(a.moneda === "PYG") || b.total - a.total);
}

/**
 * A quién recordarle lo que debe, con el mensaje escrito.
 *
 * EOS no le escribe a nadie: la persona abre WhatsApp, lo revisa y lo manda
 * ella. Queda anotado recién cuando dice que lo mandó; abrir WhatsApp no alcanza.
 */
export default function Recordar() {
  const t = useTranslations("cobros.recordar");
  const tc = useTranslations("common");
  const idioma = useLocale();
  const { dinero } = useFormato();
  const { delServidor } = useErrores();
  const { irA, avisar } = useShell();
  const [carga, setCarga] = useState<Carga>({ tipo: "cargando" });
  const [abierto, setAbierto] = useState<Recordatorio | null>(null);
  const [viendo, setViendo] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const r = await fetch("/api/erp/cobranzas/recordatorios", { cache: "no-store" });
      if (r.status === 403) return setCarga({ tipo: "sin_modulo" });
      const datos = await r.json().catch(() => null);
      if (!r.ok || !datos) return setCarga({ tipo: "error", error: delServidor(datos?.error, t("error")) });
      setCarga({ tipo: "listo", datos });
    } catch {
      setCarga({ tipo: "error", error: t("error") });
    }
  }, [delServidor, t]);

  useEffect(() => {
    const timeout = window.setTimeout(() => void cargar(), 0);
    return () => window.clearTimeout(timeout);
  }, [cargar]);

  if (carga.tipo === "cargando") {
    return (
      <p className="empty-note" role="status">
        {tc("estados.cargando")}
      </p>
    );
  }
  if (carga.tipo === "sin_modulo") return <SinGestion />;
  if (carga.tipo === "error") return <NegocioSinLeer error={carga.error} onReintentar={() => void cargar()} />;

  const { recordatorios, sin_historial } = carga.datos;
  const ahora = recordatorios.filter((r) => !r.esperar);
  const yaEscritos = recordatorios.filter((r) => r.esperar);
  const [principal, ...otras] = totales(ahora);
  const clientes = new Set(ahora.map((r) => r.contacto_id)).size;

  const situacion = (r: Recordatorio) => t("situacion", { situacion: r.situacion, dias: Math.abs(r.dias) });

  function yaLoMande(contactoId: string) {
    setViendo(false);
    avisar(t("anotado"));
    setCarga((antes) =>
      antes.tipo !== "listo"
        ? antes
        : {
            ...antes,
            datos: {
              ...antes.datos,
              recordatorios: antes.datos.recordatorios.map((r) =>
                r.contacto_id === contactoId ? { ...r, esperar: true, ultimo_recordatorio: hoyEnParaguay() } : r,
              ),
            },
          },
    );
  }

  const fila = (r: Recordatorio) => (
    <button
      key={claveDe(r)}
      type="button"
      className="eo-fila"
      onClick={() => {
        setAbierto(r);
        setViendo(true);
      }}
    >
      <span className="eo-fila-texto">
        <b>{r.nombre}</b>
        {r.esperar && r.ultimo_recordatorio ? (
          <small>{t("le_escribiste", { fecha: diaYMes(r.ultimo_recordatorio, idioma) })}</small>
        ) : (
          <small className={r.situacion === "vencido" ? "eo-atencion" : undefined}>
            {situacion(r)}
            {r.documentos.length > 1 ? ` · ${t("ventas", { n: r.documentos.length })}` : ""}
          </small>
        )}
      </span>
      <span className="eo-fila-monto">{dinero(r.total, r.moneda)}</span>
      <ChevronRight className="ta-flecha" size={18} aria-hidden="true" />
    </button>
  );

  return (
    <>
      {recordatorios.length === 0 ? (
        <div className="eo-nada">
          <CircleCheck size={28} />
          <b>{t("nada")}</b>
          <p>{t("nada_ayuda")}</p>
        </div>
      ) : principal ? (
        <div className="eo-dato">
          <h2>{t("titulo")}</h2>
          <NumeroGrande valor={principal.total} moneda={principal.moneda} />
          <p>
            {[t("clientes", { n: clientes }), ...otras.map((o) => dinero(o.total, o.moneda))].join(" · ")}
          </p>
        </div>
      ) : (
        <p className="ta-hecho">{t("al_dia")}</p>
      )}

      {sin_historial ? (
        <p className="eo-nota eo-atencion" role="status">
          {t("sin_historial")}
        </p>
      ) : null}

      {ahora.length > 0 ? <div className="ta-lista">{ahora.map(fila)}</div> : null}
      {yaEscritos.length > 0 ? (
        <Grupo titulo={t("ya_escritos")} cantidad={yaEscritos.length}>
          <div className="ta-lista">{yaEscritos.map(fila)}</div>
        </Grupo>
      ) : null}
      <VerTodos onClick={() => irA("ventas", "cobrar")}>{t("ver_todo")}</VerTodos>

      <Hoja abierta={viendo} titulo={abierto?.nombre ?? ""} onCerrar={() => setViendo(false)}>
        {abierto ? (
          <Mensaje
            key={claveDe(abierto)}
            r={abierto}
            situacion={situacion(abierto)}
            onEnviado={() => yaLoMande(abierto.contacto_id)}
            onCargarCelular={() => {
              setViendo(false);
              irA("clientes", "contactos");
            }}
          />
        ) : null}
      </Hoja>
    </>
  );
}

function Mensaje({
  r,
  situacion,
  onEnviado,
  onCargarCelular,
}: {
  r: Recordatorio;
  situacion: string;
  onEnviado: () => void;
  onCargarCelular: () => void;
}) {
  const t = useTranslations("cobros.recordar");
  const idioma = useLocale();
  const { dinero } = useFormato();
  const { delServidor } = useErrores();
  /** Ya se fue a WhatsApp o copió el mensaje: falta saber si lo mandó. */
  const [preguntar, setPreguntar] = useState(false);
  const [anotando, setAnotando] = useState(false);
  const [error, setError] = useState("");

  async function copiar() {
    try {
      await navigator.clipboard.writeText(r.mensaje);
      setError("");
      setPreguntar(true);
    } catch {
      setError(t("no_copio"));
    }
  }

  async function anotar() {
    setAnotando(true);
    setError("");
    try {
      const res = await fetch("/api/erp/cobranzas/recordatorios", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contacto_id: r.contacto_id }),
      });
      const cuerpo = await res.json().catch(() => null);
      if (!res.ok) return setError(delServidor(cuerpo?.error, t("no_anoto")));
      onEnviado();
    } catch {
      setError(t("no_anoto"));
    } finally {
      setAnotando(false);
    }
  }

  return (
    <div className="ta-hoja">
      <div className="eo-dato">
        <NumeroGrande valor={r.total} moneda={r.moneda} />
        <p>{situacion}</p>
      </div>
      {r.esperar && r.ultimo_recordatorio ? (
        <p className="ta-ojo">{t("esperar", { fecha: diaYMes(r.ultimo_recordatorio, idioma) })}</p>
      ) : null}

      {r.documentos.length > 1 ? (
        <ul className="ta-renglones">
          {r.documentos.map((d) => (
            <li key={d.id}>
              <span>{t("vence", { paso: d.vence_el < hoyEnParaguay() ? "si" : "no", fecha: diaYMes(d.vence_el, idioma) })}</span>
              <b>{dinero(d.saldo, r.moneda)}</b>
            </li>
          ))}
        </ul>
      ) : null}

      <h3>{t("mensaje")}</h3>
      {/* Lo lee el cliente, no quien usa la app: va siempre en español. */}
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
          <b>{t("lo_mandaste")}</b>
          <div className="eo-par-botones">
            <button type="button" className="eo-boton segundo" disabled={anotando} onClick={() => setPreguntar(false)}>
              {t("todavia_no")}
            </button>
            <button type="button" className="eo-boton" disabled={anotando} onClick={() => void anotar()}>
              {t("si_lo_mande")}
            </button>
          </div>
        </div>
      ) : r.enlace ? (
        <>
          <a className="eo-boton ta-ancho" href={r.enlace} target="_blank" rel="noopener noreferrer" onClick={() => setPreguntar(true)}>
            <MessageCircle size={20} /> {t("abrir")}
          </a>
          <p className="eo-nota ta-centro">{t("nota")}</p>
        </>
      ) : (
        <>
          <button type="button" className="eo-boton ta-ancho" onClick={() => void copiar()}>
            {t("copiar")}
          </button>
          <p className="eo-nota ta-centro">
            {t("sin_celular")}{" "}
            <button type="button" className="eo-ver" onClick={onCargarCelular}>
              {t("cargar_celular")}
            </button>
          </p>
        </>
      )}
    </div>
  );
}
