# Cobranza

**Estado:** construido (paso 4 del plan, v273). Nace apagado: lo prende el
dueño después de darle clave (`npm run agentes -- clave cobranza`), cargar
`AGENTE_COBRANZA_DB_URL` en Vercel y aprobar esta versión.

## Qué hace

Todos los días a las 10:00 de Asunción mira a quién se le vence, o se le
venció, lo que pagó en EOS, y le manda **por correo** el aviso que le toca:

| Paso | Cuándo | Qué dice |
|---|---|---|
| Aviso | Faltan 0 a 3 días y no se renueva solo | Cuándo vence y dónde renovar, sin apuro |
| Día 0 | Venció hace 0 a 2 días | Las funciones del plan quedaron en pausa; los datos, a salvo |
| Día 3 | Venció hace 3 a 6 días | Recordatorio con el enlace |
| Día 7 | Venció hace 7 a 9 días | Último aviso; después no se insiste |

Los textos están en `plantillas.ts`. El enlace lleva a la página de planes de
EOS.

**Por qué no es "día 10, acceso en pausa":** en EOS las funciones de un plan
pago se pausan solas el mismo día que vence, sin borrar nada. No hay período
de gracia, y darlo cambiaría el sistema de cobro, que este agente no puede
tocar. Los textos dicen lo que de verdad pasa.

## A quién no le escribe

- Cuentas que no son reales.
- Suscripciones de la App Store o Google Play: cobra y avisa la tienda.
- Quien se renueva solo (Polar o cobro automático vigente): no recibe ni el
  aviso previo ni el del día 0, porque si ese cobro falla ya le llega el aviso
  de renovación. Sí los de los días 3 y 7 si sigue sin acceso.
- Quien ya mandó un comprobante que está en revisión.
- Quien no pierde nada porque otra cosa le sigue cubriendo el plan.
- Un paso que ya le salió para ese vencimiento.

El pago corta la secuencia solo: apenas se acredita, deja de estar en la lista.

## Qué escala

- **Urgente:** un pago reembolsado o reversado (posible contracargo) en los
  últimos 2 días.

Las disputas y los pedidos de reembolso que llegan escritos los toma Soporte.

## Lo que no hace

- **No cobra, no reintenta cobros, no cambia el plan ni el vencimiento.**
- **No usa modelo.** Textos fijos, aprobados por el dueño.
- **No nombra montos ni planes**, y no pide datos de pago, comprobantes ni
  claves por correo.
- **No manda push de cobro** (App Store 3.1.1) ni WhatsApp (necesita
  plantillas aprobadas por Meta).
- Cada correo pasa por el tope semanal: si la persona ya recibió 4 mensajes en
  la semana, el paso sale otro día dentro de su ventana, o no sale.
