import { IDS_KB, kbComoTexto } from "../../agentes/soporte/kb.ts";
import { FILTRO, PIE_SOPORTE, PROHIBIDO_EN_RESPUESTA, SISTEMA_SOPORTE } from "../../agentes/soporte/prompt.ts";
import type { Uso } from "./costo.ts";
import type { Contexto, Llamar } from "./runtime.ts";

/**
 * El agente de Soporte (paso 6 del plan, v275).
 *
 * Cada 10 minutos toma las consultas del botón de ayuda y, para cada una:
 *   1. si es de seguridad, plata cobrada, reclamos o datos de la cuenta, la
 *      escala sin llamar al modelo (`FILTRO`);
 *   2. si no, se la pasa a Claude con la base de conocimiento, con los
 *      correos, teléfonos y números largos tapados antes de salir (regla 6);
 *   3. si la base la cubre y la respuesta pasa los controles, la contesta por
 *      correo, con copia a soporte@; si no, la escala.
 *
 * Contesta fuera del tope semanal: la persona preguntó. Una consulta vieja (el
 * agente estuvo apagado) no se contesta en automático: ya la tiene una persona
 * en soporte@, que recibe todas desde `/api/soporte`.
 */

export const VIGENCIA_MS = 2 * 60 * 60 * 1000;
export const MOTIVO_SIN_COBERTURA = "Consulta que la base de Soporte no cubre";
export const MOTIVO_SIN_PRESUPUESTO = "Soporte llegó a su tope de gasto del mes";

export type Consulta = {
  id: string;
  usuario_id: string | null;
  mensaje: string;
  pantalla: string;
  creado_en: string;
  nombre: string | null;
  email: string | null;
};

export type SalidaModelo = { responde: boolean; respuesta: string; fuentes: string[]; escalar: boolean; motivo: string };

/** Lo que devuelve la llamada al modelo. `salida` es null si rechazó o no se pudo leer. */
export type RespuestaModelo = { salida: unknown; modelo: string; uso: Uso; rechazo?: boolean };

export type ModeloSoporte = (pedido: { sistema: string; base: string; consulta: string }) => Promise<RespuestaModelo>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function leerConsultas(data: unknown): Consulta[] {
  if (!Array.isArray(data)) return [];
  return data.filter((c): c is Consulta => {
    if (!c || typeof c !== "object") return false;
    const x = c as Record<string, unknown>;
    return typeof x.id === "string" && UUID.test(x.id) && typeof x.mensaje === "string" && typeof x.creado_en === "string";
  });
}

/** Correos, teléfonos y números largos (cédula, RUC, cuentas, tarjetas) no salen hacia Claude. */
export function taparDatos(texto: string): string {
  return texto
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[correo]")
    .replace(/\+?\d[\d\s.-]{5,}\d/g, "[número]");
}

export function filtrar(mensaje: string): { motivo: string; prioridad: "urgente" | "normal" } | null {
  for (const regla of FILTRO) if (regla.patron.test(mensaje)) return { motivo: regla.motivo, prioridad: regla.prioridad };
  return null;
}

/** La salida del modelo, validada. Cualquier cosa rara es "no responde". */
export function validarSalida(salida: unknown): { ok: true; respuesta: string; fuentes: string[] } | { ok: false; motivo: string } {
  if (!salida || typeof salida !== "object") return { ok: false, motivo: "salida ilegible" };
  const s = salida as Partial<SalidaModelo>;
  if (s.escalar === true || s.responde !== true) return { ok: false, motivo: String(s.motivo || "el modelo escaló").slice(0, 200) };
  const respuesta = typeof s.respuesta === "string" ? s.respuesta.trim() : "";
  const fuentes = Array.isArray(s.fuentes) ? s.fuentes.filter((f): f is string => typeof f === "string") : [];
  if (respuesta.length < 20 || respuesta.length > 1500) return { ok: false, motivo: "respuesta de largo raro" };
  if (fuentes.length === 0 || !fuentes.every((f) => IDS_KB.has(f))) return { ok: false, motivo: "sin fuentes de la base" };
  if (PROHIBIDO_EN_RESPUESTA.test(respuesta)) return { ok: false, motivo: "la respuesta decía algo prohibido" };
  return { ok: true, respuesta, fuentes };
}

