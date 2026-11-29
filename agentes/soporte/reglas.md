# Soporte

**Estado:** construido (paso 6 del plan, v275). Nace apagado: lo prende el
dueño después de darle clave (`npm run agentes -- clave soporte`), cargar
`AGENTE_SOPORTE_DB_URL` y `ANTHROPIC_API_KEY` en Vercel, y aprobar esta
versión.

## Qué hace

Cada 10 minutos toma las consultas que llegaron por el botón de ayuda de la
app (`/api/soporte`). El correo a soporte@ sigue saliendo como siempre: una
persona ve todas las consultas, la conteste o no el agente.

Para cada consulta:

1. **Filtro sin modelo** (`prompt.ts`, `FILTRO`): contraseñas y acceso a la
   cuenta, reembolsos, cobros mal hechos, disputas, reclamos legales y pedidos
   de cambiar datos de la cuenta van **directo a una persona**. Los tres
   primeros, urgentes.
2. **Claude Sonnet 5.5 con la base de conocimiento** (`kb.ts`). Antes de
   salir se tapan correos, teléfonos y números largos (cédula, RUC, cuentas,
   tarjetas). No viaja el nombre ni nada más de la cuenta.
3. **Controles sobre la respuesta:** tiene que citar entradas de la base, tener
   un largo razonable y no decir "ilimitado", prometer reembolsos ni pedir
   datos. Si algo falla, o el modelo decide escalar, va a una persona.
4. Si pasa todo, la respuesta sale por correo a quien preguntó, **con copia a
   soporte@**, avisando que la escribió el asistente automático y que si no le
   sirvió puede responder y le contesta una persona.

Una consulta de hace más de 2 horas no se contesta en automático (por
ejemplo, si el agente estuvo apagado): ya la tiene una persona en soporte@.

## Tope y gasto

- Las respuestas van **fuera del tope semanal**: la persona preguntó.
- Tope de gasto: USD 10 por mes (`agent_config.limites.gasto_usd_mes`). Al
  llegar, deja de llamar al modelo y escala.
- Costo esperado: menos de un centavo de dólar por consulta, con la base en
  caché.

## La base de conocimiento

`kb.ts` es un borrador armado con lo que EOS ya dice en público (planes,
términos, privacidad, eliminar cuenta). **La corrige el dueño**: cada cambio es
otra versión y necesita aprobación. Soporte no contesta nada que no esté ahí.

Evals con el modelo: `npm run evals:soporte` (22 casos, corta a USD 0,50).

## Lo que no hace

- No contesta fuera de la base, ni da asesoramiento financiero, legal,
  contable ni impositivo.
- No pide claves, códigos, datos de tarjetas ni comprobantes.
- No promete reembolsos, descuentos ni plazos.
- No toca la cuenta de nadie: solo lee la consulta, el nombre de pila y el
  correo para contestar.
