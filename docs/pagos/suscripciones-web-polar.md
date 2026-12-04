# Suscripciones en la web (Polar)

Estado: **27 de noviembre de 2026**. El código está hecho, con tests y `next build`.
Falta lo que solo puede hacer el dueño en Polar y en Vercel (abajo, en orden), y
probarlo de punta a punta en el modo de prueba de Polar.

Es la pareja de [`docs/app-nativa/compras-ios.md`](../app-nativa/compras-ios.md):
el iPhone cobra con la App Store (RevenueCat) y la web con Polar. Las dos escriben
en las mismas tablas (v269) y dan el mismo acceso.

## Por qué Polar

Lemon Squeezy, el que pedía el encargo, no acepta tiendas nuevas y cierra el
31/03/2027. Polar hace lo mismo: es *merchant of record* (factura y cobra los
impuestos del comprador), cobra con tarjeta, Apple Pay y Google Pay, renueva solo,
tiene portal de cliente y paga a cuentas de Paraguay (por Stripe Connect Express).
Cobra en **dólares**.

La transferencia sigue como segunda opción en `/pago`, para quien no tiene tarjeta.

## Cómo funciona

```
/planes → elige plan → /pago?armado=…
  └─ "Pagar con tarjeta" → POST /api/suscripciones/polar/checkout
       └─ crea el checkout en Polar con external_customer_id = user_id de Supabase
            └─ el cliente paga en Polar → vuelve a /pago/listo (espera, no da acceso)
                 └─ Polar → POST /api/suscripciones/polar   (webhook firmado)
                      ├─ verifica la firma (Standard Webhooks, POLAR_WEBHOOK_SECRET)
                      ├─ guarda el evento en subscription_events (idempotente por webhook-id)
                      ├─ pide la suscripción actual: GET /v1/subscriptions/{id}
                      ├─ eos_aplicar_suscripcion_tienda_v269 → subscriptions + eos_usuario_modulos
                      └─ deja los avisos para n8n y los manda (con reintento)
```

- **Precio.** El de `lib/modulos/planes.ts` convertido a dólares
  (`lib/suscripciones/precios-usd.ts`, aprobado el 27/11, Gs. 6.401 por dólar):

  | Plan | Mensual | Anual |
  |---|---|---|
  | Finanzas Personales | USD 7,99 | USD 79,99 |
  | Emprendedor Inicial | USD 10,99 | USD 109,99 |
  | Emprendedor / Empresas | USD 15,99 | USD 159,99 |
  | Full | USD 19,99 | USD 199,99 |

  El precio que se cobra es el cargado en cada producto de Polar.
  `scripts/polar-productos.mts` no anota un producto cuyo precio no coincida con
  esta tabla, y un test avisa si el precio en guaraníes y el de dólares se
  separan más de 5 %.
- **Qué producto es qué plan.** `eos_productos_tienda` con `source = 'polar'` y
  `entorno` (`sandbox` o `production`, v270): los ids de Polar cambian entre el
  modo de prueba y el real.
- **Estados.** `active` → active (o `canceled` si apagó la renovación),
  `past_due`/`unpaid` → past_due, `canceled` → canceled hasta el fin del período
  y después expired, `ended_at` pasado (revocada) → expired, `incomplete` → no se
  aplica (no pagó).
- **Sin cobrar dos veces.** El checkout se niega (409) si la cuenta ya tiene una
  suscripción vigente, de la web o de la App Store. En la app de iPhone, quien
  pagó en la web no ve la compra de Apple.
- **Administrar.** En el perfil (Tu EOS), quien paga con Polar ve
  «Administrar suscripción», que abre el portal de Polar (cambiar tarjeta,
  facturas, cancelar). Nunca aparece dentro de la app nativa.
- **Prueba gratis.** La da EOS al crear la cuenta (v264). Los productos de Polar
  van **sin** prueba propia.

## Lo que tiene que hacer el dueño, en orden

### 1. Crear la cuenta de Polar (modo de prueba primero)

1. Entrá a <https://sandbox.polar.sh> y creá una organización (por ejemplo
   "TransTech EOS"). El modo de prueba no cobra de verdad.
2. Más adelante, para cobrar en serio, lo mismo en <https://polar.sh>, con los
   datos de la empresa y la cuenta para los pagos (Stripe Connect, Paraguay).

### 2. Crear el token

En Polar → Settings → Developers → **New token**, con estos permisos:
`products:read`, `products:write`, `checkouts:write`, `subscriptions:read`,
`customer_sessions:write`. Copiá el token (`polar_oat_…`): se muestra una vez.

### 3. Crear los 8 productos

Lo más simple es dejar que el script los cree con el precio y la metadata
correctos. En una terminal, dentro del repo, uno por uno (el primero te pide
que pegues el token):

```powershell
$env:POLAR_ACCESS_TOKEN = Read-Host "Pegá el token de Polar"
```

