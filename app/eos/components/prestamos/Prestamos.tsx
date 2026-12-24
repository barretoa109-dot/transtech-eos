"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

import { hoyEnParaguay } from "@/lib/fecha";
import { formatearMonto } from "@/lib/finanzas/formato";
import { leerMonto } from "@/lib/finanzas/gastoRapido";
import { MONEDAS } from "@/lib/finanzas/monedas";
import type { Espacio } from "../espacios";
import { NumeroGrande } from "../shell/piezas";
import CampoConBarra from "./CampoConBarra";
import Comparador, { type Oferta } from "./Comparador";
import { escribirMeses, escribirTasa, leerTasa, t } from "./formato";
import { calcularPrestamo, sumarMeses, type EntradaPrestamo } from "./motor";
import TablaCuotas from "./TablaCuotas";

const MAXIMO_OFERTAS = 3;
const PLAZO_MAXIMO = 360;

/** Tramos de `[hasta, de a cuánto]`: la barra es fina abajo y rápida arriba. */
function escala(desde: number, ...tramos: [hasta: number, paso: number][]): number[] {
  const valores = [desde];
  for (const [hasta, paso] of tramos) while (valores[valores.length - 1] < hasta) valores.push(valores[valores.length - 1] + paso);
  return valores;
}

const MONTOS_PYG = escala(500_000, [10_000_000, 500_000], [50_000_000, 1_000_000], [200_000_000, 5_000_000], [1_000_000_000, 50_000_000]);
const MONTOS_OTRAS = escala(100, [2_000, 100], [10_000, 500], [50_000, 1_000], [200_000, 5_000]);
const PLAZOS = escala(1, [24, 1], [60, 3], [PLAZO_MAXIMO, 12]);
const TASAS = escala(0, [60, 0.5]);

type Formulario = {
  moneda: string;
  capital: number | null;
  plazo: number | null;
  tasa: number | null;
  tipoTasa: EntradaPrestamo["tasa"]["tipo"];
  sistema: EntradaPrestamo["sistema"];
  gastoInicial: number | null;
  gastoInicialTipo: EntradaPrestamo["cargos"][number]["tipo"];
  gastoCuota: number | null;
  iva: boolean;
};

// La tasa empieza vacía: poner una sería inventar un precio.
const INICIAL: Formulario = {
  moneda: "PYG",
  capital: 10_000_000,
  plazo: 12,
  tasa: null,
  tipoTasa: "TNA",
  sistema: "frances",
  gastoInicial: null,
  gastoInicialTipo: "porcentaje_capital",
  gastoCuota: null,
  iva: false,
};

function aEntrada(f: Formulario): EntradaPrestamo | null {
  if (!f.capital || !f.plazo || f.tasa === null) return null;
  const cargos: EntradaPrestamo["cargos"] = [];
  if (f.gastoInicial) {
    cargos.push({ nombre: t("calculadora.gasto_inicial"), tipo: f.gastoInicialTipo, valor: f.gastoInicial, momento: "al_desembolso" });
  }
  if (f.gastoCuota) {
    cargos.push({ nombre: t("calculadora.gasto_cuota"), tipo: "fijo", valor: f.gastoCuota, momento: "cada_cuota" });
  }
  return {
    moneda: f.moneda,
    capital: f.capital,
    tasa: { valor: f.tasa, tipo: f.tipoTasa },
    plazo_meses: f.plazo,
    sistema: f.sistema,
    cargos,
    iva_interes_pct: f.iva ? 10 : null,
    primera_cuota: sumarMeses(hoyEnParaguay(), 1),
  };
}

const leerPlata = (texto: string) => leerMonto(texto)?.monto ?? null;

function leerPlazo(texto: string): number | null {
  const n = Number(texto.match(/\d+/)?.[0]);
  return n >= 1 && n <= PLAZO_MAXIMO ? n : null;
}

