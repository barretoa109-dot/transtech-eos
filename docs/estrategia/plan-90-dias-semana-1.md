# Plan de 90 días — Semana 1 (días 1 a 7)

**Fecha:** 01/12/2026. Salió de leer el código de `main`; nada se probó en
producción (ver "Lo que no se sabe").

## 1. Producto: registro + cambio Persona / Negocio

### Qué hay hoy (leído en el código)

| Tramo | Estado |
|---|---|
| Registro (`components/auth/RegisterForm.tsx`) | 4 campos: nombre, correo, WhatsApp (opcional), contraseña. Hay "Continuar con Google". Tras confirmar el correo cae directo en `/eos/onboarding`. Cuenta duplicada ya avisa y lleva a ingresar. **Sin pasos sobrantes.** |
| Elección inicial (`OnboardingConversacion`, paso `bienvenida`) | Ya existen los tres caminos con el mismo peso: *Mi negocio*, *Mi plata personal*, *Las dos cosas*. Dice "nunca mezclo tu plata". Es el paso 1 del plan. |
| Camino Negocio | Rubro → directo al chat con ejemplos del rubro. **Ya es corto** (2 toques). |
| Camino Personal | Cuestionario de **8 pasos** (cuentas, ingresos, fijos, deudas, preocupaciones, correo, cierre). |
| Camino "Las dos" | Rubro + los mismos 8 pasos. |
| Interruptor de contexto (`Sidebar` → `SelectorEspacio`, `TopBar`) | Selector arriba a la izquierda; en el teléfono, botón con el espacio activo en la barra. Cada encabezado lleva la etiqueta "NOMBRE · NEGOCIO/PERSONAL". Los datos ya se separan por `ambito` / `empresa_id`. **Ya es visible y claro.** |

### Brechas contra el plan de 90 días

1. **El camino Personal pide 8 pasos antes del primer valor.** El plan pide
   3 datos reales y luego un primer resumen. El cuestionario es lo que más se
   aleja. No lo toqué: reescribirlo es una decisión de producto (ver
   "Decisión pendiente").
2. **No hay un "primer resumen" explícito** al cerrar el onboarding. Hoy se
   cae en el chat vacío. El momento ¡Ajá! depende de que la persona sepa qué
   pedir.
3. **El chat es compartido entre espacios** (`espacioDe("chat") === null`).
   Hay que verificar en el piloto si una persona sabe en qué contexto quedó
   un movimiento que dictó por chat. Es el punto de "a prueba de errores".
4. **Falta la métrica.** No existía "Activación real". `activado_v0/v1`
   exige además onboarding, acción y memoria; no es lo que pide el plan.

### Hecho esta semana

- **Métrica de Activación real** — migración `v278`
  (`supabase/migrations/20261201100000_eos_activacion_real_v278.sql`), con
  prueba en `lib/sql/activacion-real.test.ts` (3/3 pasan):
  - `eos_activacion_real_v278`: por cuenta real, días distintos (hora de
    Paraguay) en que escribió dentro de sus primeros 7 días, y si llegó a 3.
  - `eos_activacion_real_semanal_v278`: % por semana de registro. Solo cuenta
    las cuentas cuya semana ya cerró; una semana sin cerrar da `null`, no 0 %.
  - Solo `service_role`. **Sin aplicar:** se aplica desde `main`, después del
    merge, con `npx supabase db push` (regla de "un solo camino").
  - Límite: mira mensajes a EOS (web y WhatsApp). Quien abre el panel y no
    escribe no suma.

### Decisión pendiente (una sola)

¿Acortamos el camino Personal a "3 datos + primer resumen"? Recomiendo
**sí, pero después de mirar a los pilotos**: que 5 personas físicas lo
recorran como está y ver en qué paso se traban, antes de reescribir. Si
la mayoría abandona en cuentas/deudas, se parte el cuestionario en
"3 datos ahora" y "el resto, cuando quieras" (los pasos ya se guardan por
separado, así que no se pierde nada).

## 2. Validación: 5 personas físicas + 5 negocios

Lo que se puede hacer desde el repo ya está: arranque, soporte y monitoreo
están en `docs/lanzamiento/arranque-del-piloto.md` y el criterio de selección
en `docs/estrategia/piloto-comercial-plan.md`. **Elegir y convocar a las 10
personas es tuyo** (yo no tengo contactos ni acceso a producción).

### Ficha de observación (una por persona)

Completar mirando, sin intervenir salvo que pasen 2 minutos trabados.

- Perfil: persona física / negocio; rubro; edad aproximada; ¿usa WhatsApp?
- Minuto en que **termina el registro** (0 = entra al sitio).
- Camino elegido en el onboarding y si lo **cambió** después.
- ¿Dijo en voz alta en qué espacio estaba? ¿Se equivocó de espacio alguna vez?
- Primer dato real cargado: qué, y en cuántos minutos.
- Primera pregunta/acción que le pidió a Neo.
- Dónde se trabó (pantalla exacta) y qué hizo para salir.
- Frase textual de alivio, si la hubo. Frase textual de confusión.
- A los 7 días: ¿volvió? ¿cuántos días distintos? (sale de la vista v278).

Al terminar los 10, agrupar las frases de alivio: de ahí salen los **3 dolores
repetidos** que pide el COO para la semana 4.

## Lo que no se sabe

- Si la v278 u otras migraciones ya están en producción: no lo veo desde acá.
  Pedir la salida de `npm run go` y el estado del workflow `deriva`.
- Cuántos usuarios reales hay hoy: la vista lo dirá una vez aplicada.