```powershell
$env:POLAR_SERVER = "sandbox"
```

```powershell
npm run polar:productos -- --crear
```

Si dice que Polar rechazó el token (401), el token es de otro entorno
(sandbox.polar.sh y polar.sh tienen tokens distintos) o está vencido.

Si preferís crearlos a mano en Polar: uno por plan y periodicidad, suscripción
mensual o anual, precio fijo en USD de la tabla de arriba, y en **Metadata**
`paquete` = `finanzas_personales` | `inicial` | `emprendedor` | `full` y
`periodicidad` = `mensual` | `anual`. Después corré el script sin `--crear`
para comprobar que estén bien.

### 4. Anotarlos en la base

Con la migración v270 ya aplicada (desde `main`, después del merge):

```powershell
$env:NEXT_PUBLIC_SUPABASE_URL = Read-Host "URL de Supabase (https://….supabase.co)"
```

```powershell
$env:SUPABASE_SERVICE_ROLE_KEY = Read-Host "Clave service_role de Supabase"
```

```powershell
npm run polar:productos -- --guardar
```

Tiene que decir `Anotados 8 productos de Polar (sandbox)`.

### 5. El webhook

En Polar → Settings → Webhooks → **Add endpoint**:

- URL: `https://www.transtech.com.py/api/suscripciones/polar` (con `www`: Polar
  no sigue redirecciones).
- Formato: **Raw**.
- Eventos: todos los `subscription.*` y `order.*`.

Copiá el secreto (`whsec_…`).

### 6. Variables en Vercel

| Variable | Valor |
|---|---|
| `POLAR_ACCESS_TOKEN` | el token del paso 2 |
| `POLAR_SERVER` | `sandbox` mientras se prueba; borrarla para producción |
| `POLAR_WEBHOOK_SECRET` | el secreto del paso 5 |

`N8N_SUSCRIPCIONES_URL` y `N8N_SUSCRIPCIONES_SECRETO` son las mismas que usa
RevenueCat (ver `compras-ios.md`). Ninguna de estas variables empieza con
`NEXT_PUBLIC_`: no llegan al navegador.

Sin `POLAR_ACCESS_TOKEN`, o sin productos anotados para el entorno, `/pago`
muestra solo la transferencia, como hoy.

## Prueba de punta a punta (modo de prueba)

Con una cuenta de EOS de prueba, en la web (no en la app):

1. `/planes` → elegir **Full mensual** → en `/pago` aparece «Pagar con tarjeta»
   con `USD 19,99 por mes`.
2. Pagar con la tarjeta de prueba de Stripe `4242 4242 4242 4242`, cualquier
   fecha futura y cualquier CVC.
3. Vuelve a `/pago/listo`: muestra «Confirmando tu pago» y, en segundos,
   «¡Listo!».
4. En la base:
   ```sql
   select status, plan, interval, source, current_period_ends_at
   from subscriptions where user_id = '<id>';                       -- active, full, mensual, polar
   select modulo_codigo, origen, vencimiento, referencia_pago
   from eos_usuario_modulos where usuario_id = '<id>' and referencia_pago like 'polar:%';
   select event_type, processed_at, error from subscription_events
   where provider = 'polar' order by received_at desc limit 10;      -- sin error
   select payload->>'event', enviado_en from eos_suscripciones_n8n
   order by creado_en desc limit 5;                                   -- payment_succeeded
   ```
5. Perfil → «Administrar suscripción» abre el portal de Polar. Cancelar ahí:
   `subscriptions.status` pasa a `canceled`, el acceso sigue hasta el fin del
   período y n8n recibe `canceled`.
6. Cobro fallido: en el portal, cambiar la tarjeta por `4000 0000 0000 0341`
   (se guarda pero falla al cobrar) y adelantar la renovación desde el panel de
   Polar si lo permite. Tiene que quedar `past_due` y llegar `payment_failed`
   a n8n.
7. Repetir un webhook desde Polar (Webhooks → la entrega → *Redeliver*): el
   evento figura como repetido en el log y no cambia nada.
8. Entrar con la misma cuenta en la app de iPhone: tiene Full y no le ofrece
   comprar con Apple.
9. Intentar volver a pagar en la web con la misma cuenta: dice que ya tiene una
   suscripción.

Para pasar a producción: repetir los pasos 1 a 6 en polar.sh (no en sandbox),
borrar `POLAR_SERVER` en Vercel y correr `--guardar` de nuevo (anota los
productos de `production`).

## Qué no hace (todavía)

- **Factura electrónica (SIFEN):** el aviso `payment_succeeded` a n8n ya lleva
  monto y moneda para cuando el contador la defina. Polar emite su propio
  recibo como merchant of record.
- **Cambiar de plan desde la web:** se hace en el portal de Polar si se habilita
  ahí el cambio entre productos. El webhook lo entiende (`subscription.updated`
  con otro producto prende y apaga lo que corresponde).