/** Lo que solo sabe el servidor: cuánto queda en un mes normal, con todo pagado. */
type Contexto = {
  queda_por_mes: { moneda: string; monto: number } | null;
};

/**
 * Cuánto sale un préstamo antes de pedirlo, y cómo queda el mes con esa cuota.
 *
 * EOS no opina si te lo van a dar ni cuál elegir: hace la cuenta con lo que
 * dice la oferta. Las ofertas viven en la pantalla hasta que exista
 * `/api/finanzas/prestamos/ofertas`.
 */
export default function Prestamos({ espacio }: { espacio: Espacio }) {
  const [form, setForm] = useState<Formulario>(INICIAL);
  const [nombre, setNombre] = useState("");
  const [ofertas, setOfertas] = useState<(Oferta & { form: Formulario })[]>([]);
  const [editando, setEditando] = useState<number | null>(null);
  const [contexto, setContexto] = useState<Contexto | null>(null);
  const arriba = useRef<HTMLDivElement | null>(null);
  const proximaId = useRef(1);

  useEffect(() => {
    const corte = new AbortController();
    // Si no contesta, la calculadora sirve igual: solo falta cómo queda el mes.
    fetch(`/api/finanzas/prestamos/contexto?ambito=${espacio}`, { cache: "no-store", signal: corte.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then(setContexto)
      .catch(() => undefined);
    return () => corte.abort();
  }, [espacio]);

  const cambiar = (cambios: Partial<Formulario>) => setForm((f) => ({ ...f, ...cambios }));
  const plata = (n: number) => formatearMonto(n, form.moneda);

  const entrada = aEntrada(form);
  const calculado = entrada ? calcularPrestamo(entrada) : null;
  const resultado = calculado && calculado.recibe > 0 ? calculado : null;
  const cambiaLaCuota = form.sistema === "aleman" || form.iva;

  const hoyQueda = contexto?.queda_por_mes?.moneda === form.moneda ? contexto.queda_por_mes.monto : null;
  const queda = hoyQueda !== null && resultado ? hoyQueda - resultado.primera_cuota : null;

  function terminar() {
    setEditando(null);
    setNombre("");
  }

  function guardar() {
    if (!entrada || !resultado) return;
    const id = editando ?? proximaId.current++;
    const oferta = { id, nombre: nombre.trim() || t("ofertas.sin_nombre", { n: id }), entrada, resultado, form };
    setOfertas((lista) => (editando === null ? [...lista, oferta] : lista.map((o) => (o.id === id ? oferta : o))));
    terminar();
  }

  const lleno = editando === null && ofertas.length >= MAXIMO_OFERTAS;

  return (
    <div className="pr" ref={arriba}>
      <div className="pr-cuerpo">
        <div className="pr-datos">
          <CampoConBarra
            etiqueta={t("calculadora.monto")}
            valor={form.capital}
            escala={form.moneda === "PYG" ? MONTOS_PYG : MONTOS_OTRAS}
            ejemplo={plata(0)}
            modo={form.moneda === "PYG" ? "numeric" : "decimal"}
            escribir={plata}
            leer={leerPlata}
            onValor={(capital) => cambiar({ capital })}
          />
          <CampoConBarra
            etiqueta={t("calculadora.plazo")}
            valor={form.plazo}
            escala={PLAZOS}
            ejemplo={escribirMeses(12)}
            escribir={escribirMeses}
            leer={leerPlazo}
            onValor={(plazo) => cambiar({ plazo })}
          />
          <CampoConBarra
            etiqueta={t("calculadora.tasa")}
            valor={form.tasa}
            escala={TASAS}
            ejemplo="0 %"
            modo="decimal"
            escribir={escribirTasa}
            leer={leerTasa}
            onValor={(tasa) => cambiar({ tasa })}
          />

          <details className="eo-detalles">
            <summary>
              {t("calculadora.mas")} <ChevronDown size={18} />
            </summary>
            <div className="eo-campos">
              <label>
                {t("calculadora.moneda")}
                <select
                  value={form.moneda}
                  onChange={(e) =>
                    // Diez millones de guaraníes no son diez millones de dólares: el monto se vuelve a poner.
                    cambiar({
                      moneda: e.target.value,
                      capital: e.target.value === "PYG" ? INICIAL.capital : 1_000,
                      gastoCuota: null,
                      ...(form.gastoInicialTipo === "fijo" ? { gastoInicial: null } : {}),
                    })
                  }
                >
                  {Object.entries(MONEDAS).map(([codigo, m]) => (
                    <option key={codigo} value={codigo}>
                      {m.nombre}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t("calculadora.tipo_tasa")}
                <select value={form.tipoTasa} onChange={(e) => cambiar({ tipoTasa: e.target.value as Formulario["tipoTasa"] })}>
                  <option value="TNA">{t("calculadora.nominal")}</option>
                  <option value="TEA">{t("calculadora.efectiva")}</option>
                </select>
              </label>
              <label>
                {t("calculadora.sistema")}
                <select value={form.sistema} onChange={(e) => cambiar({ sistema: e.target.value as Formulario["sistema"] })}>
                  <option value="frances">{t("calculadora.frances")}</option>
                  <option value="aleman">{t("calculadora.aleman")}</option>
                </select>
              </label>
              <Gasto
                key={`inicial-${form.gastoInicialTipo}-${form.moneda}`}
                etiqueta={t("calculadora.gasto_inicial")}
                valor={form.gastoInicial}
                escribir={form.gastoInicialTipo === "fijo" ? plata : escribirTasa}
                leer={form.gastoInicialTipo === "fijo" ? leerPlata : leerTasa}
                onValor={(gastoInicial) => cambiar({ gastoInicial })}
              >
                <select
                  className="pr-unidad"
                  aria-label={t("calculadora.gasto_inicial_unidad")}
                  value={form.gastoInicialTipo}
                  onChange={(e) => cambiar({ gastoInicialTipo: e.target.value as Formulario["gastoInicialTipo"], gastoInicial: null })}
                >
                  <option value="porcentaje_capital">%</option>
                  <option value="fijo">{MONEDAS[form.moneda].simbolo}</option>
                </select>
              </Gasto>
              <Gasto
                key={`cuota-${form.moneda}`}
                etiqueta={t("calculadora.gasto_cuota")}
                valor={form.gastoCuota}
                escribir={plata}
                leer={leerPlata}
                onValor={(gastoCuota) => cambiar({ gastoCuota })}
              />
              <label>
                {t("calculadora.iva")}
                <input type="checkbox" checked={form.iva} onChange={(e) => cambiar({ iva: e.target.checked })} />
              </label>
            </div>
          </details>
        </div>

        <section className="pr-resultado" aria-label={t("resultado.titulo")}>
          {!resultado ? (
            <p className="pr-falta">
              {t(
                calculado
                  ? "calculadora.gastos_de_mas"
                  : form.capital && form.plazo
                    ? "calculadora.falta_tasa"
                    : "calculadora.falta_monto",
              )}
            </p>
          ) : (
            <>
              <h2>{t(cambiaLaCuota ? "resultado.primera" : "resultado.cuota")}</h2>
              <NumeroGrande valor={resultado.primera_cuota} moneda={form.moneda} />
              {cambiaLaCuota ? <p>{t("resultado.ultima", { monto: plata(resultado.ultima_cuota) })}</p> : null}
              {queda !== null && hoyQueda !== null ? (
                <p className={`pr-queda${queda < 0 ? " no" : ""}`} role="status">
                  {queda < 0
                    ? t("resultado.falta", { monto: plata(-queda) })
                    : t("resultado.queda", { monto: plata(queda), hoy: plata(hoyQueda) })}
                </p>
              ) : null}

              <dl>
                <Renglon nombre={t("resultado.recibe")} valor={plata(resultado.recibe)} />
                <Renglon nombre={t("resultado.intereses")} valor={plata(resultado.total_intereses)} />
                {form.iva ? (
                  <Renglon nombre={t("resultado.iva")} valor={plata(resultado.cuotas.reduce((s, c) => s + c.iva, 0))} />
                ) : null}
                {resultado.total_cargos > 0 ? (
                  <Renglon nombre={t("resultado.gastos")} valor={plata(resultado.total_cargos)} />
                ) : null}
                <Renglon nombre={t("resultado.total")} valor={plata(resultado.total_a_pagar)} />
                <Renglon
                  nombre={t("resultado.costo")}
                  ayuda={t("resultado.costo_ayuda")}
                  valor={escribirTasa(resultado.costo_total_anual)}
                />
              </dl>
              {resultado.avisos.includes("faltan_cargos") ? <p>{t("resultado.faltan_cargos")}</p> : null}

              <TablaCuotas resultado={resultado} moneda={form.moneda} />

              {lleno ? (
                <p className="pr-sumar">{t("ofertas.llenas")}</p>
              ) : (
                <form
                  className="pr-sumar"
                  onSubmit={(e) => {
                    e.preventDefault();
                    guardar();
                  }}
                >
                  <label>
                    {t("ofertas.nombre")}
                    <input
                      type="text"
                      maxLength={40}
                      autoComplete="off"
                      placeholder={t("ofertas.nombre_ejemplo")}
                      value={nombre}
                      onChange={(e) => setNombre(e.target.value)}
                    />
                  </label>
                  <div className="eo-par-botones">
                    <button type="submit" className="eo-boton">
                      {t(editando === null ? "ofertas.sumar" : "ofertas.guardar")}
                    </button>
                    {editando !== null ? (
                      <button type="button" className="eo-boton segundo" onClick={terminar}>
                        {t("ofertas.cancelar")}
                      </button>
                    ) : null}
                  </div>
                </form>
              )}
            </>
          )}
        </section>
      </div>

      {ofertas.length > 0 ? (
        <Comparador
          ofertas={ofertas}
          editando={editando}
          onEditar={(o) => {
            const guardada = ofertas.find((x) => x.id === o.id);
            if (!guardada) return;
            setForm(guardada.form);
            setNombre(o.nombre);
            setEditando(o.id);
            arriba.current?.scrollIntoView({ block: "start" });
          }}
          onQuitar={(id) => {
            setOfertas((lista) => lista.filter((o) => o.id !== id));
            if (editando === id) terminar();
          }}
        />
      ) : null}

      <p className="eo-nota">{t("resultado.no_es_oferta")}</p>
    </div>
  );
}

function Renglon({ nombre, ayuda, valor }: { nombre: string; ayuda?: string; valor: string }) {
  return (
    <div>
      <dt>
        {nombre}
        {ayuda ? <small>{ayuda}</small> : null}
      </dt>
      <dd>{valor}</dd>
    </div>
  );
}

/** Un gasto que puede no estar: vacío es "no me dijeron", no cero. */
function Gasto({
  etiqueta,
  valor,
  escribir,
  leer,
  onValor,
  children,
}: {
  etiqueta: string;
  valor: number | null;
  escribir: (n: number) => string;
  leer: (texto: string) => number | null;
  onValor: (n: number | null) => void;
  children?: React.ReactNode;
}) {
  const [texto, setTexto] = useState<string | null>(null);
  return (
    <div className="pr-gasto">
      <label>
        {etiqueta}
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder={escribir(0)}
          value={texto ?? (valor === null ? "" : escribir(valor))}
          onChange={(e) => {
            setTexto(e.target.value);
            onValor(leer(e.target.value));
          }}
          onBlur={() => setTexto(null)}
        />
      </label>
      {children}
    </div>
  );
}
