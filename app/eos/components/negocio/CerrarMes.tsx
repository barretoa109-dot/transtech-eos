"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, CircleCheck, Download, FileSpreadsheet, Share2 } from "lucide-react";
import { useFormatter, useTranslations } from "use-intl";

import { leerAvisosDeCierre } from "@/lib/erp/avisos-cierre";
import type { Cierre, Pendiente } from "@/lib/erp/cierre";
import { hoyEnParaguay } from "@/lib/fecha";
import { NegocioSinLeer, SinGestion } from "../NegocioView";
import { useFormato } from "../regional/ProveedorRegional";
import { useErrores } from "../regional/useErrores";
import { Grupo, NumeroGrande, VerTodos } from "../shell/piezas";
import { useShell } from "../shell/ShellContext";

type Datos = Cierre & { archivo: string };
type Carga = { tipo: "cargando" } | { tipo: "sin_modulo" } | { tipo: "error"; error: string } | { tipo: "listo"; datos: Datos };

/** "2026-11" corrido en meses. */
function correr(mes: string, cuantos: number): string {
  const [a, m] = mes.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1 + cuantos, 1)).toISOString().slice(0, 7);
}

/** El Excel, con el nombre que le puso el servidor. */
async function traerExcel(ruta: string): Promise<File> {
  const r = await fetch(ruta, { cache: "no-store" });
  if (!r.ok) throw new Error();
  const nombre = /filename="([^"]+)"/i.exec(r.headers.get("Content-Disposition") ?? "")?.[1] ?? "libro-contador.xlsx";
  const blob = await r.blob();
  return new File([blob], nombre, { type: blob.type });
}

