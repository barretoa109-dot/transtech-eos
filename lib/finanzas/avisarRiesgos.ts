import { leerTarjetas } from "./leerTarjetas.ts";
import { armarPanorama, tramoHastaElProximoIngreso } from "./panorama.ts";
import { medirRitmo, redactarRitmo } from "./ritmo.ts";
import { armarSaldoLibre } from "./saldoLibre.ts";
import { codigoMoneda, soloDe } from "./monedas.ts";
import { detectarRiesgo, redactarAviso } from "./riesgo.ts";
import { convieneAvisar, TITULO_AVISO } from "./avisos.ts";
import { enviarAviso, pushConfigurado, resumirParaPush, type Suscripcion } from "../push/enviar.ts";
import { avisarNativo } from "../push/nativo.ts";
import { leerPreferencias } from "../push/preferencias.ts";
import type { Deuda } from "./deudas.ts";
import type { Fijo } from "./fijos.ts";
import { hoyEnParaguay } from "../fecha.ts";
import { formatearMonto } from "./formato.ts";
import { leerPorPaginas } from "../avisos-paginas.ts";
import { detectarGastosAnormales, redactarGastoAnormal, type GastoHistorico } from "../erp/gasto-anormal.ts";

/**
 * Que el aviso salga solo.
 *
 * La fase 3 de la hoja de ruta pide "notificaciones de salida, nunca de
 * entrada": EOS avisa, el usuario no responde ahí para cargar datos. Este
 * módulo es esa salida.
 *
 * Se llama desde el cron diario. La detección en sí es pura y vive en
 * `riesgo.ts`; acá está el I/O y las reglas de a quién y por dónde.
 */

const HORIZONTE_DIAS = 45;

export type EnviarCorreo = (args: { para: string; asunto: string; texto: string }) => Promise<void>;

export type ResumenAvisos = {
  evaluados: number;
  con_riesgo: number;
  avisados: number;
  omitidos_por_repetido: number;
  sin_canal: number;
  /** No contrató el módulo de avisos: EOS mira, pero no interrumpe. */
  sin_modulo: number;
  /** No se pudo leer el historial: se calla para no repetir. */
  sin_historial: number;
};

function sumarDias(iso: string, dias: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
}

function num(valor: unknown): number {
  const n = typeof valor === "string" ? Number(valor) : Number(valor ?? 0);
  return Number.isFinite(n) ? n : 0;
}