const escapar = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function nombreSeguro(nombre: string | null): string | null {
  const limpio = (nombre ?? "").replace(/[^\p{L}\p{M}'\- ]/gu, "").trim().slice(0, 40);
  return limpio || null;
}

export function redactarRespuesta(datos: { nombre: string | null; respuesta: string; pregunta: string }) {
  const nombre = nombreSeguro(datos.nombre);
  const saludo = nombre ? `Hola, ${nombre}:` : "Hola:";
  const cita = datos.pregunta.trim().slice(0, 600);
  const texto = [saludo, "", datos.respuesta, "", "EOS", "", `Tu consulta: «${cita}»`, "", PIE_SOPORTE].join("\n");
  const html = `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#0f172a;max-width:560px">
<p style="margin:0 0 14px">${escapar(saludo)}</p>
${datos.respuesta
  .split(/\n{2,}/)
  .map((p) => `<p style="margin:0 0 14px">${escapar(p)}</p>`)
  .join("\n")}
<p style="margin:0 0 14px">EOS</p>
<p style="margin:18px 0 0;padding:10px 12px;border-left:3px solid #e2e8f0;color:#64748b;font-size:13px">Tu consulta: «${escapar(cita)}»</p>
<p style="margin:18px 0 0;font-size:12px;color:#64748b">${escapar(PIE_SOPORTE)}</p>
</div>`;
  return { asunto: "Re: tu consulta en EOS", texto, html };
}

export type CorreoSoporte = { para: string; asunto: string; texto: string; html: string };

export async function trabajoDeSoporte(
  ctx: Pick<Contexto, "enviar" | "escalar" | "anotarUso" | "puedeGastar">,
  opciones: {
    llamar: Llamar;
    ahora: Date;
    version: string;
    /** null si no hay clave de Anthropic: no se contesta nada en automático. */
    modelo: ModeloSoporte | null;
    mandarCorreo: (correo: CorreoSoporte) => Promise<{ id?: string | null }>;
  },
) {
  const consultas = leerConsultas(await opciones.llamar("soporte_tomar", [20]));
  const cuenta = { consultas: consultas.length, contestadas: 0, escaladas: 0, viejas: 0, sin_modelo: 0, reintentar: 0 };
  const cerrar = (id: string, error: string | null = null) => opciones.llamar("cerrar_evento", [id, error]);

  for (const c of consultas) {
    try {
      if (opciones.ahora.getTime() - Date.parse(c.creado_en) > VIGENCIA_MS) {
        cuenta.viejas += 1;
        await cerrar(c.id);
        continue;
      }

      const filtro = filtrar(c.mensaje);
      if (filtro) {
        await ctx.escalar({ usuarioId: c.usuario_id, motivo: filtro.motivo, prioridad: filtro.prioridad, contexto: { evento: c.id, pantalla: c.pantalla } });
        cuenta.escaladas += 1;
        await cerrar(c.id);
        continue;
      }

      if (!opciones.modelo || !c.usuario_id || !c.email) {
        cuenta.sin_modelo += 1;
        await cerrar(c.id);
        continue;
      }

      if (!(await ctx.puedeGastar())) {
        await ctx.escalar({ usuarioId: null, motivo: MOTIVO_SIN_PRESUPUESTO, prioridad: "normal" });
        cuenta.escaladas += 1;
        await cerrar(c.id);
        continue;
      }

      const r = await opciones.modelo({ sistema: SISTEMA_SOPORTE, base: kbComoTexto(), consulta: taparDatos(c.mensaje) });
      ctx.anotarUso(r.modelo, r.uso);

      const validada = r.rechazo ? ({ ok: false, motivo: "el modelo no quiso contestar" } as const) : validarSalida(r.salida);
      if (!validada.ok) {
        await ctx.escalar({
          usuarioId: c.usuario_id,
          motivo: MOTIVO_SIN_COBERTURA,
          prioridad: "normal",
          contexto: { evento: c.id, pantalla: c.pantalla, por_que: validada.motivo },
        });
        cuenta.escaladas += 1;
        await cerrar(c.id);
        continue;
      }

      const correo = redactarRespuesta({ nombre: c.nombre, respuesta: validada.respuesta, pregunta: c.mensaje });
      const estado = await ctx.enviar({
        usuarioId: c.usuario_id,
        canal: "email",
        plantilla: `soporte/respuesta@${opciones.version}`,
        fueraDelTope: true,
        mandar: async () => {
          const envio = await opciones.mandarCorreo({ para: c.email as string, ...correo });
          return { ok: true, proveedorId: envio.id ?? null, detalle: `fuentes: ${validada.fuentes.join(",")}` };
        },
      });
      if (estado === "enviado") cuenta.contestadas += 1;
      else
        await ctx.escalar({
          usuarioId: c.usuario_id,
          motivo: MOTIVO_SIN_COBERTURA,
          prioridad: "normal",
          contexto: { evento: c.id, por_que: `no se pudo mandar la respuesta (${estado})` },
        });
      await cerrar(c.id);
    } catch (e) {
      // Se suelta para reintentar (hasta 5 veces); la persona ya la tiene en soporte@.
      cuenta.reintentar += 1;
      await cerrar(c.id, e instanceof Error ? e.message : String(e)).catch(() => null);
    }
  }

  return cuenta;
}
