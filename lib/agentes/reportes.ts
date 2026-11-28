import { leerFila, porcentaje, type Semana } from "../metricas/tablero-semanal.ts";
import type { Contexto, Llamar } from "./runtime.ts";

/**
 * El agente de Reportes: el tablero del dueño, los lunes a las 08:00.
 *
 * No usa modelo. Son números, y el "esto cambió mucho" es una regla escrita
 * acá (`cambioFuerte`), no una opinión: se puede leer, discutir y probar.
 *
 * Todo lo que lee sale de `agentes.reportes_semana` (v271), que solo devuelve
 * conteos y sumas. Lo que manda va al dueño, nunca a una persona.
 */

export type SemanaAgente = Semana & {
  pruebas_iniciadas: number;
  mrr_pyg: number;
  pagando_al_inicio: number;
  churn: number;
  cobros_fallidos: number;
  reembolsos: number;
  escalamientos_abiertos: number;
  escalamientos_urgentes: number;
  escalamientos_nuevos: number;
  costo_agentes_usd: number;
  mensajes_agentes: number;
  mensajes_sistema: number;
  frenados_por_tope: number;
};

const numero = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);

export function leerSemanaAgente(data: unknown): SemanaAgente {
  const f = (data && typeof data === "object" && !Array.isArray(data) ? data : {}) as Record<string, unknown>;
  return {
    ...leerFila(f),
    pruebas_iniciadas: numero(f.pruebas_iniciadas),
    mrr_pyg: numero(f.mrr_pyg),
    pagando_al_inicio: numero(f.pagando_al_inicio),
    churn: numero(f.churn),
    cobros_fallidos: numero(f.cobros_fallidos),
    reembolsos: numero(f.reembolsos),
    escalamientos_abiertos: numero(f.escalamientos_abiertos),
    escalamientos_urgentes: numero(f.escalamientos_urgentes),
    escalamientos_nuevos: numero(f.escalamientos_nuevos),
    costo_agentes_usd: numero(f.costo_agentes_usd),
    mensajes_agentes: numero(f.mensajes_agentes),
    mensajes_sistema: numero(f.mensajes_sistema),
    frenados_por_tope: numero(f.frenados_por_tope),
  };
}

/**
 * ¿Cambió mucho contra la semana anterior? Las dos condiciones a la vez:
 *   · 25 % o más de diferencia (si antes era 0, cualquier subida cuenta), y
 *   · una diferencia que no sea ruido: `minimo` en la unidad del número.
 * Con 7 cuentas, pasar de 1 a 2 es "+100 %" y no dice nada; por eso el mínimo.
 */
export function cambioFuerte(ahora: number, antes: number, minimo: number): boolean {
  const diferencia = Math.abs(ahora - antes);
  if (diferencia < minimo) return false;
  if (antes === 0) return ahora !== 0;
  return diferencia / Math.abs(antes) >= 0.25;
}

export type FilaReporte = { nombre: string; valor: string; antes: string; cambio: boolean };

const gs = (n: number) => `Gs. ${new Intl.NumberFormat("es-PY", { maximumFractionDigits: 0 }).format(Math.round(n))}`;
const usd = (n: number) => `USD ${n.toFixed(2).replace(".", ",")}`;
const pct = (n: number | null) => (n === null ? "—" : `${n} %`);

export function filasDelReporte(a: SemanaAgente, b: SemanaAgente): FilaReporte[] {
  const activacion = (s: SemanaAgente) => porcentaje(s.activadas_24h, s.cohorte_24h);
  const retencion = (s: SemanaAgente) => porcentaje(s.retenidas_30d, s.base_30d);
  const conBase = (p: number | null, parte: number, total: number) =>
    total > 0 ? `${pct(p)} (${parte} de ${total})` : "sin cuentas para medir";

  const filas: FilaReporte[] = [
    { nombre: "Altas", valor: String(a.nuevas), antes: String(b.nuevas), cambio: cambioFuerte(a.nuevas, b.nuevas, 3) },
    {
      nombre: "Pruebas iniciadas",
      valor: String(a.pruebas_iniciadas),
      antes: String(b.pruebas_iniciadas),
      cambio: cambioFuerte(a.pruebas_iniciadas, b.pruebas_iniciadas, 3),
    },
    {
      nombre: "Activación (primer valor en 24 h)",
      valor: conBase(activacion(a), a.activadas_24h, a.cohorte_24h),
      antes: pct(activacion(b)),
      cambio:
        activacion(a) !== null && activacion(b) !== null && cambioFuerte(activacion(a)!, activacion(b)!, 15),
    },
    { nombre: "Activas en la semana", valor: String(a.activas), antes: String(b.activas), cambio: cambioFuerte(a.activas, b.activas, 3) },
    { nombre: "Cuentas que pagan", valor: String(a.pagando), antes: String(b.pagando), cambio: cambioFuerte(a.pagando, b.pagando, 2) },
    { nombre: "MRR", valor: gs(a.mrr_pyg), antes: gs(b.mrr_pyg), cambio: cambioFuerte(a.mrr_pyg, b.mrr_pyg, 100_000) },
    {
      nombre: "Churn (dejaron de pagar)",
      valor: a.pagando_al_inicio > 0 ? `${a.churn} de ${a.pagando_al_inicio}` : String(a.churn),
      antes: String(b.churn),
      cambio: cambioFuerte(a.churn, b.churn, 2),
    },
    {
      nombre: "Cobros fallidos",
      valor: String(a.cobros_fallidos),
      antes: String(b.cobros_fallidos),
      cambio: cambioFuerte(a.cobros_fallidos, b.cobros_fallidos, 2),
    },
    {
      nombre: "Siguen a los 30 días",
      valor: conBase(retencion(a), a.retenidas_30d, a.base_30d),
      antes: pct(retencion(b)),
      cambio: retencion(a) !== null && retencion(b) !== null && cambioFuerte(retencion(a)!, retencion(b)!, 15),
    },
    {
      nombre: "Escalamientos abiertos",
      valor: `${a.escalamientos_abiertos}${a.escalamientos_urgentes ? ` (${a.escalamientos_urgentes} urgentes)` : ""} · ${a.escalamientos_nuevos} nuevos`,
      antes: `${b.escalamientos_abiertos} · ${b.escalamientos_nuevos} nuevos`,
      cambio: a.escalamientos_urgentes > 0 || cambioFuerte(a.escalamientos_nuevos, b.escalamientos_nuevos, 3),
    },
    {
      nombre: "Mensajes de agentes · avisos automáticos · frenados por el tope",
      valor: `${a.mensajes_agentes} · ${a.mensajes_sistema} · ${a.frenados_por_tope}`,
      antes: `${b.mensajes_agentes} · ${b.mensajes_sistema} · ${b.frenados_por_tope}`,
      cambio: false,
    },
    {
      nombre: "Costo de los agentes",
      valor: usd(a.costo_agentes_usd),
      antes: usd(b.costo_agentes_usd),
      cambio: cambioFuerte(a.costo_agentes_usd, b.costo_agentes_usd, 1),
    },
  ];

  if (a.reembolsos > 0 || b.reembolsos > 0) {
    filas.splice(8, 0, {
      nombre: "Reembolsos y reversiones",
      valor: String(a.reembolsos),
      antes: String(b.reembolsos),
      cambio: a.reembolsos > 0,
    });
  }
  return filas;
}