export async function avisarRiesgos(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- los tipos generados no incluyen estas tablas
  admin: any,
  opciones: { hoy: string; enviarCorreo?: EnviarCorreo },
): Promise<ResumenAvisos> {
  const { hoy } = opciones;
  const hasta = sumarDias(hoy, HORIZONTE_DIAS);

  const resumen: ResumenAvisos = {
    evaluados: 0,
    con_riesgo: 0,
    avisados: 0,
    omitidos_por_repetido: 0,
    sin_canal: 0,
    sin_modulo: 0,
    sin_historial: 0,
  };

  // Solo se evalúa a quien ya definió su Constitución Financiera: sin saldo de
  // partida no hay nada que simular, y EOS no inventa uno para poder alarmar.
  const { filas: usuarios, error: errorPoliticas } = await leerPorPaginas<{
    usuario_id: string;
    moneda: string | null;
    saldo_inicial: number | string;
    saldo_inicial_fecha: string;
    reserva_minima: number | string;
    porcentaje_ahorro: number | string;
  }>((desde, fin) =>
    admin
      .from("eos_finanzas_politica")
      .select("usuario_id,moneda,saldo_inicial,saldo_inicial_fecha,reserva_minima,porcentaje_ahorro")
      .order("usuario_id")
      .range(desde, fin),
  );
  if (errorPoliticas) console.error("Riesgo: no se pudieron leer todas las cuentas:", errorPoliticas);

  for (const politica of usuarios) {
    const uid = politica.usuario_id;
    resumen.evaluados += 1;

    try {
      /*
       * Que EOS avise solo es una función contratable.
       *
       * La pantalla del panel muestra la curva a quien contrató el panel; esto
       * —el correo que llega sin que el usuario entre— es el módulo "alertas".
       * Se pregunta acá y no afuera porque es una fila por usuario: filtrarlo
       * en la consulta de políticas obligaría a un join sobre una función
       * `security definer`, y esa función es justamente la única fuente de
       * verdad del acceso.
       */
      const { data: tieneAlertas } = await admin.rpc("eos_tiene_modulo", {
        p_usuario_id: uid,
        p_modulo: "alertas",
      });

      if (tieneAlertas !== true) {
        resumen.sin_modulo += 1;
        continue;
      }

      const [movimientos, conciliaciones, fijos, deudas, previo, avisoGastoAnormal] = await Promise.all([
        // Por páginas: del más viejo al más nuevo, el corte de 1000 filas de
        // la base dejaba afuera justo los movimientos recientes.
        leerPorPaginas<Record<string, unknown>>((desde, fin) =>
          admin
            .from("eos_movimientos_financieros")
            .select("id,tipo,monto,moneda,fecha,categoria,descripcion,recurrente")
            .eq("usuario_id", uid)
            .eq("ambito", "personal")
            .order("fecha", { ascending: true })
            .order("id")
            .range(desde, fin),
        ),
        admin
          .from("eos_finanzas_conciliaciones")
          .select("fecha,saldo_declarado")
          .eq("usuario_id", uid),
        admin
          .from("eos_finanzas_fijos")
          .select("tipo,descripcion,monto,moneda,dia_del_mes,pagado_hasta")
          .eq("usuario_id", uid)
          .eq("ambito", "personal")
          .eq("activo", true),
        admin
          .from("eos_finanzas_deudas")
          .select(
            "acreedor,tipo,moneda,saldo_declarado,saldo_declarado_el,cuota_monto,cuota_dia,cuotas_totales,cuotas_pagadas,vence_el,estado,preocupa",
          )
          .eq("ambito", "personal")
          .eq("usuario_id", uid)
          .neq("estado", "saldada"),
        admin
          .from("eos_finanzas_avisos_riesgo")
          .select("fecha_riesgo,faltante")
          .eq("usuario_id", uid)
          .order("fecha_riesgo", { ascending: false })
          .limit(1)
          .maybeSingle(),
        admin
          .from("eos_finanzas_avisos")
          .select("tipo,clave")
          .eq("usuario_id", uid)
          .eq("tipo", "gasto_anormal")
          .maybeSingle(),
      ]);
      // Con la mitad de los movimientos, el saldo da cualquier cosa.
      if (movimientos.error) throw movimientos.error;

      /*
       * Solo la moneda principal, igual que el panel.
       *
       * Antes se sumaba todo junto y los dólares del ahorro tapaban un
       * faltante en guaraníes: el aviso decía "te alcanza" con plata que no se
       * va a vender. Ver el comentario largo en `app/api/finanzas/riesgo`, que
       * hace exactamente lo mismo — y tiene que seguir haciéndolo, porque si
       * los dos caminos se separan el usuario recibe un correo que no coincide
       * con lo que ve en pantalla.
       */
      const principal = codigoMoneda(politica.moneda, "PYG");
      const deLaPrincipal = (filas: Record<string, unknown>[]) =>
        filas.filter((f) => codigoMoneda(f.moneda, principal) === principal);

      /*
       * Las tarjetas también, o el aviso por correo diría otra cosa que el
       * panel. Ya pasó con las cuotas de deuda: dos pantallas dando números
       * distintos sobre la misma plata, y una de las dos mintiendo.
       */
      const { obligaciones: deTarjetas, tarjetas } = await leerTarjetas(admin, uid, { desde: hoy, hasta });

      const panorama = armarPanorama({
        hoy,
        hasta,
        obligacionesTarjeta: soloDe(deTarjetas, principal),
        saldoInicial: num(politica.saldo_inicial),
        saldoInicialFecha: politica.saldo_inicial_fecha,
        reservaMinima: num(politica.reserva_minima),
        movimientos: deLaPrincipal(movimientos.filas).map((m) => ({
          tipo: m.tipo as "ingreso" | "gasto" | "compromiso",
          monto: num(m.monto),
          fecha: m.fecha as string,
          descripcion: (m.descripcion as string | null) ?? null,
        })),
        conciliaciones: ((conciliaciones.data ?? []) as Record<string, unknown>[]).map((c) => ({
          fecha: c.fecha as string,
          saldo_declarado: num(c.saldo_declarado),
        })),
        fijos: deLaPrincipal((fijos.data ?? []) as Record<string, unknown>[]).map<Fijo>((f) => ({
          tipo: f.tipo === "ingreso" ? "ingreso" : "gasto",
          descripcion: f.descripcion as string,
          monto: num(f.monto),
          dia_del_mes: f.dia_del_mes as number,
          pagado_hasta: (f.pagado_hasta as string | null | undefined) ?? null,
        })),
        deudas: (deLaPrincipal(deudas.data ?? []) as unknown as Deuda[]).map((d) => ({
          ...d,
          saldo_declarado: num(d.saldo_declarado),
          cuota_monto: d.cuota_monto === null ? null : num(d.cuota_monto),
        })),
      });

      const riesgo = detectarRiesgo({
        hoy,
        saldoActual: panorama.saldoActual,
        reservaMinima: panorama.reservaMinima,
        egresos: panorama.egresos,
        ingresos: panorama.ingresos,
      });

      if (riesgo) {
        resumen.con_riesgo += 1;

        // Si no se puede leer el historial de avisos, NO se avisa.
        //
        // Parece contradictorio callar por un error de lectura, pero la
        // alternativa es peor: sin historial, `convieneAvisar` diría que sí
        // todos los días y el usuario recibiría el mismo susto cinco veces
        // seguidas. Si EOS no puede saber si ya avisó, no vuelve a avisar.
        if (previo.error) {
          console.error("Riesgo: no se pudo leer el historial de avisos:", previo.error);
          resumen.sin_historial += 1;
        } else {
          const anterior = previo.data
            ? {
                fecha_riesgo: previo.data.fecha_riesgo as string,
                faltante: num(previo.data.faltante),
              }
            : null;

          if (!convieneAvisar(riesgo, anterior)) {
            resumen.omitidos_por_repetido += 1;
          } else {
            const texto = redactarAviso(riesgo, principal);
            const entregado = await entregarAviso(admin, uid, texto, opciones.enviarCorreo, {
              familia: "finanzas",
              tipo: "faltante",
              clave: riesgo.fecha,
            });

            if (!entregado) {
              // Sin canal no se anota el aviso: si mañana el usuario activa el
              // push, tiene que enterarse del problema que sigue vigente.
              resumen.sin_canal += 1;
            } else {
              await admin.from("eos_finanzas_avisos_riesgo").upsert(
                {
                  usuario_id: uid,
                  fecha_riesgo: riesgo.fecha,
                  faltante: riesgo.faltante,
                  veces: anterior && anterior.fecha_riesgo === riesgo.fecha ? 2 : 1,
                  enviado_en: new Date().toISOString(),
                },
                { onConflict: "usuario_id,fecha_riesgo" },
              );

              resumen.avisados += 1;
            }
          }
        }
      }

      // Con un faltante a la vista ya se avisó algo peor: no se suma el ritmo.
      if (!riesgo) {
        const tramo = tramoHastaElProximoIngreso(panorama, hoy);
        const ahorro = (panorama.aplicado.ingresos * num(politica.porcentaje_ahorro)) / 100;
        const ritmo = medirRitmo({
          hoy,
          movimientos: deLaPrincipal(movimientos.filas).map((m) => ({
            tipo: m.tipo as "ingreso" | "gasto" | "compromiso",
            monto: num(m.monto),
            fecha: m.fecha as string,
            descripcion: (m.descripcion as string | null) ?? null,
          })),
          previstos: [...panorama.series, ...panorama.egresos].map((x) => x.descripcion),
          acreedores: [
            ...((deudas.data ?? []) as { acreedor: string }[]).map((d) => d.acreedor),
            ...tarjetas.map((t) => t.nombre ?? t.emisor),
          ],
          // La misma cuenta que el `disponible_real` del panel: el aviso y la
          // pantalla no pueden decir dos cosas.
          saldoLibre: armarSaldoLibre({
            hoy,
            disponibleReal: panorama.saldoActual - tramo.total - panorama.reservaMinima - ahorro,
            tramo,
          }),
        });
        const texto = redactarRitmo(ritmo, principal);

        if (texto) {
          resumen.con_riesgo += 1;
          const resultado = await avisarRitmo(admin, uid, texto, hoy, ritmo.hasta, opciones.enviarCorreo);
          resumen[resultado] += 1;
        }
      }

      /*
       * ============================================================
       * EL GASTO QUE NO SE PARECE A NADA, AHORA TAMBIÉN EN PERSONAL
       * ============================================================
       *
       * Mismo detector que ya usa el negocio desde la v128
       * (`lib/erp/gasto-anormal.ts`, genérico: no sabe de ERP). Es
       * independiente del faltante de plata de arriba — un mes puede estar
       * sano de liquidez y tener igual un gasto que no se parece a nada de lo
       * habitual — así que no se gatea con `if (!riesgo)`.
       */
      if (avisoGastoAnormal.error) {
        console.error("Riesgo: no se pudo leer el historial de avisos de gasto anormal:", avisoGastoAnormal.error);
      } else {
        const gastosPersonales = deLaPrincipal(movimientos.filas)
          .filter((m) => m.tipo === "gasto")
          .map<GastoHistorico>((m) => ({
            id: String(m.id),
            fecha: m.fecha as string,
            monto: num(m.monto),
            moneda: m.moneda as string | null,
            categoria: (m.categoria as string | null) ?? null,
            descripcion: (m.descripcion as string | null) ?? null,
            recurrente: (m.recurrente as boolean | null) ?? null,
          }));

        const fijosDeclarados = ((fijos.data ?? []) as Record<string, unknown>[]).map((f) => ({
          categoria: null,
          descripcion: (f.descripcion as string | null) ?? null,
        }));

        const anormales = detectarGastosAnormales({ hoy, gastos: gastosPersonales, fijos: fijosDeclarados });
        const claveVigente = anormales
          .map((g) => g.clave)
          .sort()
          .join(",");
        const claveAnotada = (avisoGastoAnormal.data?.clave as string | undefined) ?? null;

        if (!claveVigente && claveAnotada) {
          // Ya no hay nada raro: se repuso, se cargó como fijo, o pasó el
          // tiempo. Se borra para que, si vuelve, se avise de nuevo.
          await admin.from("eos_finanzas_avisos").delete().eq("usuario_id", uid).eq("tipo", "gasto_anormal");
        } else if (claveVigente && claveVigente !== claveAnotada) {
          resumen.con_riesgo += 1;

          const texto = anormales.map((g) => redactarGastoAnormal(g, formatearMonto)).join("\n\n");
          const entregado = await entregarAviso(admin, uid, texto, opciones.enviarCorreo, {
            familia: "finanzas",
            tipo: "gasto_anormal",
            clave: claveVigente,
          });

          if (!entregado) {
            resumen.sin_canal += 1;
          } else {
            await admin.from("eos_finanzas_avisos").upsert(
              { usuario_id: uid, tipo: "gasto_anormal", clave: claveVigente, enviado_en: new Date().toISOString() },
              { onConflict: "usuario_id,tipo" },
            );
            resumen.avisados += 1;
          }
        } else if (claveVigente) {
          resumen.con_riesgo += 1;
          resumen.omitidos_por_repetido += 1;
        }
      }
    } catch (error) {
      // Un usuario con datos raros no puede dejar sin aviso a los demás.
      console.error("Riesgo: falló la evaluación de un usuario:", error);
    }
  }

  return resumen;
}