function bajar(archivo: File) {
  const url = URL.createObjectURL(archivo);
  const a = document.createElement("a");
  a.href = url;
  a.download = archivo.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Cerrar el mes: el IVA, lo que falta resolver y el Excel para el contador. EOS no le manda nada a nadie. */
export default function CerrarMes() {
  const t = useTranslations("cierre");
  const palabras = useFormatter();
  const actual = hoyEnParaguay().slice(0, 7);
  // Se cierra el mes que terminó.
  const [mes, setMes] = useState(() => correr(actual, -1));
  const nombreDelMes = palabras.dateTime(new Date(`${mes}-01T00:00:00Z`), { month: "long", year: "numeric", timeZone: "UTC" });

  return (
    <>
      <div className="ta-mes">
        <button type="button" className="eo-redondo" aria-label={t("mes_anterior")} onClick={() => setMes(correr(mes, -1))}>
          <ChevronLeft size={22} />
        </button>
        <b aria-live="polite">{nombreDelMes}</b>
        <button type="button" className="eo-redondo" aria-label={t("mes_siguiente")} disabled={mes >= actual} onClick={() => setMes(correr(mes, 1))}>
          <ChevronRight size={22} />
        </button>
      </div>
      <Mes key={mes} mes={mes} nombre={nombreDelMes} />
    </>
  );
}

function Mes({ mes, nombre }: { mes: string; nombre: string }) {
  const t = useTranslations("cierre");
  const tc = useTranslations("common");
  const { dinero } = useFormato();
  const { delServidor } = useErrores();
  const { irA } = useShell();
  const [carga, setCarga] = useState<Carga>({ tipo: "cargando" });
  const [vuelta, setVuelta] = useState(0);
  const [excel, setExcel] = useState<File | null>(null);
  const [bajando, setBajando] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let vigente = true;
    const poner = (c: Carga) => {
      if (vigente) setCarga(c);
    };
    const ultimo = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).toISOString().slice(0, 10);
    fetch(`/api/erp/cierre?desde=${mes}-01&hasta=${ultimo}`, { cache: "no-store" })
      .then(async (r) => {
        if (r.status === 403) return poner({ tipo: "sin_modulo" });
        const datos = await r.json().catch(() => null);
        poner(r.ok && datos ? { tipo: "listo", datos } : { tipo: "error", error: delServidor(datos?.error, t("error")) });
      })
      .catch(() => poner({ tipo: "error", error: t("error") }));
    return () => {
      vigente = false;
    };
  }, [mes, vuelta, delServidor, t]);

  if (carga.tipo === "cargando") {
    return (
      <div className="ta-leyendo" role="status" aria-label={tc("estados.cargando")}>
        <span className="ta-hueco grande" />
        <span className="ta-hueco" />
        <span className="ta-hueco" />
      </div>
    );
  }
  if (carga.tipo === "sin_modulo") return <SinGestion />;
  if (carga.tipo === "error") return <NegocioSinLeer error={carga.error} onReintentar={() => setVuelta((v) => v + 1)} />;

  const { totales, pendientes, archivo } = carga.datos;
  const avisos = leerAvisosDeCierre(carga.datos.avisos);
  const enCurso = pendientes.some((p) => p.tipo === "mes_en_curso");
  const porResolver = pendientes.filter((p) => p.tipo !== "mes_en_curso");

  // Un mes sin nada cargado no se cierra: no hay número que mostrar ni archivo que bajar.
  if (porResolver.length === 0 && avisos.length === 1 && avisos[0].tipo === "vacio") {
    return (
      <div className="eo-nada">
        <FileSpreadsheet size={28} />
        <b>{t("vacio", { mes: nombre })}</b>
        <p>{t("vacio_ayuda")}</p>
        <VerTodos onClick={() => irA("ventas", "ventas")}>{t("a_ventas")}</VerTodos>
      </div>
    );
  }

  async function bajarExcel() {
    setBajando(true);
    setError("");
    try {
      const nuevo = await traerExcel(archivo);
      bajar(nuevo);
      setExcel(nuevo);
    } catch {
      setError(t("no_bajo"));
    } finally {
      setBajando(false);
    }
  }

  const sePuedeCompartir = excel !== null && typeof navigator.canShare === "function" && navigator.canShare({ files: [excel] });

  const pendiente = (p: Pendiente) => (
    <button key={p.tipo} type="button" className="eo-fila" onClick={() => irA("compras", "compras")}>
      <span className="eo-fila-texto">
        <b>{t(`pendientes.${p.tipo as Exclude<Pendiente["tipo"], "mes_en_curso">}`, { n: p.cantidad })}</b>
        <small className={p.iva ? "eo-atencion" : undefined}>
          {p.iva ? t("iva_perdido", { monto: dinero(p.iva, "PYG") }) : t(p.tipo === "facturas_por_confirmar" ? "por_confirmar" : "sin_compra")}
        </small>
      </span>
      <ChevronRight className="ta-flecha" size={18} aria-hidden="true" />
    </button>
  );

  const renglon = (clave: Exclude<keyof typeof totales, "iva_a_pagar">) => (
    <div key={clave}>
      <dt>{t(`totales.${clave}`)}</dt>
      <dd>{dinero(totales[clave], "PYG")}</dd>
    </div>
  );

  return (
    <>
      <div className="eo-dato">
        <h2>{totales.iva_a_pagar < 0 ? t("iva_a_favor") : t("iva_a_pagar")}</h2>
        <NumeroGrande valor={Math.abs(totales.iva_a_pagar)} moneda="PYG" />
        <p>{enCurso ? t("en_curso") : t("segun")}</p>
      </div>

      {porResolver.length > 0 ? (
        <Grupo titulo={t("antes")} cantidad={porResolver.length}>
          <div className="ta-lista">{porResolver.map(pendiente)}</div>
        </Grupo>
      ) : enCurso ? null : (
        <p className="ta-hecho">
          <CircleCheck size={20} aria-hidden="true" /> {t("listo")}
        </p>
      )}

      {error ? (
        <p className="eo-nota eo-error" role="alert">
          {error}
        </p>
      ) : null}
      {sePuedeCompartir ? (
        <button
          type="button"
          className="eo-boton ta-ancho"
          // Cerrar el menú de compartir sin elegir a nadie también cae acá: no es un error.
          onClick={() => void navigator.share({ files: [excel] }).catch(() => undefined)}
        >
          <Share2 size={20} /> {t("compartir")}
        </button>
      ) : (
        <button type="button" className="eo-boton ta-ancho" disabled={bajando} onClick={() => void bajarExcel()}>
          <Download size={20} /> {bajando ? tc("estados.un_momento") : t("bajar")}
        </button>
      )}
      <p className="eo-nota ta-centro">{excel ? t("bajado") : t("nota")}</p>

      <Grupo titulo={t("numeros")}>
        <dl className="ta-datos">{(["ventas", "compras", "cobrado", "pagado", "iva_debito", "iva_credito"] as const).map(renglon)}</dl>
        {avisos.map((a) => (
          <p className="eo-nota" key={JSON.stringify(a)}>
            {a.tipo === "otro"
              ? a.texto
              : a.tipo === "vacio"
                ? t("vacio", { mes: nombre })
                : a.tipo === "anuladas"
                  ? t("anuladas", { de: a.de, n: a.cantidad })
                  : t("otra_moneda", { de: a.de, n: a.cantidad, monedas: a.monedas })}
          </p>
        ))}
      </Grupo>
    </>
  );
}
