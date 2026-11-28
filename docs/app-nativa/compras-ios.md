# Suscripciones en la app de iPhone (App Store + RevenueCat)

Estado: **27 de noviembre de 2026**. El código está hecho; falta lo que solo
puede hacer el dueño en Apple, RevenueCat y Vercel (abajo, en orden), y
probarlo de punta a punta en un iPhone.

## Cómo funciona

```
iPhone (pantalla /eos/suscripcion)
  └─ compra con Face ID → Apple cobra al Apple ID
       └─ Apple avisa a RevenueCat
            └─ RevenueCat → POST /api/suscripciones/revenuecat   (webhook)
                 ├─ guarda el evento crudo en subscription_events (idempotente por id)
                 ├─ pide la foto actual: GET api.revenuecat.com/v1/subscribers/{user_id}
                 ├─ eos_aplicar_suscripcion_tienda_v268 → subscriptions + eos_usuario_modulos
                 └─ deja los avisos para n8n en eos_suscripciones_n8n y los manda
```

- **La fuente de verdad es la base.** La app no da acceso por su cuenta: después
  de pagar, la pantalla espera a que `/api/suscripciones/estado` diga que la
  suscripción está vigente. El acceso a cada función lo sigue decidiendo
  `eos_tiene_modulo`, como para todo lo demás.
- **Identidad.** La app configura RevenueCat con el `user_id` de Supabase
  (`components/app-nativa/IniciarCompras.tsx`) y hace `logOut` al cerrar
  sesión. Una cuenta que pagó en la web entra a la app y tiene su plan; una que
  pagó en el iPhone entra a la web y también.
- **Planes.** Los de `lib/modulos/planes.ts` / `eos_paquetes`, sin cambios.
  Cada producto de tienda apunta a un plan en `eos_productos_tienda`. El precio
  no está en el repo: lo fija App Store Connect.
- **Cruces.** Lo que la persona ya tiene por otro lado y le dura más (pago por
  transferencia, cortesía, la prueba de un mes) no se toca. Al vencer o bajar
  de plan, se apaga solo lo que prendió esa suscripción
  (`referencia_pago = 'app_store:<original_transaction_id>'`). Quien ya pagó
  por la web no ve compra en el iPhone (pagaría dos veces); quien paga por la
  App Store no ve "Cambiar de plan" en la web.
- **Prueba gratis.** La da EOS al crear la cuenta (v264, un mes de Full). Los
  productos de App Store van **sin** prueba de Apple, salvo que el dueño decida
  lo contrario; si se agrega, el código ya la entiende (`trialing`).
- **Google Play.** El modelo, el webhook y los ids ya lo contemplan
  (`source = 'play_store'`). Falta: productos en Play Console, la clave `goog_…`
  y aceptar `android` en `plataformaDeCompra()` (`lib/app-nativa/compras.ts`).

## Productos

Formato: `com.transtech.eos.<plan>.<mensual|anual>`. Precios en USD aprobados
por el dueño el 27/11 (el de la web al cambio del BCP, anual = 10 meses):

| Product ID | Plan | Precio |
| --- | --- | --- |
| `com.transtech.eos.finanzas_personales.mensual` | Finanzas Personales | USD 7,99 |
| `com.transtech.eos.finanzas_personales.anual` | Finanzas Personales | USD 79,99 |
| `com.transtech.eos.inicial.mensual` | Emprendedor Inicial | USD 10,99 |
| `com.transtech.eos.inicial.anual` | Emprendedor Inicial | USD 109,99 |
| `com.transtech.eos.emprendedor.mensual` | Emprendedor / Empresas | USD 15,99 |
| `com.transtech.eos.emprendedor.anual` | Emprendedor / Empresas | USD 159,99 |
| `com.transtech.eos.full.mensual` | Full | USD 19,99 |
| `com.transtech.eos.full.anual` | Full | USD 199,99 |

Los ocho ya están en `eos_productos_tienda` (v268b). Un producto que no esté en
esa tabla no da acceso: el evento queda con `error` y hay que cargarlo a mano.