/** Cada cuánto se puede repetir el aviso de ritmo. La fecha en que se acaba se mueve todos los días: no sirve de clave. */
const DIAS_ENTRE_AVISOS_DE_RITMO = 14;

async function avisarRitmo(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- ver arriba
  admin: any,
  uid: string,
  texto: string,
  hoy: string,
  hasta: string,
  enviarCorreo?: EnviarCorreo,
): Promise<"avisados" | "omitidos_por_repetido" | "sin_canal" | "sin_historial"> {
  const { data, error } = await admin
    .from("eos_avisos_historial_v217")
    .select("id")
    .eq("usuario_id", uid)
    .eq("tipo", "ritmo_gasto")
    .eq("resultado", "entregado")
    .gt("fecha", sumarDias(hoy, -DIAS_ENTRE_AVISOS_DE_RITMO))
    .limit(1);

  // Sin saber si ya se avisó, no se avisa: igual que con el faltante.
  if (error) {
    console.error("Ritmo: no se pudo leer el historial de avisos:", error);
    return "sin_historial";
  }
  if (data?.length) return "omitidos_por_repetido";

  const registro: RegistroDeAviso = { familia: "finanzas", tipo: "ritmo_gasto", clave: hasta };
  return (await entregarAviso(admin, uid, texto, enviarCorreo, registro, hoy)) ? "avisados" : "sin_canal";
}

