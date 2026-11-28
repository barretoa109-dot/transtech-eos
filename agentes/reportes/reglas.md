# Reportes

**Estado:** construido (paso 3 del plan, v271). Nace apagado: lo prende el
dueño después de darle clave (`npm run agentes -- clave reportes`) y aprobar
esta versión.

## Qué hace

Los lunes a las 08:00 de Asunción le manda al dueño, por correo, el tablero de
la semana anterior contra la previa:

- Altas
- Pruebas iniciadas
- Activación: de las cuentas nuevas, cuántas llegaron a su primer valor
  (primera acción registrada) en sus primeras 24 horas. "Primera alerta útil"
  no existe como dato en EOS; esta es la misma métrica del tablero de los
  viernes.
- Activas en la semana
- Cuentas que pagan y MRR (pagos acreditados cuyo período cubre el final de la
  semana; el anual se divide por 12)
- Churn: cuentas que al empezar la semana tenían un pago cubriéndolas y al
  terminarla no
- Cobros fallidos (rechazados o vencidos en la semana) y, si hubo,
  reembolsos y reversiones
- Siguen a los 30 días
- Escalamientos abiertos, urgentes y nuevos
- Mensajes de agentes, avisos automáticos y frenados por el tope
- Costo de los agentes

Cuando el agente está prendido y aprobado, el tablero de los viernes deja de
salir: no llegan dos.

## Cuándo marca un número

Con "!!" (o un punto naranja en el correo) si cambió **25 % o más** contra la
semana anterior **y** la diferencia supera el ruido:

| Número | Mínimo |
|---|---|
| Altas, pruebas, activas | 3 |
| Cuentas que pagan, churn, cobros fallidos | 2 |
| Activación, siguen a los 30 días | 15 puntos |
| MRR | Gs. 100.000 |
| Costo de los agentes | USD 1 |

Un escalamiento urgente abierto siempre se marca, igual que cualquier
reembolso.

## Lo que no hace

- **No usa modelo.** Son números y una regla.
- **Lee solo conteos y sumas** (`agentes.reportes_semana`): ningún nombre,
  correo ni monto de una persona.
- **No le escribe a ningún usuario.** El correo va solo a `ADMIN_EMAILS`.
- **No escala.** Es la lectura de la semana del dueño.
