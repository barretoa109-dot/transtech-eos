# Retención

**Estado:** construido (paso 7 del plan, v276) y **apagado**. El plan lo deja
así hasta tener 2-3 meses de datos de uso. Para prenderlo: clave
(`npm run agentes -- clave retencion`), `AGENTE_RETENCION_DB_URL` en Vercel,
aprobar esta versión y prender.

## Qué hace

Los miércoles a las 11:00 de Asunción busca a quien **usaba** EOS (5 o más
registros en su último mes) y lleva **14 a 21 días** sin registrar nada, y le
manda **un** correo:

- lo que EOS ya tiene de su cuenta, con sus números ("le contaste 12 ventas y
  4 compras"), y que no se borró nada;
- una cosa concreta que puede pedirle con eso;
- que no le vamos a escribir de nuevo sobre esto.

La oración de "una cosa concreta" la escribe **Claude Haiku 5.5** a partir de
los contadores y de una lista fija de cosas que EOS hace hoy
(`plantillas.ts`, `HALLAZGOS`). Si el modelo no está, falla, inventa números
o usa palabras prohibidas, sale la oración fija. A Claude van solo contadores:
ni el nombre, ni el correo, ni montos.

Como máximo un correo de este tipo cada 60 días por persona, bajo el tope
semanal, con baja de un clic.

## Lo que el plan pedía y todavía no existe en EOS

- **Pedido de baja con pausa de 1 a 3 meses:** no hay pedido de baja ni
  pausa en el sistema. Aplicar una pausa cambia el plan, cosa que ningún
  agente puede hacer (regla 1). Si se construye, lo aplica el sistema cuando
  la persona lo acepta, y este agente solo lo ofrece.
- **Invitación a referir:** no hay programa de referidos.
- **Resumen mensual de valor:** ya lo hacen el informe de impacto y el
  resumen semanal; un tercer correo sería de más.
- **Escalamientos** (cuentas Full que piden baja, motivos repetidos): llegan
  con el pedido de baja.

## Lo que no hace

- Nada de "te extrañamos", culpa, urgencia, rachas ni cuenta regresiva.
- Nada de consejos financieros.
- No le escribe a quien usó poco, a cuentas de prueba ni a quien se dio de
  baja de los correos.