## Variables de entorno (Vercel, producción)

| Variable | Qué es | ¿Pública? |
| --- | --- | --- |
| `NEXT_PUBLIC_REVENUECAT_IOS_KEY` | Clave pública del SDK para iOS (`appl_…`) | Sí, es para el cliente |
| `REVENUECAT_SECRET_API_KEY` | Clave secreta (`sk_…`) para leer el estado del cliente | **No** |
| `REVENUECAT_WEBHOOK_AUTH` | El valor del header de autorización del webhook (lo inventás vos, largo y al azar) | **No** |
| `N8N_SUSCRIPCIONES_URL` | La URL del webhook de n8n que recibe los avisos | **No** |
| `N8N_SUSCRIPCIONES_SECRETO` | Viaja en `x-eos-secreto` para que n8n descarte lo que no venga de EOS | **No** |

Sin `NEXT_PUBLIC_REVENUECAT_IOS_KEY` la pantalla de compra no aparece. Sin
`REVENUECAT_WEBHOOK_AUTH` el webhook rechaza todo (503). Sin la URL de n8n los
avisos esperan en la tabla y salen cuando se cargue. Como la app carga la web,
cambiar estas variables no necesita una versión nueva de la app.

## Lo que tiene que hacer el dueño, en orden

1. **App Store Connect → Business:** firmar el *Paid Applications Agreement* y
   cargar los datos bancarios y fiscales. Sin esto, Apple no vende nada.
2. **Small Business Program:** inscribirse en
   developer.apple.com/app-store/small-business-program (comisión 15 % en vez de 30 %).
3. **App Store Connect → la app → Subscriptions:** crear el grupo
   "EOS" y adentro los 8 productos de la tabla, con esos ids exactos, su
   duración (1 mes / 1 año), precio, nombre visible y descripción. Sin
   prueba gratis (Introductory Offer) salvo que decidas otra cosa.
4. **RevenueCat:** crear el proyecto y la app de App Store con el bundle
   `com.transtech.eos`. Cargar la *In-App Purchase Key* (`.p8`, App Store
   Connect → Users and Access → Integrations → In-App Purchase) y la clave de
   la App Store Connect API. Importar los 8 productos y armar la Offering
   `default` con los 8 paquetes.
5. **App Store Connect → la app → App Information → App Store Server
   Notifications:** pegar la URL que da RevenueCat (versión 2), en producción y
   en sandbox. Así los vencimientos llegan en segundos y no una hora tarde.
6. **RevenueCat → Integrations → Webhooks:** URL
   `https://www.transtech.com.py/api/suscripciones/revenuecat`, header de
   autorización = el valor de `REVENUECAT_WEBHOOK_AUTH`, entornos producción y sandbox.
7. **Vercel:** cargar las cinco variables de arriba y volver a desplegar.
8. **Base:** aplicar la v268b (`20261121152500`) desde `main` después del merge
   (`C:\Users\galea\eos-db-push`, `git fetch && git checkout --detach origin/main`,
   `npx supabase db push`). Crea las tablas, siembra los productos y programa el
   reintento a n8n en pg_cron.
9. **Nueva versión de la app:** el plugin nativo va dentro de la app instalada.
   Correr el workflow `app-nativa` (sube a TestFlight) y mandarla a revisión.
   Hasta que esté instalada, la web nueva no muestra nada distinto en la app vieja.

## Cómo probarlo

### Sandbox con TestFlight

1. App Store Connect → Users and Access → Sandbox → crear un *Sandbox Tester*
   con un correo que no sea un Apple ID real.
2. En el iPhone: Ajustes → App Store → Cuenta de sandbox → iniciar con ese tester.
3. Instalar el build de TestFlight y entrar con una **cuenta de EOS de prueba**.
4. Perfil → "Tu EOS" → **Ver planes**. Tienen que aparecer los planes con el
   precio de la App Store. No tiene que haber ningún enlace a la web ni precios
   en guaraníes.
