# Activación

**Estado:** construido (paso 5 del plan, v274). Nace apagado: lo prende el
dueño después de darle clave (`npm run agentes -- clave activacion`), cargar
`AGENTE_ACTIVACION_DB_URL` en Vercel y aprobar esta versión.

## Qué hace

Todos los días a las 11:00 de Asunción:

1. **Primer registro.** A quien hizo su primer registro real en los últimos 3
   días (una venta, una compra, un producto, un gasto personal...), un correo
   que lo confirma y le da **un** paso siguiente útil para lo que registró.
   Si no tiene WhatsApp conectado, le cuenta que también puede escribir por
   ahí. Sale una sola vez por cuenta. Los textos están en `plantillas.ts`.
2. **Sin registro a las 72 horas.** Si una cuenta real lleva entre 72 y 120
   horas sin registrar nada, se le escala al dueño (normal, en el resumen de
   las 18:00) para que la contacte una persona. A la cuenta no se le manda
   nada por esto.

Qué cuenta como registro: una acción completada que deja algo anotado.
Guardar una memoria, una respuesta, anular, actualizar o borrar no cuentan.

## Lo que ya existía y no repite

- Los correos de la primera semana (días 1, 3 y 7,
  `lib/email/primeros-dias.ts`) siguen saliendo como avisos automáticos, bajo
  el mismo tope.
- El aviso de fin de la prueba de un mes es otro correo (v272).
- "Primera alerta útil" no existe como dato en EOS: el primer valor es el
  primer registro.

## A quién no le escribe

- Cuentas que no son reales, o que tienen más de dos semanas.
- Quien se dio de baja de los correos (la misma baja de un clic que los de la
  primera semana).

## Lo que no hace

- **No usa modelo.** Textos fijos, aprobados por el dueño.
- **Nada de rachas, metas inventadas ni presión** (regla 4).
- **No lee el contenido de lo que la persona anotó**, ni montos: solo qué tipo
  de registro fue el primero.
- Cada correo pasa por el tope semanal.