/**
 * Un solo canal por aviso.
 *
 * Push primero porque un aprieto de plata es urgente y el correo puede tardar
 * horas en mirarse. Mandar los dos sería recibir el mismo susto dos veces, que
 * es la clase de detalle que hace que alguien apague las notificaciones.
 *
 * NOTA (2026-08-25): la pantalla para suscribirse al push se sacó junto con la
 * sección de Notificaciones, así que en la práctica esta rama no encuentra
 * suscripciones y todos los avisos salen por correo. El código queda porque el
 * canal sigue siendo el correcto para lo urgente el día que vuelva a haber
 * dónde activarlo; borrarlo obligaría a reescribir el reintento, el recorte
 * del texto y la limpieza de suscripciones muertas desde cero.
 */
/**
 * ¿Se le puede mandar un aviso de riesgo por correo?
 *
 * Sí, salvo que la persona lo haya apagado. Sin fila de preferencias cuenta como
 * "sí": la mayoría no tiene una, porque una fila solo aparece cuando alguien
 * decide algo. `habilitado = false` (apagó todo el seguimiento) también manda.
 *
 * Ojo: NO mira `canal_email`. Ese campo es el opt-in del briefing diario, y un
 * aviso de riesgo —que el 28 no alcanza la plata— no es un correo que haya que
 * pedir. Ver la migración v190.
 */
