"use client";

import { useEffect, useState } from "react";
import { FileText, Scale } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";
import { diaYMesCorto } from "@/lib/eos/fecha-corta";
import type { ClaveCifra, Trazado } from "@/lib/finanzas/trazabilidad";
import Traza, { Cifra } from "../Traza";
import FinanzasFijos from "../FinanzasFijos";
import type { Frase } from "@/lib/regional/frases";
import { useFormato } from "../regional/ProveedorRegional";
import { useErrores } from "../regional/useErrores";
import { useFrases } from "../regional/useFrases";

/**
 * El resultado del período y con qué cuenta el negocio.
 *
 * ============================================================
 * LA PRIMERA FRASE DICE QUÉ NO ES
 * ============================================================
 *
 * Alguien que ve "Resultado del período" con números prolijos va a pensar que
 * puede mandárselo al contador. No puede: no hay asientos, no hay plan de
 * cuentas y no hay impuestos. Eso va arriba de todo y en texto normal, no en
 * una nota al pie, porque el daño de confundirlo con un balance lo paga el
 * usuario y no nosotros.
 *
 * ============================================================
 * LO QUE FALTA SE MUESTRA CON EL MISMO PESO QUE LO QUE HAY
 * ============================================================
 *
 * "No se puede calcular ROE ni ROA" no es una disculpa escondida: es
 * información sobre el negocio tan útil como cualquier cifra. Alguien que
 * quiere esos números ahora sabe exactamente qué le falta cargar, en vez de
 * buscar dónde está el botón.
 */

type Linea = { concepto: string; monto: number; es_subtotal: boolean };

type Resultado = {
  moneda: string;
  ventas_netas: number;
  costo_vendido: number | null;
  resultado_bruto: number | null;
  gastos_operativos: number;
  resultado_operativo: number | null;
  margen_operativo: number | null;
  lineas: Linea[];
  frases: Avisos;
  confianza: number;
  trazas: Trazado[];
};

/** El servidor nombra la línea en español; esto la ata a su traza y a su texto. */
const CIFRA_DE_LINEA = {
  "Ventas netas": "ventas_netas",
  "Costo de lo vendido": "costo_vendido",
  "Resultado bruto": "resultado_bruto",
  "Gastos operativos": "gastos_operativos",
  "Resultado operativo": "resultado_operativo",
} as const satisfies Record<string, ClaveCifra>;

type Avisos = { faltantes: Frase[]; advertencias: Frase[] };

type Posicion = {
  moneda: string;
  por_cobrar: number;
  inventario: number;
  activo_conocido: number;
  por_pagar: number;
  deuda_12_meses: number;
  pasivo_conocido: number;
  capital_de_trabajo: number;
  /** Null cuando no se debe nada: dividir por cero no da infinito, da "no aplica". */
  liquidez: number | null;
  /** Si `liquidez` es exacta o solo un piso, porque falta la caja. */
  liquidez_es_piso: boolean;
  frases: Avisos;
  lectura: Frase;
};

type Respuesta = {
  periodo: { desde: string; hasta: string };
  resultados: Resultado[];
  posiciones: Posicion[];
  aviso?: Frase;
};