const escapar = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function redactarReporte(a: SemanaAgente, b: SemanaAgente, lunes: string): { asunto: string; texto: string; html: string } {
  const filas = filasDelReporte(a, b);
  const marcadas = filas.filter((f) => f.cambio).length;
  const asunto = `EOS · tu semana al ${lunes}${marcadas ? ` · ${marcadas} ${marcadas === 1 ? "cambio fuerte" : "cambios fuertes"}` : ""}`;

  const texto = [
    `Tu semana en EOS (${a.reales} cuentas reales)`,
    "",
    ...filas.map((f) => `${f.cambio ? "!! " : ""}${f.nombre}: ${f.valor} (semana anterior: ${f.antes})`),
    "",
    "!! = cambió 25 % o más contra la semana anterior, por encima del ruido.",
    "Solo cuentas reales y solo conteos. Lo armó el agente de Reportes.",
  ].join("\n");

  const celda = "padding:8px 10px;border-bottom:1px solid #e2e8f0;vertical-align:top";
  const html = `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5;color:#0f172a">
<p style="margin:0 0 12px"><strong>Tu semana en EOS</strong> · ${a.reales} cuentas reales</p>
<table style="border-collapse:collapse;width:100%;max-width:640px">
<tr><th style="${celda};text-align:left;color:#64748b;font-weight:500">Número</th><th style="${celda};text-align:left;color:#64748b;font-weight:500">Esta semana</th><th style="${celda};text-align:left;color:#64748b;font-weight:500">Anterior</th></tr>
${filas
  .map(
    (f) =>
      `<tr><td style="${celda}">${f.cambio ? '<span style="color:#b45309">●</span> ' : ""}${escapar(f.nombre)}</td><td style="${celda};font-weight:600">${escapar(f.valor)}</td><td style="${celda};color:#64748b">${escapar(f.antes)}</td></tr>`,
  )
  .join("\n")}
</table>
<p style="margin:14px 0 0;font-size:12px;color:#64748b">El punto naranja marca lo que cambió 25 % o más contra la semana anterior, por encima del ruido. Solo cuentas reales y solo conteos. Lo armó el agente de Reportes.</p>
</div>`;

  return { asunto, texto, html };
}

/** El trabajo de una corrida: leer dos semanas, redactar y mandarle al dueño. */
export async function trabajoDeReportes(
  ctx: Pick<Contexto, "enviarAlDueno">,
  opciones: {
    llamar: Llamar;
    ahora: Date;
    /** La fecha del lunes en Paraguay, AAAA-MM-DD: nombra el reporte y evita repetirlo. */
    lunes: string;
    destinos: string[];
    mandarCorreo: (correo: { para: string[]; asunto: string; texto: string; html: string }) => Promise<{ id?: string | null }>;
  },
) {
  if (opciones.destinos.length === 0) throw new Error("Falta ADMIN_EMAILS: no hay a quién mandarle el reporte.");

  const hace7 = new Date(opciones.ahora.getTime() - 7 * 24 * 60 * 60 * 1000);
  const [actual, anterior] = await Promise.all([
    opciones.llamar("reportes_semana", [opciones.ahora.toISOString()]).then(leerSemanaAgente),
    opciones.llamar("reportes_semana", [hace7.toISOString()]).then(leerSemanaAgente),
  ]);

  const correo = redactarReporte(actual, anterior, opciones.lunes);
  const envio = await ctx.enviarAlDueno({
    canal: "email",
    plantilla: `reportes/semana@${opciones.lunes}`,
    mandar: async () => {
      const r = await opciones.mandarCorreo({ para: opciones.destinos, ...correo });
      return { ok: true, proveedorId: r.id ?? null };
    },
  });

  return {
    envio,
    cambios_fuertes: filasDelReporte(actual, anterior).filter((f) => f.cambio).map((f) => f.nombre),
    cuentas_reales: actual.reales,
  };
}