export function puedeAvisarPorCorreo(
  preferencia: { habilitado?: boolean | null; avisos_riesgo_correo?: boolean | null } | null | undefined,
): boolean {
  if (!preferencia) return true;
  if (preferencia.habilitado === false) return false;
  return preferencia.avisos_riesgo_correo !== false;
}

/** Cómo dejar de recibirlos, al pie de cada correo de aviso. */
export const PIE_DE_AVISO_POR_CORREO =
  "\n\n—\nRecibís este aviso porque afecta tu plata o tu negocio. Si no querés recibirlo por correo, " +
  "desactivalo en EOS, en la pantalla de Briefing (\"Avisos importantes por correo\").";

/** Cuántos avisos no pedidos puede recibir una cuenta por día (encargado-05). */
export const TOPE_AVISOS_POR_DIA = 2;

/** Qué aviso es: va a la historia (v217) y cuenta para el tope del día. */
export type RegistroDeAviso = { familia: "negocio" | "finanzas" | "crm"; tipo: string; clave: string | null };

/**
 * Entrega un aviso no pedido, respetando el tope de dos por día (v217).
 *
 * Con `registro`, primero toma un lugar del día (`eos_reservar_aviso_v217`).
 * Si no hay, devuelve `false` sin mandar nada: para quien llama es igual que
 * "sin canal", no anota el aviso como dado, y mañana lo vuelve a intentar si
 * el problema sigue. Así lo que no entró hoy no se pierde.
 *
 * Si la reserva falla por un error (no por falta de lugar), el aviso sale
 * igual: un error de la historia no puede callar un aviso de plata.
 */