export default function ResultadoView() {
  const t = useTranslations("negocio.resultado");
  const idioma = useLocale();
  const { dinero, numero, porcentaje } = useFormato();
  const { delServidor } = useErrores();
  const escribir = useFrases();
  const [datos, setDatos] = useState<Respuesta | null>(null);
  const [cargando, setCargando] = useState(true);
  /** Lo que explicó el servidor, o "" si no dijo nada. */
  const [error, setError] = useState<string | null>(null);
  /** Qué cifra está abierta, y de qué moneda: dos resultados pueden compartir clave. */
  const [abierta, setAbierta] = useState<{ moneda: string; cifra: ClaveCifra } | null>(null);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const res = await traer();
      if (!vivo) return;
      if ("error" in res) setError(res.error);
      else setDatos(res);
      setCargando(false);
    })();
    return () => {
      vivo = false;
    };
  }, []);

  if (cargando) return <p className="neg-loading" role="status">{t("armando")}</p>;
  if (error !== null) return <p className="neg-load-error" role="alert">{delServidor(error, t("fallo"))}</p>;
  if (!datos) return null;

  const moneda = datos.resultados[0]?.moneda ?? datos.posiciones[0]?.moneda ?? "PYG";

  /*
    Los costos fijos del negocio van ANTES del estado vacío, no adentro del
    resultado.

    Desde la v136 el chat sabe anotar "el capataz cobra 750.000 cada 15 días" y
    lo guarda como fijo del negocio; desde entonces esos fijos ya entran en el
    resultado y en la rentabilidad. Pero no había pantalla que los mostrara: la
    ruta de fijos estaba clavada en los personales. Se registraban, se usaban
    para calcular, y no se podían ver ni corregir.

    Y tienen que estar visibles justo cuando todavía no hay ventas, que es
    cuando un negocio nuevo carga sus costos y todavía no tiene resultado que
    mirar.
  */
  const fijosDelNegocio = (
    <FinanzasFijos
      ambito="negocio"
      moneda={moneda}
      confirmados={0}
      onGuardado={() => {
        void traer().then((res) => {
          if (!("error" in res)) setDatos(res);
        });
      }}
    />
  );

  if (datos.resultados.length === 0 && datos.posiciones.length === 0) {
    return (
      <div className="neg-resultado">
        {fijosDelNegocio}
        <p className="neg-empty-state">
          {t("vacio")}
        </p>
      </div>
    );
  }

  return (
    <div className="neg-resultado">
      {/* Los fijos van al final cuando ya hay resultado: primero lo que quedó, después de qué se compone. */}

      {datos.aviso && <p className="neg-error" role="alert">{escribir(datos.aviso)}</p>}

      {/*
        El libro para el contador (negocio-03): ventas, compras, IVA por tasa,
        cobros y pagos del mismo período que se está mirando, en un Excel que
        se abre sin explicación. Ver app/api/erp/libro-contador/route.ts.
      */}
      <p style={{ margin: "0 0 12px" }}>
        <a
          className="btn-link"
          href={`/api/erp/libro-contador?desde=${datos.periodo.desde}&hasta=${datos.periodo.hasta}`}
          download
        >
          {t("excel")}
        </a>
      </p>

      {datos.resultados.map((r) => (
        <div key={`res-${r.moneda}`} className="card" style={{ marginBottom: 16 }}>
          <div className="card-title">
            <FileText size={15} /> {datos.resultados.length > 1 ? t("que_quedo_en", { moneda: r.moneda }) : t("que_quedo")}
            {r.resultado_operativo !== null && (
              <span className={`neg-pill ${r.resultado_operativo < 0 ? "is-mal" : "is-ok"}`} style={{ marginLeft: "auto" }}>
                {r.resultado_operativo < 0 ? t("perdida") : t("ganancia")}
              </span>
            )}
          </div>
          <div className="card-sub">
            {t("del_al", {
              desde: diaYMesCorto(datos.periodo.desde, idioma),
              hasta: diaYMesCorto(datos.periodo.hasta, idioma),
            })}
          </div>

          <div className="res-lineas">
            {r.lineas.map((l) => {
              const desconocido =
                (l.concepto === "Costo de lo vendido" && r.costo_vendido === null) ||
                (l.concepto === "Resultado bruto" && r.resultado_bruto === null) ||
                (l.concepto === "Resultado operativo" && r.resultado_operativo === null);

              const cifra = l.concepto in CIFRA_DE_LINEA ? CIFRA_DE_LINEA[l.concepto as keyof typeof CIFRA_DE_LINEA] : null;

              return (
                <div key={l.concepto} className={`res-linea${l.es_subtotal ? " is-subtotal" : ""}`}>
                  <span>{cifra ? t(`lineas.${cifra}`) : l.concepto}</span>
                  {/*
                    Una raya donde no se sabe, y no un cero. Un cero acá
                    afirma que el costo fue nada, que es una afirmación
                    completamente distinta de "no se pudo costear".
                  */}
                  {desconocido ? (
                    <strong>—</strong>
                  ) : cifra ? (
                    <Cifra
                      valor={l.monto}
                      moneda={r.moneda}
                      cifra={cifra}
                      trazas={r.trazas}
                      onAbrir={(c) => setAbierta({ moneda: r.moneda, cifra: c })}
                      className={l.monto < 0 ? "is-danger" : undefined}
                    />
                  ) : (
                    <strong className={l.monto < 0 ? "is-danger" : undefined}>
                      {dinero(l.monto, r.moneda)}
                    </strong>
                  )}
                </div>
              );
            })}
          </div>

          {/*
            Pegada al resultado y no al final: quien toca un número quiere
            ver de dónde sale, no bajar buscándolo. Abrir otra cifra de la
            misma moneda reemplaza esta traza, no apila paneles.
          */}
          {abierta?.moneda === r.moneda && (
            // La key reinicia el panel al tocar otra cifra. Ver el porqué en Traza.tsx.
            <Traza
              key={abierta.cifra}
              trazas={r.trazas}
              inicial={abierta.cifra}
              moneda={r.moneda}
              onCerrar={() => setAbierta(null)}
            />
          )}

          {r.margen_operativo !== null && (
            <p className="prose">
              {t.rich("margen", { b: (x) => <strong>{x}</strong>, margen: porcentaje(r.margen_operativo) })}
            </p>
          )}

          <Notas {...r.frases} />
        </div>
      ))}

      {datos.posiciones.map((p) => (
        <section key={`pos-${p.moneda}`} className="neg-posicion" aria-label={t("con_que_contas", { moneda: p.moneda })}>
          <div className="neg-kpis">
            <div className="neg-kpi">
              <span>{t("te_deben")}</span>
              <strong>{dinero(p.por_cobrar, p.moneda)}</strong>
            </div>
            <div className="neg-kpi">
              <span>{t("mercaderia")}</span>
              <strong>{dinero(p.inventario, p.moneda)}</strong>
            </div>
            <div className="neg-kpi">
              <span>{t("debes")}</span>
              <strong>{dinero(p.pasivo_conocido, p.moneda)}</strong>
            </div>
            <div className="neg-kpi">
              <span>{t("capital")}</span>
              <strong className={p.capital_de_trabajo < 0 ? "is-mal" : undefined}>
                {dinero(p.capital_de_trabajo, p.moneda)}
              </strong>
              {p.liquidez !== null && (
                <small className="neg-metrica-nota">
                  {t("liquidez", { piso: p.liquidez_es_piso ? "si" : "no", valor: numero(p.liquidez, 2) })}
                </small>
              )}
            </div>
          </div>
          <p className="neg-posicion-lectura">
            <Scale size={13} /> {escribir(p.lectura)}
          </p>
          <Notas {...p.frases} />
        </section>
      ))}

      {fijosDelNegocio}
    </div>
  );
}

/** Lo que hay que leer antes de usar estos números, y lo que no se pudo calcular. */
function Notas({ advertencias, faltantes }: Avisos) {
  const escribir = useFrases();
  return (
    <>
      {advertencias.map((a) => (
        <p key={a.clave} className="res-advertencia">
          {escribir(a)}
        </p>
      ))}
      {faltantes.length > 0 && (
        <div className="pron-faltantes">
          {faltantes.map((f) => (
            <p key={f.clave}>{escribir(f)}</p>
          ))}
        </div>
      )}
    </>
  );
}

/** Fuera del componente: así el efecto no toca estado antes de su primer await. */
async function traer(): Promise<Respuesta | { error: string }> {
  try {
    const r = await fetch("/api/contabilidad", { cache: "no-store" });
    if (!r.ok) {
      const cuerpo = await r.json().catch(() => ({}));
      return { error: cuerpo?.error ?? "" };
    }
    return (await r.json()) as Respuesta;
  } catch {
    return { error: "" };
  }
}
