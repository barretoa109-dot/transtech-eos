"use client";

import { useRef, useState } from "react";
import { ChevronRight, CircleCheck, HandCoins } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import type { MeDeben as Deuda } from "@/lib/finanzas/meDeben";
import { NegocioSinLeer } from "../NegocioView";
import { useFormato } from "../regional/ProveedorRegional";
import { useErrores } from "../regional/useErrores";
import Hoja from "../shell/Hoja";
import { Grupo, NumeroGrande } from "../shell/piezas";
import { useShell } from "../shell/ShellContext";
import EditarDeuda from "./EditarDeuda";
import FichaDeuda from "./FichaDeuda";
import { dia } from "./textos";
import { useMeDeben } from "./useMeDeben";

/**
 * A quién le prestó plata la persona, cuánto falta y a quién recordárselo hoy.
 *
 * EOS no le escribe a nadie: deja el mensaje listo y lo manda la persona. Lo
 * que falta cobrar no es plata disponible, así que acá no se suma a ningún saldo.
 */
export default function MeDeben({ onCambio }: { onCambio: () => void }) {
  const t = useTranslations("medeben");
  const tc = useTranslations("common");
  const idioma = useLocale();
  const { dinero } = useFormato();
  const { delServidor } = useErrores();
  const { avisar } = useShell();
  const { carga, cargar } = useMeDeben();
  const [viendo, setViendo] = useState(false);
  /** `null` = anotar a alguien nuevo. Queda puesta mientras la hoja baja. */
  const [elegida, setElegida] = useState<Deuda | null>(null);
  /** Cambia en cada apertura: la hoja empieza siempre de cero. */
  const [apertura, setApertura] = useState(0);
  /** Se cortó la conexión al anotar: al cerrar la hoja se mira si quedó. */
  const dudoso = useRef(false);

  if (carga.tipo === "cargando") {
    return (
      <p className="empty-note" role="status">
        {tc("estados.cargando")}
      </p>
    );
  }
  if (carga.tipo === "error") {
    return <NegocioSinLeer error={delServidor(carga.delServidor, t("error"))} onReintentar={() => void cargar()} />;
  }

  const { hoy, me_deben: lista, totales } = carga.datos;
  const pendientes = lista.filter((d) => d.saldo > 0);
  const cobradas = lista.filter((d) => d.saldo === 0);
  const [principal, ...otras] = [...totales].sort((a, b) => Number(b.moneda === "PYG") - Number(a.moneda === "PYG"));
  const actual = elegida && (lista.find((d) => d.id === elegida.id) ?? elegida);

  function abrir(deuda: Deuda | null) {
    setElegida(deuda);
    setApertura((n) => n + 1);
    setViendo(true);
  }

  function cerrar() {
    setViendo(false);
    if (!dudoso.current) return;
    dudoso.current = false;
    void cargar();
  }

  function hecho(aviso: string, movioPlata = false) {
    dudoso.current = false;
    setViendo(false);
    avisar(aviso);
    void cargar();
    if (movioPlata) onCambio();
  }

  function situacion(d: Deuda): string {
    if (d.situacion === "cobrado") return t("te_devolvio", { fecha: dia(d.pagos[0]?.fecha ?? d.fecha, hoy, idioma) });
    return t("situacion", {
      situacion: d.situacion,
      dias: Math.abs(d.dias ?? 0),
      fecha: dia(d.vence_el ?? d.fecha, hoy, idioma),
    });
  }

  const fila = (d: Deuda) => {
    const r = d.recordatorio;
    // Ya tocaba escribirle y se le escribió hace poco: lo que importa es eso.
    const espera = r?.ultimo && !r.conviene && (d.situacion === "vencido" || d.situacion === "vence_hoy");
    return (
      <button key={d.id} type="button" className="eo-fila" onClick={() => abrir(d)}>
        <span className="eo-fila-texto">
          <b>{d.nombre}</b>
          <small className={d.situacion === "vencido" && !espera ? "eo-atencion" : undefined}>
            {espera ? t("le_escribiste", { fecha: dia(r.ultimo as string, hoy, idioma) }) : situacion(d)}
          </small>
        </span>
        <span className="eo-fila-monto">{dinero(d.saldo || d.monto, d.moneda)}</span>
        <ChevronRight className="ta-flecha" size={18} aria-hidden="true" />
      </button>
    );
  };

  const grupo = (titulo: string, deudas: Deuda[]) =>
    deudas.length > 0 ? (
      <Grupo titulo={titulo} cantidad={deudas.length}>
        <div className="ta-lista">{deudas.map(fila)}</div>
      </Grupo>
    ) : null;

  return (
    <>
      {lista.length === 0 ? (
        <div className="eo-nada">
          <HandCoins size={28} />
          <b>{t("nada")}</b>
          <p>{t("nada_ayuda")}</p>
          <button type="button" className="eo-boton md-primero" onClick={() => abrir(null)}>
            {t("anotar")}
          </button>
        </div>
      ) : (
        <>
          {principal ? (
            <div className="eo-dato">
              <h2>{t("titulo")}</h2>
              <NumeroGrande valor={principal.total} moneda={principal.moneda} />
              <p>{[...otras.map((o) => t("ademas", { monto: dinero(o.total, o.moneda) })), t("prestamos", { n: pendientes.length })].join(" · ")}</p>
            </div>
          ) : (
            <p className="ta-hecho">
              <CircleCheck size={22} aria-hidden="true" /> {t("al_dia")}
            </p>
          )}
          {grupo(t("recordar_hoy"), pendientes.filter((d) => d.recordatorio?.conviene))}
          {grupo(t("mas_adelante"), pendientes.filter((d) => !d.recordatorio?.conviene))}
          <button type="button" className="eo-boton segundo ta-ancho" onClick={() => abrir(null)}>
            {t("anotar_otro")}
          </button>
          {grupo(t("cobradas"), cobradas)}
        </>
      )}

      <Hoja abierta={viendo} titulo={actual?.nombre ?? t("editar.nuevo")} onCerrar={cerrar}>
        {actual ? (
          <FichaDeuda key={apertura} deuda={actual} situacion={situacion(actual)} hoy={hoy} onHecho={hecho} />
        ) : (
          <EditarDeuda key={apertura} deuda={null} hoy={hoy} onHecho={hecho} onSinRespuesta={() => (dudoso.current = true)} />
        )}
      </Hoja>
    </>
  );
}