5. Comprar un plan: hoja de Apple → confirmar. La pantalla dice "Activando…" y
   en unos segundos "Listo". En sandbox un mes dura 5 minutos y se renueva solo
   hasta 12 veces.

Qué mirar en la base después de cada paso:

```sql
select status, plan, interval, current_period_ends_at, cancel_at_period_end, environment
from public.subscriptions where user_id = '<id>';

select modulo_codigo, estado, origen, vencimiento, referencia_pago
from public.eos_usuario_modulos where usuario_id = '<id>' order by modulo_codigo;

select event_type, processed_at, error, received_at
from public.subscription_events order by received_at desc limit 20;

select clave, payload->>'event', intentos, enviado_en, ultimo_error
from public.eos_suscripciones_n8n order by creado_en desc limit 20;
```

| Prueba | Qué tiene que pasar |
| --- | --- |
| Compra inicial | `subscriptions.status = active` (o `trialing` si el producto tiene prueba de Apple), módulos del plan activos con `referencia_pago = app_store:…`, aviso `payment_succeeded` (o `trial_started`). |
| Renovación (esperar 5 min) | `current_period_ends_at` avanza, aviso `payment_succeeded`. |
| Cancelar (Ajustes → Suscripciones) | `status = canceled`, `cancel_at_period_end = true`, sigue con acceso; aviso `canceled`. |
| Vencer (después de cancelar) | `status = expired`, los módulos de esa suscripción `vencido`; aviso `expired`. |
| Cobro fallido | Simularlo con las opciones del tester de sandbox que da Apple (App Store Connect → Sandbox → el tester; confirmar el nombre exacto de la opción en la documentación de Apple al momento de probar): `status = past_due`, aviso `payment_failed`; al cobrar de nuevo, `recovered` + `payment_succeeded`. |
| Restaurar compras | Borrar la app, reinstalar, iniciar sesión con la misma cuenta y tocar «Restaurar compras»: vuelve a decir "Listo". |
| Web → app | Una cuenta con plan pago por transferencia entra a la app: tiene sus funciones y la pantalla dice que ya está activo, sin ofrecer compra. |
| App → web | La cuenta que compró en el iPhone entra a la web: tiene las mismas funciones y en "Tu EOS" dice que se administra desde el iPhone. |
| Webhook repetido | RevenueCat → el evento → *Resend*: `subscription_events` no suma fila y nada cambia. |
| n8n caído | Poner una URL de n8n que no responde: el webhook contesta 200 igual; el aviso queda con `ultimo_error` y sale cuando n8n vuelve (reloj cada 5 min). |

### Sin teléfono

`npm test` corre las pruebas de los handlers con payloads de cada evento
(`lib/suscripciones/*.test.ts`) y la migración contra un Postgres real
(`lib/sql/suscripciones-tiendas.test.ts`). Desde RevenueCat → Webhooks →
*Send test event* se prueba que la URL y el header estén bien: contesta 200
con `resultado: "ignorado"`.

## El aviso a n8n

`POST` a `N8N_SUSCRIPCIONES_URL` con headers `x-eos-secreto` y `x-eos-aviso`
(la clave única del aviso, para que n8n descarte repetidos):

```json
{
  "user_id": "…", "source": "app_store", "event": "payment_succeeded",
  "plan": "emprendedor", "interval": "mensual",
  "amount": 15.99, "currency": "USD", "amount_usd": 15.99,
  "environment": "production", "external_subscription_id": "2000000…",
  "occurred_at": "2026-12-01T12:00:00.000Z"
}
```

`event` es uno de `trial_started`, `payment_succeeded`, `payment_failed`,
`canceled`, `expired`, `recovered`. Solo `payment_succeeded` lleva monto: es el
que va a usar la factura electrónica (SIFEN) cuando el contador la defina.
Todavía no se factura nada. Un aviso que n8n no recibe se reintenta con espera
creciente (1, 2, 4… minutos, hasta 6 horas) durante 12 intentos.