export async function entregarAviso(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- ver arriba
  admin: any,
  usuarioId: string,
  texto: string,
  enviarCorreo?: EnviarCorreo,
  registro?: RegistroDeAviso,
  hoy: string = hoyEnParaguay(),
  /**
   * Lo que se agrega SOLO al correo (nombres de clientes, enlaces). El push se
   * lee con el teléfono bloqueado y a 160 caracteres: ahí va `texto` y nada más.
   */
  detalleCorreo?: string,
): Promise<boolean> {
  if (!registro) return entregarPorCanal(admin, usuarioId, texto, enviarCorreo, detalleCorreo);

  const { data: reserva, error } = await admin.rpc("eos_reservar_aviso_v217", {
    p_usuario_id: usuarioId,
    p_fecha: hoy,
    p_familia: registro.familia,
    p_tipo: registro.tipo,
    p_clave: registro.clave,
    p_tope: TOPE_AVISOS_POR_DIA,
  });

  if (error) {
    console.error("Avisos: no se pudo reservar el lugar del día; sale igual:", error.message ?? error);
    return entregarPorCanal(admin, usuarioId, texto, enviarCorreo, detalleCorreo);
  }

  if (!reserva) return false;

  let entregado = false;
  try {
    entregado = await entregarPorCanal(admin, usuarioId, texto, enviarCorreo, detalleCorreo);
    return entregado;
  } finally {
    await admin
      .from("eos_avisos_historial_v217")
      .update({ resultado: entregado ? "entregado" : "sin_canal" })
      .eq("id", reserva)
      .eq("usuario_id", usuarioId);
  }
}

async function entregarPorCanal(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- ver arriba
  admin: any,
  usuarioId: string,
  texto: string,
  enviarCorreo?: EnviarCorreo,
  detalleCorreo?: string,
): Promise<boolean> {
  let llegoPorPush = false;

  if (pushConfigurado()) {
    const { data } = await admin
      .from("eos_push_suscripciones")
      .select("id,endpoint,p256dh,auth")
      .eq("usuario_id", usuarioId)
      .eq("activa", true);

    const suscripciones = (data ?? []) as Suscripcion[];

    if (suscripciones.length > 0) {
      const resultado = await enviarAviso(suscripciones, {
        titulo: TITULO_AVISO,
        // El aviso completo ya está redactado para caber, pero si un día
        // crece, es mejor cortarlo nosotros que dejar que el teléfono corte
        // justo donde estaba la cifra.
        cuerpo: resumirParaPush(texto, 160),
        url: "/eos/chat",
        tag: "eos-riesgo",
      });

      if (resultado.muertas.length > 0) {
        await admin
          .from("eos_push_suscripciones")
          .update({ activa: false, ultimo_error: "endpoint dado de baja por el servicio de push" })
          .in("id", resultado.muertas);
      }

      if (resultado.enviados > 0) llegoPorPush = true;
    }
  }

  // La app del teléfono (iPhone por APNs, Android por FCM). Hasta el
  // 2026-11-15 estos avisos solo salían por push web, que casi nadie tiene
  // activado desde que se sacó su pantalla: quien usaba la app se enteraba por
  // correo, horas después, de algo que tenía fecha. Sin configuración no hace nada.
  //
  // `*` y no la lista de columnas: tolera una base sin las columnas de v260.
  const { data: preferencia } = await admin
    .from("eos_followup_preferences")
    .select("*")
    .eq("usuario_id", usuarioId)
    .maybeSingle();

  // Quien apagó "Avisos importantes" en la app no los recibe en el teléfono;
  // el correo tiene su propio interruptor y sigue su camino más abajo.
  if (leerPreferencias(preferencia).riesgos) {
    const nativo = await avisarNativo(admin, usuarioId, {
      titulo: TITULO_AVISO,
      cuerpo: resumirParaPush(texto, 160),
      url: "/eos/chat",
    });
    if (nativo.enviados > 0) llegoPorPush = true;
  }

  if (llegoPorPush) return true;

  if (!enviarCorreo) return false;

  if (!puedeAvisarPorCorreo(preferencia)) return false;

  const { data: perfil } = await admin
    .from("usuarios")
    .select("email")
    .eq("id", usuarioId)
    .maybeSingle();

  const email = (perfil?.email as string | null) ?? null;
  if (!email) return false;

  await enviarCorreo({
    para: email,
    // El asunto no lleva la cifra: se ve en la lista de correos, y el monto es
    // asunto del usuario, no de quien mire su pantalla.
    asunto: "Algo que conviene mirar antes de que pase",
    texto: texto + (detalleCorreo ? `\n\n${detalleCorreo}` : "") + PIE_DE_AVISO_POR_CORREO,
  });

  return true;
}
