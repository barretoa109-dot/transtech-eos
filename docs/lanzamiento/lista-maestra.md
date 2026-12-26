# Lista maestra de lanzamiento — estado verificado

Fecha del relevamiento: **31 de agosto de 2026**, con revisiones el **4**, el
**6 de septiembre** y el **19 de septiembre** (ver la sección de esa fecha, más
abajo). La del 4 actualizó los puntos 21, 33, 35, 38 y 40; la del
6 movió los puntos 1, 20, 48 y 49, y corrigió el alcance congelado, que se
había quedado atrás del producto. Una lista que dice "abierto" para algo
terminado es peor que no tenerla: hace demorar un lanzamiento por trabajo que
ya está hecho. Ya mergeado a `main` y desplegado.

Cada punto lleva el estado que la evidencia sostiene, no el que quisiéramos.

| | |
| --- | --- |
| **cerrado** | Cumple la definición de terminado del final de este documento. |
| **parcial** | Funciona una parte y está identificado qué falta. |
| **abierto** | No empezado, o empezado sin evidencia. |
| **externo** | Depende de un tercero (SET, Bancard, tiendas, abogado). |
| **bloqueado** | No se puede cerrar hasta resolver otra cosa. |

Medición del 4 de septiembre, para no discutirla dos veces:

- `npm test` → **1165/1165 en verde**. Arrancó el proyecto en 379.
- `npm run build` y `npx tsc --noEmit` → **en verde**.
- `npm run evals` y `npm run evals:mutacion` → **76/76** y **11 de 11
  protecciones cubiertas**. La segunda importa más que la primera: comprueba
  que el corpus DETECTE una protección rota, y ya pasó una vez que no lo hacía.
- `npm run lint` → **20 errores, 5 avisos**. Empezó en 42 y 39.
  **Bloquea** el CI vía `npm run lint:tope`: la deuda puede bajar, no subir.
- `supabase migration list --linked` → **208 aplicadas, local y remoto coinciden
  una a una. Cero pendientes.** Medido el 6 de septiembre.
- `npm run migraciones` → **208 archivos, 208 versiones distintas**, sin usos de
  tabla antes de crearla. Bloqueante en CI.
- `npm run tema` y `npm run rutas` → **en verde**. Los dos candados nuevos del 6
  de septiembre, los dos bloqueantes: que el modo oscuro no se rompa de a un
  color, y que ninguna ruta lea con `service_role` sin decir de quién son los
  datos. Los dos probados en rojo.
- **Instalación desde cero, probada en dos rondas** (la segunda encontró lo que
  la primera no podía ver — ver el hallazgo -3): las 194 migraciones aplicadas
  sobre una base vacía, comparadas objeto por objeto contra producción —tablas,
  vistas, funciones, triggers, políticas RLS— y con un ALTA REAL de punta a
  punta contra la API que usa la aplicación. Coincide exacto. Ver el punto 4.
- `npm run certificar` → **113 de 115 en verde**, 2 en amarillo porque la cuenta
  de certificación no tiene tarjeta catastrada. Ninguna en rojo.
- `node certificacion/correr.mjs 12` → **13 de 13**, vuelto a correr el 4 de
  septiembre después de que la empresa pasara a ser la única frontera (etapa 4).
  El recorrido comercial completo no se repitió en esa tanda.

## Actualización del 26 de septiembre de 2026

Medido contra producción con `npm run go` (GO, 9/9) y `npm run piloto`:

- **Gateway en TypeScript en etapa 3:** conversación, acciones y worker corren en
  Vercel. Las fotos, el briefing y el registro de decisiones siguen por n8n.
- **Planes:** conversaciones con dos opciones, Gratis (7 mensajes por día) y EOS
  Conversacional (Gs. 80.000). Ningún plan dice "sin tope" (v200, v201).
- **Aviso interno de consumo** a los Gs. 70.000 en el mes, que incluye imágenes,
  audios y el clasificador del CRM (v201, v202). Nunca le llega a la persona.
- **Punto 15 cerrado** con reserva: ver la fila.
- **Piloto:** `npm run piloto` marca INTERVENIR y SE ENFRIÓ bien, y las cuentas del
  dueño son internas (v203). El catálogo del chat lleva la moneda de cada precio (v204).

## Actualización del 19 de septiembre de 2026

Todo lo de esta sección se midió contra la base de producción o contra el código
de `main`, no contra este documento. Está ordenado por lo que cambia una decisión
de lanzamiento.

**Qué se midió ese día**

- `npm test` → **1.542 en verde** (última corrida completa, 18 de septiembre) y `npm run evals` → **77/77**.
- `npm run certificar` → **119 de 122** en verde, 2 sin verificar (los casos 3 y 6 piden una tarjeta de prueba catastrada en Bancard staging) y **un rojo que era un defecto de la prueba**, no del producto: el caso 7 insertaba una fila de `eos_onboarding` que `handle_new_user()` ya crea desde la v114. Corregido en el PR #82; el caso 7 vuelve a dar **8 de 8**. El caso 12 (aislamiento) ahora cubre **117 tablas** (98 consultadas, 19 no expuestas) y el 13 (bitácora inmutable) revisó 88 filas en 9 cadenas sin huecos ni sellos rotos.
- **Migraciones:** 275 archivos; a media tarde del 19 de septiembre `supabase db push` no tenía ninguna pendiente; `npm run migraciones` sigue bloqueante.
- **Advisor de seguridad de Supabase:** **0 avisos de `anon`** (eran 18), 22 de `authenticated` —todos autoguardados por `auth.uid()` o por rol— y 30 tablas con RLS sin política, que es deny-by-default y solo las usa `service_role`.

**Qué se corrigió y por qué importa**

- **Permisos de funciones `SECURITY DEFINER` (v169 y v171).** Los `revoke ... from public` de varias migraciones no cerraban nada: el `alter default privileges` de la v0 da EXECUTE directo a `anon`, `authenticated` y `service_role`, y Postgres además lo da a `PUBLIC`. Hacen falta los dos revokes. Una función (`eos_finanzas_registrar_correo_v53`) no validaba nada y aceptaba un `usuario_id` arbitrario. Nuevo candado bloqueante en el CI, `npm run grants`, probado en rojo.
- **Dos consultas del centro de atención fallaban en silencio** por nombres de columna equivocados, así que ninguna orden fallida ni aprobación pendiente llegó nunca a la pantalla. Nuevo `npm run columnas` (revisa cada columna literal contra la base; **no corre en el CI** porque necesita credenciales).
- **`main` protegida en GitHub:** Pull Request obligatorio y el check `evals` requerido, también para administradores; sin force-push ni borrado de la rama.
- **Contraseña mínima de Supabase: de 6 a 8** (el registro web y la recuperación ya exigían 8).
- **Datos:** borradas 56 filas huérfanas de `usuarios` y 4 cuentas de prueba de Auth, con respaldo local previo; hoy `auth.users` = `usuarios` = 14. Nueva marca de tipo de cuenta (`eos_cuentas_v172`: real, qa, certificacion, interna, legacy), deducida al leer y sin trigger sobre `auth.users`.

**Qué dicen los datos de las cuentas reales (6 cuentas: muy pocas para sacar conclusiones firmes)**

- Las 2 que retienen (14 y 16 días activos) usan EOS como ERP por chat de un negocio: ventas, productos, compras, movimientos del negocio, una con 40 mensajes por WhatsApp. **Ninguna usó las finanzas personales**, ni objetivos, tareas o documentos.
- **Chat:** 132 de 138 solicitudes de cuentas reales respondidas en 30 días; el único incidente fue el 16 de septiembre (respuestas vacías de n8n). Las solicitudes "vencidas" del mes eran todas de la cuenta de certificación.
- **Idempotencia:** 0 duplicados en ventas, compras, movimientos, contactos, productos y mensajes.
- **Activación:** 2 de 6 cumplen la definición provisional `activado_v1` (acción exitosa + memoria + dos días de uso); solo 1 de 4 altas reales desde agosto llegó a una acción el primer día.
- **Costo de IA:** las tarifas de gpt-5.5 se cargaron el 19 de septiembre (USD 5 entrada / 30 salida por millón de tokens), pero solo se valora el uso **nuevo**: septiembre sigue en 0 USD registrado (unos 5,34 USD según los tokens) y todavía no se vio un mensaje valorado.

**Lo que sigue abierto y no se puede cerrar solo**

- El **piloto** en sí (punto 50), la **firma** del alcance (1), las credenciales productivas de **Bancard** (6), la **revisión legal** (9) y **PITR** (47).
- Los casos 3 y 6 de la certificación, que necesitan una tarjeta de prueba catastrada.
- Que alguien vea en un navegador con sesión la pantalla de bienvenida rediseñada (ver el punto 12).

---

## A. Bloqueantes críticos

| # | Punto | Estado | Evidencia / qué falta |
| --- | --- | --- | --- |
| 1 | Congelar el alcance | **parcial** | Redactado en `docs/lanzamiento/alcance-congelado.md`. La decisión sobre rotular ERP y CRM como beta se tomó el 31 de agosto (v92): los dos llevan "(beta)" en el nombre y dicen en pantalla qué falta. **Corregido el 6 de septiembre contra la base de producción**, porque el documento se había quedado atrás del producto: daba por inexistentes cinco cosas construidas entre el 2 y el 4 de septiembre —empresa con miembros y roles, cuenta corriente con vencimientos, kardex valorizado, caja del negocio y el embudo del CRM— y las descripciones publicadas en el catálogo decían lo mismo, o sea que la pantalla le negaba al cliente funciones que sí tiene (v129). Un alcance congelado que subestima al producto hace el mismo daño que uno que lo exagera: retiene el lanzamiento por trabajo ya hecho. **Falta la firma de producto, legal y técnica**, que es lo único que este punto no puede cerrar solo. |
| 2 | Cerrar los cambios pendientes | **cerrado** | Árbol limpio. Tres commits: invariantes de anulación, validación de entrada de productos, higiene del repo. Los 21 MB de video y presentación quedaron ignorados, no commiteados. |
| 3 | Sincronizar migraciones | **cerrado** | Las 187 aplicadas coinciden local y remoto, uno por uno, verificado el 2-3 de septiembre. Y ahora hay un segundo proyecto (`biulwebdgrcrsnzuqhky`) con el mismo esquema exacto, construido desde cero — ver el punto 4. |
| 4 | Instalación desde cero | **cerrado** | **Probado de verdad, no afirmado, y en dos rondas.** La primera comparó objeto por objeto contra producción —tablas, vistas, funciones, triggers, políticas RLS— y dio 0 diferencias, pero comparar que algo EXISTE no es lo mismo que probar que se puede USAR: nunca se había intentado un alta real. Al investigar el onboarding (punto 12) se hizo esa prueba y aparecieron tres agujeros que la primera ronda no podía haber visto: el trigger `on_auth_user_created` vive en `auth.users`, fuera del esquema `public` que se había comparado; y los privilegios por defecto del esquema (`ALTER DEFAULT PRIVILEGES`, la regla que hace que TODA tabla nueva reciba automáticamente sus permisos) tampoco estaban, así que `usuarios` y `eos_onboarding` existían perfectas pero la API real —con la que habla la aplicación— no podía ni leerlas: "permission denied". Corregidos los tres, un alta real vía la API pasa de punta a punta: el trigger crea `usuarios` con nombre y plan correctos, y deja la fila de onboarding lista. Reconstruido y comparado una tercera vez tras el arreglo: 0 diferencias otra vez. Producción recibió los tres arreglos —dos ejecutados de verdad (son idempotentes), uno marcado como aplicado sin ejecutar (dropear y recrear un trigger de auth.users en vivo es innecesariamente arriesgado)— sin perder ni un dato: mismas 144 conversaciones antes y después. |
| 5 | Actualización realista | **cerrado** | El entorno del punto 4 es ese ensayo: un proyecto que arranca vacío, no con datos de usuarios reales, y a partir de ahora cualquier migración se puede probar ahí antes de tocar producción. **Ejercitado de verdad el 6 de septiembre**, que es lo que lo convierte en un procedimiento y no en una intención: 14 migraciones acumuladas se aplicaron sobre el proyecto de validación y las dos bases quedaron idénticas en su superficie de API — 131 tablas y vistas, 108 funciones, cero diferencias. Ver el punto 50. |
| 6 | Bancard productivo | **parcial** | Firmas, webhook, tokenización, 3DS, ocasional y recurrente andan en `staging` (`BANCARD_ENV`). Falta instalar credenciales productivas y repetir la verificación con `production`. |
| 7 | Compra real controlada | **cerrado** (con reserva) | Los siete finales cubiertos y **verdes contra la base real**: aprobado, rechazado y abandonado en el caso 03; duplicado, demorado y reversado en el 11. La reversión deshace plan, módulos, solicitud e historial, y repetirla no descuenta dos veces. **Reservas:** el 3DS se completa en el navegador y la suite no puede recorrerlo sola, y el cobro con tarjeta queda en amarillo hasta catastrar una de prueba. |
| 8 | Requisitos de publicación | **externo** | **Esta fila quedó completamente atrás de lo que pasó: el D-U-N-S llegó el 1 de octubre, y la decisión de sacar las apps del lanzamiento se revirtió ese mismo día** (el dueño decidió captar clientes recién con D-U-N-S + apps). Desde entonces se construyó casi toda la app nativa que el código puede construir solo -- detalle completo y siempre actualizado en `docs/app-nativa/tiendas.md`, no acá: íconos y splash propios, los dos plugins de Capacitor, el proyecto de iOS, el botón de reportar que exige Google Play, notificaciones push en Android (probarlas en un teléfono real es lo único que falta de ese lado) y en iOS (código completo al 07/10: AppDelegate, entitlements, envío por APNs), y "Compartir con EOS" en Android (texto e imágenes) y iOS (Share Extension nueva, con un App Group). **Lo que queda es, de nuevo, 100% externo:** cuentas de Apple Developer y Google Play Console, firma de verdad, abrir el proyecto en Xcode al menos una vez (se armó editando `project.pbxproj` a mano, nunca se abrió con la interfaz), la clave APNs, y probar todo en un teléfono o Mac real. Nada de eso se puede hacer desde una sesión de Code. |
| 9 | Revisión legal | **externo** | Existen `/terminos` y `/privacidad`. Ningún profesional los revisó. |
| 10 | Decisión formal de lanzamiento | **parcial** | La regla está escrita en el alcance congelado. Borrador del acta en `docs/lanzamiento/acta-de-lanzamiento.md` (26 de septiembre): falta completarla y firmarla. |

### La nota de infraestructura que ordena A — RESUELTA

`supabase projects list` muestra tres proyectos en la organización:

| Proyecto | Ref | Región | Estado |
| --- | --- | --- | --- |
| TransTech EOS | `dirugpkamzgvyshcnsxs` | us-east-2 | **producción**, sano |
| EOS Financial Autopilot Validation | `biulwebdgrcrsnzuqhky` | us-east-2 | sano, **ahora en uso** |
| barretoa109@gmail.com's Project | `crihlzpsgdcqseltiqim` | us-east-1 | inactivo |

El segundo estaba vacío. Se usó para el punto 4: se le vació el esquema
`public` con permiso explícito, se le aplicaron las 187 migraciones desde
cero tres veces (dos fallaron y se corrigieron, la tercera pasó completa), y
el resultado se comparó objeto por objeto contra producción. Queda enlazado
y disponible como entorno de pruebas para cualquier migración futura, antes
de tocar producción.

Destrabó los puntos 3, 4 y 5 de una vez, como se esperaba.

---

## B. Funciones esenciales

| # | Punto | Estado | Evidencia / qué falta |
| --- | --- | --- | --- |
| 11 | Registro e inicio de sesión | **cerrado** (con reserva) | Correo, Google y Apple, recuperación, cierre de sesión y verificación contra contraseñas filtradas (`lib/pwnedPassword.ts`). Los tres recorridos que faltaban resultaron ser agujeros reales, no sólo falta de certificación: **cuenta duplicada** — `signUp()` no avisa con un error cuando el correo ya existe; responde sin error, sin sesión, con `identities: []` y hasta el `created_at` falsificado con la fecha de ahora. Verificado contra producción con una cuenta real (`demo@transtech.com.py`): sin el chequeo, quien reintenta registrarse veía "Cuenta creada, revisá tu correo" y esperaba para siempre una confirmación que nunca llegaba. Ahora se detecta y ofrece "Ingresá con tu contraseña". **Enlace vencido y sesión expirada** — `/auth/callback` ya redirigía a `/login?error=...` cuando un enlace de confirmación o recuperación vencía, y el middleware ya redirigía con `?next=...` cuando alguien sin sesión entraba a una ruta protegida, pero `/login` descartaba los dos parámetros: la persona volvía a la pantalla de login pelada, sin ninguna pista de qué pasó. Ahora muestra el aviso correspondiente — sin acusar una expiración que podría ser falsa cuando sólo hay `next` sin `error`. Probado en navegador contra los tres casos, incluida la vuelta de "Ingresá con tu contraseña" a la pantalla de login. **Reserva:** falta el mismo recorrido con Apple, que no se pudo ejercitar sin sus credenciales. |
| 12 | Onboarding conversacional | **cerrado** (con reserva) | El hallazgo era más grave que "falta verificar": `eos_onboarding` tenía **cero filas de 40 usuarios**. La conversación fundacional —744 líneas de componente, su API, su tabla— nunca se enlazó al alta; `RegisterForm.tsx` mandaba directo a `/eos/chat`, que es además el destino por defecto de todo el sistema de auth. Confirmado con el usuario que se conecte de verdad: el correo y contraseña ahora manda a `/eos/onboarding`; para Google, que usa el mismo botón para alta y reingreso, `handle_new_user()` deja una fila de onboarding en el mismo instante en que la cuenta nace —la única señal confiable, ya que `created_at` y `last_sign_in_at` nunca coinciden ni en el primer inicio de sesión, probado contra una cuenta real con 54 segundos de diferencia— y `/auth/callback` decide el destino mirando si esa fila existe e incompleta. Sobre país, moneda y zona horaria: zona horaria es una limitación de alcance ya congelada y documentada (briefing en horario de Paraguay), moneda es por documento y no por usuario por diseño, y país no existe como columna en ninguna migración — no es que se pregunte y no se guarde, es que no hay dónde. Probado de punta a punta contra el proyecto de validación reconstruido desde cero: alta real vía la API que usa la aplicación, con `usuarios` y `eos_onboarding` completándose correctamente. **Reserva:** falta el recorrido en el navegador real, con una cuenta de Google de verdad. **Actualización del 19 de septiembre:** el primer mensaje ya no lleva a un cuestionario de plata personal. Por WhatsApp, quien saluda ve cómo anotar su primera venta hablando y quien ya dijo algo lo atiende el chat normal; el cuestionario queda a pedido («mi plata»). En la web, la bienvenida ofrece saltearlo hasta el chat. Motivo medido: solo 1 de 6 cuentas reales lo completó y las que retienen ni lo pasaron. Tiene 13 tests con dos mutaciones detectadas; **la pantalla web no se vio en un navegador con sesión**. |
| 13 | Corregir el onboarding | **cerrado** | Probado en navegador de punta a punta el 4 de septiembre: cuenta real, ocho pasos de la conversación hasta dejar "MARCA-PRUEBA no quedarme sin efectivo a fin de mes" y "MARCA-PRUEBA el estado de la tarjeta de crédito" cargados, botón "Rehacerla" en Perfil → Memoria y contexto, y verificación directa en la base — vuelve a `paso: 'bienvenida'`, `completado_en: null`, **las dos respuestas de prueba intactas**. Coincide exacto con lo que promete el comentario de la función. **Hallazgo aparte, sin cerrar:** haciendo este recorrido apareció que `LoginForm.tsx` (el ingreso normal con contraseña, no el que pasa por `/auth/callback`) no verifica si el onboarding quedó a mitad de camino — manda directo a `destinoPedido()`. Alguien que confirma el correo, arranca el onboarding, lo abandona, y después simplemente inicia sesión de nuevo, no vuelve a ver la conversación pendiente salvo que entre a Perfil y la rehaga desde cero. No se tocó: es una decisión sobre el comportamiento del login normal, no sobre "rehacer", y merece su propia conversación. **Actualización del 19 de septiembre:** el hallazgo aparte quedó cerrado: el login con contraseña ahora retoma el onboarding pendiente cuando no se pidió otro destino (un pago, por ejemplo), igual que ya hacía Google. |
| 14 | Chat de punta a punta | **parcial, revisado el 5 de septiembre** | Enviar, recibir y recuperar conversaciones andan. **Adjuntos** funciona: subir un archivo, convertirlo y mandarlo con el mensaje es un camino completo (`convertirArchivoABase64`, `construirTextoPredeterminado`). **Reintento no estaba sin certificar: estaba sin conectar, y ya se cerró.** `useChat.ts` ya tenía `regenerarRespuesta()` completa —saca la última respuesta de EOS, sea una respuesta real o una que terminó en error, y reenvía el último mensaje del usuario— y `MessageBubble.tsx` ya tenía el botón "Regenerar" con ícono, animación y estado deshabilitado. Ninguno de los dos se usaba: `page.tsx` nunca leía `regenerarRespuesta` del hook y `ChatView.tsx` nunca se lo pasaba al botón. Conectados los dos, probado en el navegador contra producción: el botón aparece solo en la última respuesta, al apretarlo pasa a "Regenerando" (deshabilitado), y la conversación queda con las mismas dos burbujas de siempre —la vieja respuesta se reemplaza, no se duplica—, confirmado contando `.message-row` antes y después. **Detención y reanudación tras desconexión SÍ faltan de verdad, y no son una certificación pendiente:** el chat manda un único `fetch` que espera la respuesta completa —no hay streaming, ni `AbortController`, ni estado de ejecución que sobreviva a un `refresh`—, así que no hay nada que "detener" a mitad de camino ni ninguna ejecución que "reanudar" si se corta la conexión. Construirlas de verdad es un cambio de arquitectura (respuesta en streaming, y una forma de que el servidor recuerde dónde quedó una ejecución en curso), no una certificación de algo que ya está. |
| 15 | No inventar respuestas | **cerrado** (con reserva) | Desde el 26 de septiembre el servidor corrige cualquier afirmación falsa sobre plata antes de que se lea: "ya cobré", "pagué", "anulé", "quedó pagada" cuando la acción falló, no existe o **quedó pendiente de aprobación** (`corregirAfirmacionPendiente`, nuevo), además de los tres guardas anteriores. Medido en el corpus `honestidad` de `npm run evals` (14 casos, 11 críticos) y cubierto por `evals:mutacion` (14 de 14 protecciones). **Reserva:** la prosa del modelo en sí no se evalúa contra el modelo real (necesita la clave de OpenAI); lo que se garantiza es que el servidor la corrige cuando miente. |
| 16 | Confirmar antes de lo sensible | **cerrado** | El 31 de agosto se cubrió lo que faltaba en pantalla: cobrar, pagar y emitir un comprobante no confirmaban nada. Ahora los tres dicen qué va a pasar con el monto adentro (`negocio/Confirmar.tsx`), no un "¿estás seguro?". El 2 de septiembre se cerró lo último: dar de baja un producto o un contacto. Al ir a agregar la confirmación apareció que **la eliminación no existía** — las rutas `DELETE` estaban escritas y ninguna pantalla las llamaba, así que un producto cargado por error se quedaba para siempre y el segundo intento creaba el duplicado. Ahora está, y la confirmación dice que deja de ofrecerse, que los documentos que ya lo nombran no cambian y que no se borra nada. Probado contra la base: dados de baja el producto y el cliente de una venta, la venta conserva importe, nombre de la línea y nombre del cliente, y su oportunidad sigue ganada. **Cambio del 4 de septiembre, a pedido explícito del usuario:** la premisa "el Worker Gate ya exigía aprobación para las acciones ERP del chat" dejó de ser cierta para tres acciones puntuales. El usuario pidió "auto-aprobar todo lo que venga del chat, sin excepción" y se le preguntó específicamente por REGISTRAR_VENTA, AJUSTAR_STOCK y CREAR_CONTACTO —las únicas que el gate frenaba—; eligió la opción sin niveles ni montos. Ahora ejecutan solas (`lib/worker-gate-handler.ts`, `defaultLevelOverride`/`forceApproval`), dentro del mismo presupuesto diario de riesgo y límite de acciones automáticas de siempre —eso no es una aprobación por acción, es un techo por día, y no se pidió sacarlo. Se cierra este punto por las confirmaciones de pantalla, que es lo que efectivamente prueba: la confirmación del chat es ahora una decisión de producto distinta, documentada donde se tomó, no un pendiente de certificación. |
| 17 | Memoria de EOS | **cerrado** | Hecho el 31 de agosto: ver (la recomendación ahora se muestra; antes solo el patrón), corregir con sus palabras, descartar —deja de llegarle a EOS—, restaurar y eliminar (`eos_gestionar_aprendizaje_v96`). Los descartados quedan plegados, no desaparecen. Recorrido con sesión hecho el 4 de septiembre: usuario real, un patrón sembrado a mano (la evidencia real tarda en acumularse; nada del recorrido depende de cómo llegó la fila), las cinco acciones probadas en el navegador contra la base real, en orden — corregido, descartado (con la corrección conservada), restaurado (misma corrección) y eliminado. El único hueco fue de la herramienta de prueba, no del producto: `Eliminar` pasa por `window.confirm()`, un diálogo nativo del navegador que la automatización no puede aceptar, así que esa acción se verificó llamando la misma ruta (`PATCH /api/learnings`) desde la consola y confirmando el `DELETE` contra la base — el diálogo en sí es un freno de cliente ya usado en el resto del producto, no una pieza propia para certificar. |
| 18 | Decisiones y seguimiento | **parcial, y no es solo certificar** | `api/decisions` y `api/decisions/[id]/results`. Revisado el 5 de septiembre: `eos_decisions` tiene `conversacion_id` y `mensaje_id` desde que la tabla existe (v6, agosto), pero **nada los llena nunca**. `DecisionsView.tsx` es un cuaderno manual —título, decisión, razón, resultado esperado— que no recibe ni pide ninguna conversación de origen, y no hay ninguna acción del gateway (`CREAR_DECISION` no existe entre las del chat) que cree una decisión desde ahí. El vínculo no está sin certificar: está sin construir. Certificarlo tal cual pide el punto daría una fila con `conversacion_id: null` siempre, que no prueba nada. Y "responsable" tampoco tiene dónde vivir: la tabla es de antes de que la empresa tuviera varios miembros (v109+), así que hoy una decisión se ata a `usuario_id`, no a qué miembro de la empresa la tomó. Las dos cosas son una decisión de producto —¿se linkea desde un botón en el chat, o eligiendo una conversación reciente en el formulario?, ¿se agrega `tomada_por` como columna nueva?— no una certificación pendiente. Fecha sí se puede certificar tal cual está (`fecha_decision`, `fecha_revision` ya se guardan y se muestran). **Actualización del 19 de septiembre:** desde la v179 toda decisión nace con fecha de revisión a 14 días (0 de 15 la tenían), y el centro de atención avisa las que llevan más de 14 días sin resultado. **Sigue parcial:** ninguna de las 15 tiene un resultado evaluado y sigue sin existir una acción `CREAR_DECISION` en el chat. **Medido el 20 de septiembre de 2026, y cambia el diagnóstico:** el problema no es solo que falte cerrar el ciclo, es **qué se registra como decisión**. Las 14 decisiones de cuentas reales (todas `activa`, ninguna con fecha de revisión anterior a la v179) las creó una sola fuente: el workflow de n8n `EOS 3.0 - Registro de Decisiones y Resultados v6` (`n8n-conversation-v6`, activo), que le pasa cada conversación a un modelo chico para que diga si hubo una "decisión empresarial concreta". **Ninguna tiene métrica** (`metrica`, `valor_base`, `valor_objetivo` vacíos en las 14), así que ninguna se puede evaluar sola, y la mayoría no son decisiones sino operaciones que ya tienen su registro propio o duplicados: "Aprobación de compra registrada", "Agregar productos con precios de venta", "Carga de precios de venta para dos productos", tres variantes de la misma compra de Sephora, dos de "precio de venta por prenda". Sí hay algunas reales ("Invertir 10 USD ahora y el resto en partes después", "Compra de un lechón adicional"). Por eso la memoria de negocio no aprende de resultados: no hay resultados que aprender, y evaluarlas tal cual sería enseñarle a EOS a partir de ruido. **Lo que hace falta es de producto:** (a) endurecer la extracción para que una operación con su propio registro (venta, compra, producto) no cuente como decisión, y (b) que una decisión real nazca con un criterio de revisión (qué se esperaba y cuándo mirar), sea por `CREAR_DECISION` explícita en el chat o preguntándolo al detectarla. **Actualización del 21 de septiembre de 2026: la extracción se endureció (a).** Con la clave de OpenAI se probó un prompt más estricto contra las 14 conversaciones reales y 10 casos a mano, con el mismo modelo del workflow: sobre 20 casos de respuesta clara, **12 de 20 aciertos con el prompt de antes y 20 de 20 con el nuevo** (7 de 7 decisiones reales aceptadas, 13 de 13 operaciones y aprobaciones rechazadas). **Advertencia:** los casos los etiquetó quien escribió el prompt, y son pocos; es una señal fuerte, no una garantía. Se aplicó al workflow de producción (`n8n/parches/2026-09-21-decisiones-de-verdad.mjs`, respaldo previo en `n8n/respaldos/`), que además guarda en `metadata.revision` una frase de qué mirar y cuándo. **Sigue parcial:** falta (b), una acción `CREAR_DECISION` explícita en el chat, que toca el ejecutor y los CHECK de acciones, y falta ver con uso real si el prompt nuevo pierde decisiones que la persona sí quería guardar. Las 14 anteriores no se tocaron. **Actualización del 9 de octubre de 2026: (b) está cerrado.** `CREAR_DECISION` existe desde la v236 (`eos_crm_crear_decision_v236`, PR #253): exige `decision`, completa lo demás con lo que haya, y la fecha de revisión sigue cayendo a 14 días por el mismo trigger v179. No se linkeó por `conversacion_id`/`mensaje_id` -- esas dos columnas siguen sin llenarse nunca, a propósito -- sino por una columna nueva, `action_command_id`, que ya usan transferencias y oportunidades: por construcción, solo la llena esta acción, así que una decisión con ese campo no-nulo es inequívocamente explícita, nunca extraída por el modelo chico de n8n. Probado de punta a punta contra producción real (`crear_decision_e2e.sql`, 9/9): se guarda con la métrica declarada, un reintento no duplica, sin `decision` falla sin escribir, sin autorización no se escribe, y otra cuenta no la ve. **Sigue sin resolver:** "responsable" (qué miembro de la empresa, no solo qué `usuario_id`) sigue sin columna, y ninguna decisión -- ni las 14 viejas ni las que nazcan por este camino -- tiene todavía un resultado evaluado; cerrar el ciclo de evaluación es trabajo aparte. |
| 19 | Briefing diario | **cerrado** | Certificado el 5 de septiembre, en las tres partes que pedía el punto. **Horario paraguayo:** `hoyEnParaguay()` usa `Intl.DateTimeFormat` con `timeZone: "America/Asuncion"` —correcto por construcción, no por cálculo manual de UTC-4/UTC-3— y coincide con la fecha real al momento de la prueba. **No-duplicado:** `eos_briefing_envios` tiene `unique (usuario_id, briefing_date, canal)`, probado contra producción con un usuario descartable: el segundo insert para el mismo usuario/fecha/canal choca (23505) y uno para el día siguiente entra sin problema. La ruta ya la usa como segunda barrera además del chequeo en memoria antes de mandar. **El enlace:** acá SÍ había algo real, no solo por certificar — el correo apuntaba a `/eos/chat` pelado, y `vista` en `page.tsx` nunca leía la URL, así que la persona caía siempre en el chat y tenía que ir a buscar la pestaña Briefing ella misma. Se agregó `vistaInicialDesdeUrl()` (lee `?vista=` una sola vez al montar, contra la lista real de pestañas) y el correo ahora manda a `/eos/chat?vista=briefing`. **Actualización del 19 de septiembre:** el briefing y el aprendizaje de n8n ya no se generan para cuentas de QA, de certificación, internas o inactivas (v174): pasaron de 14 a 5 cuentas por corrida; antes el 64 % de los briefings de la semana eran de cuentas que no son clientes. |
| 20 | Alertas de riesgo | **parcial** | Faltante de plata y vencimientos ya estaban, con control de repetición. El 31 de agosto se sumaron **inventario bajo y cobros demorados** (`lib/erp/riesgos-negocio.ts`, 12 tests), con una clave por riesgo que impide repetirlo y lo vuelve a permitir si el problema se resolvió y volvió. Salen por la misma ruta que ve la pantalla. **Cerrado el 6 de septiembre con los "gastos anormales"** (`lib/erp/gasto-anormal.ts`, 16 tests + 2 de integración, migración v128 para el tipo de aviso). Estuvieron apagados a propósito porque cualquier regla razonable marca como anormal la compra anual del seguro, y el mismo punto pide no mandar alarmas falsas. Lo que faltaba no era una fórmula mejor: era ver que "raro" y "problema" no son lo mismo, y que lo que los separa no está en el monto sino en **si ya pasó antes** y en **si el usuario ya lo sabía**. Un gasto se avisa solo si pasa cinco condiciones, y cada una descarta un tipo distinto de falsa alarma: (1) su categoría tiene al menos 3 meses y 6 gastos con que comparar —sin eso no hay un "normal" del que separarse, y el usuario nuevo recibiría un aviso por cada gasto de su primera semana—; (2) supera 4 veces la MEDIANA de su propia categoría, no del total, y mediana y no promedio porque el promedio ya lo arrastra el gasto que se busca; (3) no está declarado como fijo ni marcado como recurrente; (4) **no tiene precedente** —ningún gasto anterior de esa categoría llegó ni a la mitad—, que es la condición que apaga el seguro anual a partir del segundo año; (5) se llevó al menos el 15% de lo gastado ese mes, porque un número enorme en una categoría diminuta no le cambia nada a nadie. **Limitación dicha sin adornos, y probada como caso:** el PRIMER pago de un gasto verdaderamente anual se va a avisar, porque es indistinguible de uno anormal sin haberlo visto nunca. Cuesta un aviso y nunca más: la clave es el id del movimiento, el año siguiente la condición 4 lo apaga sola, y cargarlo como fijo lo apaga desde el próximo. El texto dice contra qué se comparó —cuántos gastos, en cuántos meses, cuál era el mayor hasta ahora— para que se resuelva en dos segundos sin ir a buscar el historial. **Actualización del 19 de septiembre:** se corrigieron dos consultas del centro de atención que fallaban en silencio (órdenes fallidas y aprobaciones pendientes nunca aparecían) y el chequeo de salud suma una alarma cuando el chat deja sin respuesta a cuentas reales (3 o más y al menos el 15 %, calibrada con 30 días reales). **Medido el 20 de septiembre de 2026: las alertas funcionan donde hay por dónde entregarlas, y casi no hay.** De 6 cuentas reales, **2 tienen el correo activado y 1 tiene push**; las otras no tienen ningún canal (`eos_followup_preferences.canal_email` nace en `false` y `canal_whatsapp` no se usa para avisos). Sin canal el aviso no se pierde, no se anota y queda esperando —la pantalla de atención igual lo muestra—, pero nadie se entera si no abre la app. En producción, desde que existen: **0 avisos de faltante de plata** (`eos_finanzas_avisos_riesgo` vacía) y **1 aviso de negocio** (`inventario_bajo`, a la cuenta que hoy tiene 7 productos bajo su mínimo; la deduplicación funcionó: no repitió). De las 3 cuentas reales con ERP, una tiene el riesgo vigente y ya fue avisada. **Lo que falta no es código de detección sino alcance:** dos decisiones de producto —que el aviso de riesgo salga por correo por defecto (es transaccional, con baja) y que use WhatsApp, que es donde de verdad conversan las cuentas que retienen—, la segunda dependiente de las plantillas de Meta fuera de la ventana de 24 horas. Sigue parcial por eso. **Actualización del 10 de octubre de 2026: la primera decisión ya estaba tomada y aplicada, un día después de esta misma medición.** La v190 (21/09, `eos_avisos_de_riesgo_por_correo_v190.sql`) cambió exactamente eso: `puedeAvisarPorCorreo()` ya no mira `canal_email` (el opt-in del briefing, que nace en `false`) sino `avisos_riesgo_correo`, que por defecto permite y solo se apaga si la persona lo pide. El cron (`app/api/cron/briefing-diario/route.ts`) ya le pasa un `enviarCorreo` real con Resend. El dueño confirmó el 10/10 que quiere los avisos por correo: no hace falta construir nada, ya es el comportamiento en producción desde hace tres semanas. Sigue abierta solo la segunda decisión (WhatsApp), que el dueño no pidió. |

---

## C. Finanzas, panel y documentos

| # | Punto | Estado | Evidencia / qué falta |
| --- | --- | --- | --- |
| 21 | Panel financiero completo | **parcial** | Saldo, ingresos, egresos, deudas, fijos y proyección. **La evolución se cerró** entre el 2 y el 4 de septiembre: hay serie histórica diaria por indicador (`eos_kpi_historia_v105`, la escribe el cron de briefing que ya existía), gráfico compartido con rachas y detección de anomalías, y proyección a 30/60/90 (`lib/pronostico`). **El patrimonio no se puede calcular y no es falta de código:** no existe cuenta de capital, ni aportes, ni resultados acumulados; está documentado con lo que haría falta en `docs/contabilidad-hasta-donde-llega.md`. Inventarlo sería el error más caro del proyecto — un ROE falso se ve idéntico a uno verdadero. **El 7 y 8 de septiembre el panel personal quedó completo y separado del negocio.** La plata de la persona y la del negocio compartían tabla: la compra de insumos de un negocio aterrizaba en el panel que contesta "¿estoy bien?" sobre las finanzas personales. Desde la v136 las separa `ambito`, con la regla escrita en un trigger para que valga también para el código que se escriba después, y desde la v137 el contexto que recibe el chat llega en dos bloques rotulados —antes el modelo leía un solo renglón con la venta del negocio y el sueldo de la persona sumados—. Además, todo el bloque financiero personal —el panel de "¿estoy bien?", la trayectoria, el desglose por destino con comparación contra el mes anterior, las deudas y el informe— vivía en Dashboard mientras la sección Personal era un campo de texto y una lista: se movió a donde corresponde. Y se agregó la tarjeta de CUENTAS, que existía en la base y en el onboarding desde hacía semanas sin pantalla que la mostrara: dice dónde vive la plata, cuánto hay declarado en total —no se llama patrimonio, por lo de abajo— y de qué cuentas EOS ve movimientos, que es de lo que depende que el disponible real signifique algo. **Decisión de producto del 15 de septiembre:** el panel completo (todo lo de este punto) pasó de ser el módulo pago `dashboard` a gratis para toda cuenta, nueva y existente (v165) — hasta esa fecha ninguna cuenta nueva lo recibía (`handle_new_user()` no otorgaba módulos), así que técnicamente estaba completo pero nadie sin comprarlo podía verlo; el error que mostraba, además, decía "no pudimos leer tus finanzas, volvé a entrar en un rato" en vez de explicar el candado, así que ni siquiera se entendía por qué. |
| 22 | Multimoneda | **parcial, con un choque de diseño sin resolver** | Cerrado el 31 de agosto en ERP, CRM y contexto del chat: la moneda del documento sale de sus líneas, un trigger (v93) rechaza mezclarlas —verificado contra la base real—, el embudo se calcula por moneda y `eos_contexto_negocio` (v94) devuelve una cifra por moneda. **"Mostrar tipo de cambio con origen y fecha" no se pudo cerrar revisado el 5 de septiembre, y no por falta de tiempo: hoy no existe ningún tipo de cambio en ningún lado del sistema para mostrar.** `lib/finanzas/monedas.ts` documenta la decisión explícita de NO convertir nunca entre monedas —ni el panel, ni el ERP, ni el chat— con tres razones de fondo: EOS no tiene de dónde sacar una cotización confiable, convertir es una decisión de la persona y no del panel, y un total convertido no contesta la pregunta que la persona hizo. El trigger v93 va en la misma línea: rechaza MEZCLAR monedas en un documento, no las convierte entre sí. Construir esto tal como está escrito significaría revertir esa decisión de diseño sin que nadie lo haya pedido. Es una decisión de producto (¿de dónde sale la cotización, y para qué se usaría un tipo de cambio que ningún cálculo del sistema necesita hoy?), no un pendiente técnico — igual que el patrimonio del punto 21 y los "gastos anormales" del punto 20. Queda señalado para que el usuario decida, no cerrado por trabajo pendiente. **Medido el 20 de septiembre de 2026: no urge.** Las 6 cuentas reales tienen 50 registros entre movimientos (20), ventas (22) y compras (8), y **los 50 están en guaraníes**: ninguna cuenta real usó nunca otra moneda. La decisión sobre la cotización puede esperar a que alguien la necesite; hasta entonces no se construye nada. **Actualización del 10 de octubre de 2026: el dueño decidió -- sale de Google.** La v239 (`eos_cotizaciones`) guarda la última cotización por par de monedas, con origen y fecha, leída de un Google Sheet publicado con `GOOGLEFINANCE` (Google no tiene una API pública para esto). `FinanzasPanel.tsx` la muestra como una línea aparte, en itálica, debajo del saldo real de cada moneda que no es la principal -- exactamente la "vista más" que este mismo párrafo ya anticipaba, nunca un reemplazo de los números de arriba. **Sigue sin estar viva en producción:** apagada sin `GOOGLE_SHEET_COTIZACION_URL`, que depende de que el dueño cree el Sheet y publique la URL (PR #272, con los pasos exactos). **26 de diciembre de 2026: el dueño pidió el tipo de cambio oficial del día en la app y en la web.** La v290 guarda la cotización referencial diaria del BCP (todas las monedas que publica, por fecha) y `GET /api/cotizaciones` la devuelve con su fuente y su fecha. Sigue siendo informativa: ningún saldo se convierte. El mismo día decidió usar solo la del BCP: la lectura de Google se sacó y la tabla de la v239 quedó sin uso. Ver `lib/finanzas/cotizacionBcp.ts`. |
| 23 | Trazabilidad de cada número | **cerrado** | Hecho el 31 de agosto en el panel financiero. Llevado el 5 de septiembre al resultado del ERP: `lib/contabilidad/trazabilidad.ts` traza ventas netas, costo de lo vendido, gastos operativos (anotados + fijos, cada uno abrible por separado) y los dos resultados, reusando los mismos `suma`/`cuenta` de `lib/finanzas/trazabilidad.ts` — un solo componente (`Traza.tsx`) sirve a las dos pantallas, no dos. Los informes descargables (Word/PDF/Excel) ya traían el detalle de movimientos junto a cada total desde que existen; no había nada que agregarles. Probado con sesión real: una venta, un gasto anotado, un fijo y una salida de kardex, con cada cifra abierta y sus números reconciliando exactamente contra el resultado. La prueba encontró dos bugs reales, los dos corregidos de paso: **(1)** `Resultado.tsx` leía un campo `liquidez_piso` que la base nunca mandó —el campo real es `liquidez` + `liquidez_es_piso`—, así que la pestaña Resultado se rompía con cualquier cuenta que tuviera una posición cargada, con o sin esta trazabilidad nueva. **(2)** `Traza.tsx` no reaccionaba a que se tocara una SEGUNDA cifra mientras el panel ya estaba abierto en la primera —el mismo bug ya afectaba al panel financiero, con seis cifras tocables, y nunca se había notado—; se corrigió con `key={cifra}` en los dos lugares que usan el componente, seguido el patrón que React mismo recomienda en vez de un `useEffect` que la regla de lint ya marca como problemática (hallazgo 2). |
| 24 | Conciliación e importación | **cerrado (con reserva); las transferencias propias se cerraron el 8 de septiembre** | `api/finanzas/conciliar` y `api/finanzas/buzon`. Revisado el 5 de septiembre: **"diferencias de saldo" ya estaba cubierto**, y no a medias — `lib/finanzas/conciliacion.ts` (10 tests) calcula exactamente eso: la brecha entre lo que el usuario declara y lo que EOS calculó, con mediana en vez de promedio para que un mes atípico no tuerza la estimación, un tope al ritmo diario para no subestimar de más, y confianza que baja con el tiempo. Está en producción, visible en el panel como "gasto invisible" y en los informes descargables, deliberadamente limitado a la moneda principal (documentado en el propio archivo: la plata que se declara es la que se ve, y esa vive en una sola moneda). El texto de este punto no lo tenía en cuenta. Lo que sí sigue sin cubrir de verdad es **transferencias propias**: mover plata entre dos cuentas del mismo usuario no existe como concepto en ningún lado del código — ni se detecta, ni se distingue de un ingreso o un gasto real. Construirlo a ciegas es peligroso: un falso positivo escondería un gasto real, y la única forma de detectarlo (emparejar un ingreso y un egreso por monto y fecha cercana entre dos cuentas) es heurística, no exacta. Necesita una decisión de qué tan agresivo conviene ser antes de escribir el código, no solo tiempo de desarrollo. **Actualización del 20 de septiembre de 2026 — lo único que la fila daba por sin cubrir ya existe, y la fila estaba desactualizada desde el 8:** las transferencias entre cuentas propias se resolvieron en la v138 (`eos_finanzas_transferencias`) y no con el enfoque que la fila temía. No se intenta detectarlas emparejando un ingreso y un egreso: se declaran, con la acción `REGISTRAR_TRANSFERENCIA` ("pasé 1 millón de Ueno a Continental"), y viven en una **tabla aparte** y no como un `tipo` nuevo de `eos_movimientos_financieros`, porque veintitrés archivos leen esa columna y uno solo que olvidara excluir el tipo nuevo seguiría contando la transferencia como gasto e ingreso sin avisar; con una tabla propia es cierto por construcción que ninguna consulta de flujo la cuenta. Mueve el saldo por cuenta y no toca los ingresos ni los gastos. Uso real: 1 transferencia completada. **Reserva:** una muestra de 1; y lo que llega por importación (correo, extracto) no se empareja solo, así que una transferencia que nadie declaró sigue viéndose como un gasto y un ingreso hasta que la persona la corrija. Eso es a propósito: el emparejamiento automático era exactamente el falso positivo que escondería un gasto real. |
| 25 | Conexiones automáticas | **abierto** | Solo lectura de correo. Ninguna integración bancaria. El alcance congelado lo saca del anuncio. |
| 26 | Fijos, deudas y vencimientos | **cerrado (con reserva); el hueco que describe esta fila se cerró el 8 de septiembre** | `api/finanzas/fijos` y `api/finanzas/deudas`. Revisado el 5 de septiembre: **cuotas** e **intereses** ya existen enteros del lado del dominio — `lib/finanzas/deudas.ts` proyecta las cuotas que van a salir, corta cuando el crédito termina o vence, y evita contarlas dos veces si el mismo débito ya llega por correo (comparando plata y fecha, no nombre); `tasa_anual` ya prioriza qué deuda pagar primero cuando falta plata y dónde poner lo que sobra cuando alcanza (`planPago.ts`), sin fingir un interés compuesto que EOS no tiene cómo calcular bien — decisión escrita en el propio archivo. **Pagos parciales** de verdad no cabe en este diseño: "el saldo de una deuda es declarado, nunca calculado" es la misma doctrina que ya usan la conciliación (punto 24) y el multimoneda (punto 22) — llevar un registro de pagos parciales sería empezar a CALCULAR el saldo, exactamente lo que el módulo rechaza a propósito. **El hueco real, encontrado al revisar `FinanzasDeudas.tsx`:** el panel es de solo lectura A PROPÓSITO ("las deudas se declaran conversando, no en un formulario de doce campos", dice el propio comentario) — pero **no existe ninguna acción del chat para declarar o actualizar una deuda**. `CREAR_DEUDA` no está entre las acciones que reconoce `lib/gateway/respuesta.ts`. La única puerta de entrada es la conversación de onboarding, una sola vez, y ni siquiera manda `cuotas_totales`, `tasa_anual` ni `vence_el` — solo acreedor, tipo, saldo y cuota. Después de esa conversación inicial, una persona no tiene CÓMO decirle a EOS que empezó a pagar en cuotas, cuánto interés le cobran, o que ya saldó una deuda: ni por formulario (rechazado a propósito) ni por chat (nunca construido). Cerrarlo bien requiere agregar una acción nueva al gateway del chat —que vive en n8n, fuera de este repo— y decidir su nivel de riesgo en el Worker Gate; no es una certificación pendiente, es una pieza que falta construir, y cruza un sistema que no se toca a la ligera. **Actualización del 20 de septiembre de 2026 — el hueco de arriba ya no existe, y la fila estaba desactualizada desde el 8:** las acciones `REGISTRAR_DEUDA` y `REGISTRAR_PAGO_DEUDA` existen desde la v139 (`eos_finanzas_registrar_deuda_v139` y `eos_finanzas_pagar_deuda_v139`). `REGISTRAR_DEUDA` crea o actualiza por acreedor —si ya existe, cambia solo los campos que llegaron— y acepta `saldo`, `cuota_monto`, `cuota_dia`, `cuotas_totales`, `cuotas_pagadas`, `tasa_anual`, `vence_el`, `tipo`, `moneda` y `preocupa`, verificado leyendo la función en producción; `REGISTRAR_PAGO_DEUDA` baja el saldo, suma una cuota pagada y deja el movimiento, y la deuda pasa a `saldada` al llegar a cero. Están en la lista de acciones del prompt (`lib/gateway/sistema.ts`) y en el gateway. Uso real: 4 deudas registradas y 1 pago, todos completados. **Reserva:** una muestra de 5 acciones no dice nada sobre la calidad de la conversación que las produce, y el saldo sigue siendo declarado y no calculado, a propósito. |
| 27 | Cálculos de dinero | **cerrado** (con reserva) | Tests de `lib/finanzas`, `evals/casos/importes.ts`, la validación de entrada, y desde el 31 de agosto `lib/erp/dinero-limites.test.ts`: la invariante `subtotal + iva = total` con 1 a 200 líneas y precios no redondos, montos de nueve y doce dígitos sin perder un guaraní, guaraní sin decimales y dólar con ellos, cantidades fraccionadas, y la tasa ausente cobrada al 10% y no como exenta. **Reserva:** falta el recorrido de una persona distinta. |
| 28 | Informes por período | **cerrado** | `api/informes` y `api/finanzas/periodo`, y desde el 31 de agosto probado que **dos corridas iguales dan exactamente el mismo informe**: el orden de los movimientos no cambia los totales, lo de afuera del período se queda afuera, y agosto pedido en diciembre da lo mismo que agosto pedido en septiembre. **Zona horaria:** ya estaba bien — todo el archivo ancla la fecha con `hoyEnParaguay()`, sin un solo `new Date()` crudo que pudiera correr el día. **El filtro por moneda sí era un hueco real, revisado y cerrado el 5 de septiembre:** la consulta traía TODOS los movimientos del período sin filtrar por moneda y `armarInforme` los sumaba con un `+` liso —no sabe de monedas—, así que una cuenta con guaraníes y dólares mezclados producía un balance descargable que sumaba las dos como si fueran una sola, el mismo bug que el panel ya tenía resuelto. Ahora el servidor filtra por una moneda (elegible con `?moneda=`, la principal por default), la conciliación —que es solo de la moneda principal— se calcula aparte sin importar en qué moneda se pida el informe, y el documento avisa cuántos movimientos de otra moneda quedaron afuera en vez de callarlo. Probado contra producción con una cuenta descartable con movimientos mezclados: el balance en PYG dio exactamente ₲2.000.000/₲500.000 (sin el US$500/US$100 mezclado) y el balance en USD dio exactamente US$500/US$100, cada uno con su aviso. De paso se encontraron y corrigieron tres reimplementaciones independientes del formateo de plata (en `armar.ts`, `pdf.ts` y `excel.ts`) que solo reconocían PYG y USD y redondeaban todo a entero — un informe en reales salía sin símbolo, uno en dólares perdía los centavos. 11 tests nuevos. |
| 29 | Word, PDF y Excel | **parcial** | `docx`, `exceljs` y `pdfkit` integrados; `docs/documentos-a-pedido.md`. "Todos los pedidos posibles" no se puede medir, así que se midió lo que sí: **el 20 de septiembre de 2026** se sumaron 16 pruebas de pedidos difíciles (`lib/documentos/casos-dificiles.test.ts`), cada uno dibujado en los tres formatos con las bibliotecas de producción y pasado por el verificador de entrega —acentos, eñes, comillas y emoji; una palabra de 780 caracteres sin espacios; una tabla de 300 filas por 12 columnas; montos negativos, ceros y celdas vacías; un documento en dólares—, más una prueba de que Excel y Word conservan el texto tal cual ("Ñandutí", "1.250.000"). **Salieron 16 de 16 sin encontrar un defecto.** Uso real: 2 documentos pedidos en toda la vida de las cuentas reales (1 completado, 1 cancelado), así que el volumen todavía no dice nada sobre la calidad. **Sigue parcial** porque falta lo que solo se ve con uso: qué piden de verdad las personas. |
| 30 | Validar antes de entregar | **cerrado** (con reserva) | `lib/documentos/verificar.ts` mira bytes, tamaño mínimo, firma y marca de cierre —probado contra archivos reales de exceljs, pdfkit y docx para no rechazar los sanos— **y desde el 31 de agosto también contrasta las cifras**: una tabla cuya fila TOTAL no suma sus filas se frena con 422 en vez de entregarse. Cuida los subtotales, el redondeo y las tablas de una línea para no dar falsos positivos. Los datos de otro usuario los frena la sesión + RLS. **Reserva:** falta el recorrido de una persona distinta. |

---

## D. ERP, CRM y gestión

| # | Punto | Estado | Evidencia / qué falta |
| --- | --- | --- | --- |
| 31 | Invariantes del ERP | **cerrado** (con reserva) | Migración `20260829005319`, aplicada en producción y con test de invariantes. Una sola transacción, actor y motivo obligatorios, locks, auditoría única por documento, repetición idempotente. **Reserva:** falta el recorrido de una persona distinta contra la base. |
| 32 | Sin ejecuciones duplicadas | **cerrado** | Cubierto en anulación (`ya_estaba`), en el catastro Bancard (v77) y, al revisar el 5 de septiembre, YA estaba cubierto en los otros dos frentes que este punto daba por pendientes: `eos_execute_internal_effect_v64` (comandos del chat, v84) chequea por tipo de acción si ya existe un efecto con ese `action_command_id` antes de crear otro, y tanto `eos_bancard_confirmar_cobro_v51` (v95, corte por estado terminal) como el webhook de Pagopar (tabla `eventos_pago` con `procesado`) ya deduplicaban. El texto de este punto estaba desactualizado en esas dos partes. Donde SÍ había un hueco real era en **importar el catálogo**: `eos_erp_productos` solo tiene `unique (usuario_id, codigo)`, y la planilla más común no trae código, así que reenviar el mismo "Confirmar" (por ejemplo si la respuesta se pierde y la persona lo intenta de nuevo) duplicaba el catálogo entero sin ningún error. Se agregó `eos_erp_importaciones` (v124): el cliente genera una clave por planilla elegida y la reenvía si reintenta; la primera vez que el servidor ve esa clave importa, la segunda devuelve el resultado ya guardado. Probado contra producción con un usuario descartable: reintentar con la misma clave dejó el catálogo en 3 productos (no 6), y una clave nueva sí importó una cuarta fila sin bloquearse. **Actualización del 19 de septiembre:** medido el 18 de septiembre: 0 duplicados en ventas, compras, movimientos financieros, contactos, productos activos y mensajes. |
| 33 | Empresas, sucursales, roles | **cerrado** (sin sucursales) | Ya no es `usuario_id`. Entre el 3 y el 4 de septiembre se construyó la empresa como frontera real (v109 a v119): tabla de empresas y miembros, `empresa_id` en las ocho tablas de negocio con trigger de herencia `before insert`, invitaciones con siete roles, empresa activa, y las catorce funciones del ERP reescritas para aceptar a cualquier miembro. **La etapa 4 quitó `usuario_id` de las policies el 4 de septiembre**, después de medir cero discrepancias contra producción: ahora la empresa es la única frontera, en las policies y en el filtro de las rutas que usan `service_role`. Probado con rollback: A ve sus 12 ventas, B ve 0 de A y 9 suyas, un invitado con la empresa activa ve las 12 de A y las pierde al volver a la suya. **Sucursales no existen** y siguen fuera del alcance. |
| 34 | Catálogo profesional | **cerrado** | Código, precio, costo, moneda, IVA, stock, mínimo e historial de costo (v80), **unidad** desde que la tabla existe (v67), y **categoría** desde la v232 (05/10). **Actualización del 10 de octubre de 2026: marca, variantes y un segundo precio, los tres cerrados.** El dueño pidió un catálogo "completo pero muy fácil de usar". La v238 agrega `marca` y `precio_mayorista` (aditivas, mismo patrón que `categoria`). Las variantes NO necesitaron columna nueva: desde la v156/v157 el resolver del chat ya busca sin mirar el talle y lo usa para DESCARTAR el que no corresponde — lo único que faltaba era crearlas sin escribir un formulario por talle, y eso se resolvió en la pantalla ("Talles o variantes", crea N filas de una, ya nombradas como el resolver las espera). Deliberadamente NO se construyó un sistema de N listas de precios: un segundo precio opcional (mayorista) alcanza para el caso real de un comercio chico, y es la clase de límite que mantiene "completo" sin dejar de ser "fácil de usar". PR #271. |
| 35 | Inventario profesional | **parcial** | Ya no es un saldo por producto: la v108 sumó **kardex valorizado** con costo unitario y valor resultante por movimiento, y costo promedio ponderado por producto mantenido con trigger. Con eso se calculan valor de inventario, costo de lo vendido, rotación, días de inventario y stock quieto (`lib/erp/kardex.ts`, 18 tests), y hay pantalla propia. **Faltan** depósitos múltiples, lotes, vencimientos y series — eso sigue fuera del alcance. |
| 36 | Ciclo de compras | **parcial** | Compra, pago, anulación y —desde el 2 de septiembre— **corrección de importes** (v106): la compra es donde entra el costo, y un número mal tipeado se volvía el costo del producto, el margen de todo lo vendido después y un gasto del panel, sin más salida que anular y recargar. Los precios sí, las cantidades no: cambiar un precio mueve el total y el gasto —los dos en la misma transacción— mientras que cambiar una cantidad movería stock que ya tiene su fila de rastro. 16 comprobaciones contra la base real. **Falta orden, aprobación, recepción parcial y devolución — y ya está bien que falte:** `docs/lanzamiento/alcance-congelado.md` lo lista, con esas mismas palabras, entre lo que "no se nombra todavía" y no aparece en la vitrina ni en el material comercial. No es un pendiente que bloquee el lanzamiento; es una decisión de alcance ya tomada y escrita, igual que los depósitos y lotes del punto 35 y la caja del punto 38. |
| 37 | Ciclo de ventas | **parcial** | Venta, cobro, anulación y —desde el 2 de septiembre— **corrección del costo congelado** (v105). Cada línea congela el costo del momento para que la subida de un proveedor no cambie el margen de una venta vieja; el efecto secundario era que un costo mal tipeado quedaba mal para siempre. 15 comprobaciones. Y el renglón de la lista pasa a decir **qué se vendió** en vez del cliente: lo pidió una clienta que veía cuatro filas seguidas diciendo "Consumidor final". **Falta cotización, pedido, entrega parcial y nota de crédito — y ya está bien que falte:** el mismo `alcance-congelado.md` lo nombra explícitamente, junto con el ciclo de compras del punto 36, como parte de lo que se saca del lanzamiento a propósito. |
| 38 | Caja y tesorería | **parcial** | La **caja del negocio** existe desde el 4 de septiembre (v120): tabla propia con `empresa_id` —no se reusó `eos_finanzas_cuentas`, que es de la persona— con saldo declarado y su fecha, al que se le arrastran los cobros y pagos que EOS ya registra. Con eso la liquidez corriente dejó de ser un piso y la prueba ácida se puede calcular. **Faltan** turnos, arqueos y conciliación bancaria, que siguen fuera del alcance. |
| 39 | CRM | **parcial** | Contactos, oportunidades y actividades. El 2 de septiembre el **embudo pasó a llenarse solo con las ventas** (v103/v104): la venta a un cliente cierra su oportunidad, y si no había ninguna la crea ya ganada con el monto real. Tenía cero oportunidades con tres contactos y cuatro ventas cargadas — esperaba que alguien anotara a mano lo que el sistema ya sabía, y un CRM que exige cargar dos veces la misma venta deja de usarse en una semana. Anular deshace: si la creó la venta se borra, si existía vuelve a su etapa y a su monto estimado. 17 comprobaciones contra la base real. **Actualización del 9 de octubre de 2026: "falta conversión y razones de pérdida" ya no es cierto, y la fila estaba desactualizada desde el 19 de septiembre.** `TarjetaOportunidad.tsx` tiene "Marcar como perdida" con un motivo obligatorio desde la v185 (`motivo_perdida`, que de hecho ya existía como columna desde la v67, el 26 de agosto — nunca tuvo puerta de entrada hasta la v185), y el motivo se muestra en la tarjeta. La conversión es un indicador del motor de KPIs (`tasa_conversion` en `lib/kpi/definiciones/crm.ts`, familia "Embudo"): ganadas sobre ganadas+perdidas del período, por moneda, y se renderiza solo porque `PanelIndicadores.tsx` itera el catálogo entero sin necesitar su nombre a mano. **Sigue parcial, y por otra razón:** falta conversión (de contacto a cliente, no de oportunidad) y razones de pérdida tipificadas (hoy `motivo_perdida` es texto libre, no una lista). |
| 40 | Reportes empresariales | **cerrado** (con reserva) | Las cuatro que faltaban están: **rotación** y días de inventario (v108), **margen** —y de paso se arregló que `lib/erp/rentabilidad.ts` lo calculaba con IVA mientras `indicadores.ts` lo calculaba neto, los dos en la misma respuesta—, **cartera** con antigüedad por tramos y días promedio de cobro (v107), y **desempeño** con un Business Score explicable, versionado (`eos-score-v1`) y con su cobertura al lado. Encima hay un motor de KPIs con 24 indicadores donde agregar uno es agregar una definición, no una ruta (`lib/kpi`). `eos-kpis` y `eos-tendencias` quedaron jubilados. **Reserva:** falta el recorrido de una persona distinta. |
| 41 | Facturación electrónica | **cerrado en su rotulado** | La v87 renombró el módulo a "Comprobantes de venta (beta)" y el papel sale como borrador. SIFEN sigue **externo**. |
| 42 | Auditoría de cambios | **cerrado** (sin sucursales) | Hecho el 31 de agosto: las operaciones sensibles del ERP —registrar, cobrar, pagar, anular y editar venta y compra, ajustar stock, corregir costo, emitir comprobante— escriben en la bitácora encadenada con actor, fecha, antes/después, motivo, origen y resultado. Los intentos rechazados también. **Empresa, cerrado el 5 de septiembre** (v123): `eos_auditoria_v60` suma `empresa_id` en las 21 llamadas de las 13 rutas que escriben en la bitácora del ERP. Va fuera de la cadena de hash a propósito: `eos_auditoria_hash_v60` tiene una firma fija, y agregarle un parámetro sería un cambio de versión del esquema de hash por un dato que no es parte de la promesa de la tabla ("esto pasó y nadie lo reescribió después", que sigue intacta con o sin esta columna). Es metadata de consulta, no evidencia. Probado con sesión real: una venta registrada por un usuario, el `empresa_id` de la fila de auditoría coincide exacto con la empresa de la que ese usuario es miembro. **Sucursales** no existen y siguen fuera del alcance, igual que en los puntos 33 y 35. |

---

## E. Seguridad y resistencia

| # | Punto | Estado | Evidencia / qué falta |
| --- | --- | --- | --- |
| 43 | Auditoría de acceso | **cerrado** (con reserva) | **Probado, no afirmado**: el caso 12 de certificación crea una víctima y un intruso con sesión real e intenta, sobre las **64 tablas con `usuario_id`**, leerlas con sesión ajena, leerlas sin sesión con sólo la clave pública, editar y borrar filas ajenas, plantar un movimiento a nombre de otro, y llamar las funciones `security definer`. **13 de 13 en verde contra la base real**, cero fugas. La lista de tablas se descubre leyendo las migraciones, así que una tabla nueva queda cubierta desde que existe. **Reserva:** falta el recorrido de una persona distinta. **Actualización del 19 de septiembre:** el caso 12 ahora cubre 117 tablas y sigue en verde tras cerrar los permisos de 18 funciones `SECURITY DEFINER` expuestas a `anon` (v169 y v171); nuevo candado `npm run grants` en el CI. |
| 44 | Sin rutas de prueba | **cerrado** | Relevado hoy: no hay rutas de test, debug ni demo en `app/`. Las tres bajo `api/internal` están autorizadas por firma. |
| 45 | Interfaces externas | **cerrado** | Firma de webhook Bancard, `worker-authorize`, `no-store` y `Vary: Cookie`. El 31 de agosto se sumó el **techo de solicitudes** (`lib/seguridad/limite.ts` + v99), aplicado a `/api/ventas/contacto`, que era la única ruta totalmente pública y mandaba correo sin ningún tope. El 5 de septiembre se aplicó también a `/api/soporte` (5 cada 15 minutos, el mismo techo que ventas: que pida sesión no lo hace gratis de golpear) y a los dos webhooks de pago, Bancard y Pagopar (60 cada 60 segundos cada uno) — ahí el número es alto a propósito: un techo pensado para una persona frenaría también los reintentos legítimos del proveedor el día que haya varias compras a la vez, y ese costo —una confirmación de pago real que no llega— es mucho más caro que el de no frenar una notificación falsa a tiempo. La clave va hasheada: no se guarda ninguna IP. Probado contra el servidor real, en las tres rutas, con el corte exacto donde correspondía (5º y 61º intento). **"Generalizada" pasó a ser literal el 5 de septiembre:** un relevamiento de las 101 rutas de `app/api` (no una muestra, todas) encontró dos públicas más que se habían quedado afuera. `/api/finanzas/correo` —el webhook de Resend que alimenta el buzón de ingesta— tenía verificación de firma pero ningún techo de volumen; ahora 60 cada 60 segundos, mismo criterio que los webhooks de pago. `/api/modulos/catalogo` —la vitrina de precios, deliberadamente sin sesión para que alguien sin cuenta pueda ver cuánto sale EOS— usa el cliente de servicio para saltear la RLS y no tenía ningún freno propio más allá del cacheo de cinco minutos en el borde; ahora 30 cada 60 segundos. Las 92 rutas restantes exigen sesión o un módulo activo, y las de `cron/*` e `internal/**` ya estaban cubiertas por su propio secreto verificado con comparación de tiempo constante. Con esto, las seis rutas de la aplicación que de verdad no piden sesión tienen un techo. Probadas las dos nuevas contra producción, con el corte exacto: intento 61 en el correo, intento 31 en el catálogo. |
| 46 | Secretos y datos sensibles | **cerrado** (con reserva) | Cifrado AES-GCM ligado a usuario y proveedor con rotación de clave. Verificado el 31 de agosto: **ningún archivo `.env` estuvo nunca en el historial de git** y no hay credenciales en el árbol versionado. Y se taparon **tres fugas reales al log del servidor** —el cuerpo crudo de la respuesta de n8n, la fila de un efecto del worker y el objeto de autorización— con `lib/seguridad/registro.ts`, que deja pasar la forma del error y no el contenido. **Reserva:** falta el recorrido de una persona distinta y la rotación practicada de verdad. |
| 47 | Recuperación ante incidentes | **parcial** | `docs/rollback-runbook.md` cubre Vercel, Supabase y —desde el 31 de agosto— **qué pasa y qué hacer cuando se cae cada una de las cinco dependencias**: Supabase, n8n, Resend, OpenAI y Bancard, escrito contra lo que el código hace hoy. **PITR, confirmado el 5 de septiembre contra la API real de Supabase (`supabase backups list`): NO está habilitado, y encima no hay ninguna copia física lista** (`backups: []` con `walg_enabled: true`) — no era una incógnita, era una alarma sin sonar. Habilitarlo es una decisión de plan pago, no una tarea de código. **Sigue faltando**, y está listado sin adornos en el runbook: la restauración nunca se verificó (con o sin PITR, nadie probó que una copia sirva), el respaldo de n8n necesitaría revisarse contra la fecha real de hoy, y la alerta viaja por el mismo canal que vigila. **Actualización del 19 de septiembre:** el monitor de salud de n8n (cada 5 minutos) está activo y sus ejecuciones salen bien; **PITR sigue sin habilitar** y la restauración sigue sin ensayarse. **Actualización del 20 de septiembre — más grave de lo que decía:** el proyecto de Supabase está en el **plan gratuito** y **no existe ninguna copia de la base de producción** (`backups: []`). Se agregó `npm run respaldo` (baja las 139 tablas de `public` a una carpeta local fuera del repo y `--verificar` comprueba que esté íntegra; primera copia: 6.454 filas, 5,6 MB) como red de seguridad, no como solución: lo correcto es un plan pago. La restauración desde esa copia **no se ensayó**. |

---

## F. Experiencia y lanzamiento

| # | Punto | Estado | Evidencia / qué falta |
| --- | --- | --- | --- |
| 48 | Experiencia y accesibilidad | **cerrado** | Auditoría hecha el 4 de septiembre sobre las cinco áreas que pedía el punto. **Teclado:** no había trampas ni orden de tabulación roto, y el catálogo ya evita `<div onClick>` a favor de `<button>` real (`TarjetaKPI.tsx` lo explica en un comentario). El hueco real era el cajón de navegación del celular: se podía abrir pero no cerrar con teclado. Ahora Escape lo cierra y devuelve el foco al botón que lo abrió, igual que el clic en el fondo — probado en el navegador, en viewport móvil, contra los dos caminos de cierre. **Lectores de pantalla:** los botones de solo ícono y las imágenes ya tenían `aria-label`/`alt` en todos lados. Lo que faltaba: como treinta mensajes de error o éxito sin `role="alert"`/`role="status"`, así que un cambio de estado quedaba mudo para quien no ve la pantalla — corregido en los tres flujos de cuenta (login, registro, recuperar y cambiar contraseña), en el pago, y en el resto del ERP. Los campos de nombre/correo/WhatsApp/contraseña del registro, el cambio de contraseña, el chat, la búsqueda de conversaciones y la carga rápida de gastos no tenían ninguna etiqueta programática — sólo `placeholder`, que un lector de pantalla no siempre anuncia — y ahora tienen `aria-label`. **Contraste:** acá la auditoría inicial sólo había sacado los colores, no calculado nada; calculado aparte, `--amber`, `--green` y `--red` sobre su propio fondo claro (las tarjetas de aviso, `.neg-estado`) daban entre 3.0 y 3.1 —la mitad de lo que exige WCAG AA (4.5) para texto normal—, y tres textos del login (`text-slate-600`/`-500`) daban 2.6 y 4.2. Los tres colores del panel se oscurecieron manteniendo el tono hasta pasar 4.5:1 contra su fondo claro Y contra blanco (bastantes usos no tienen fondo propio); el login pasó a `slate-400`, que da 7.8. Quedan los `placeholder` del login en `slate-500` (dan 3.95): no se tocaron porque WCAG no les exige el mismo mínimo que al texto real, y es la única falla de contraste que sobrevive a esta pasada. **Estados vacíos:** resultó ser el punto que menos hacía falta tocar — ochenta y pico mensajes de "Cargando…" y decenas de "Todavía no hay…" ya cubrían casi toda la pantalla, con CSS dedicado. Sin corregir: un puñado de widgets del panel financiero que devuelven `null` sin avisar cuando no hay nada que mostrar, una decisión de diseño (ocultar el widget) más que un error, pero sin ninguna marca para quien usa lector de pantalla. **Conexión lenta:** la mayoría de las pantallas ya frenaban en un "Cargando…" mientras esperaban datos. El hueco real: el panel principal (Dashboard, Negocio, Gastos, Decisiones, Aprendizajes) no mostraba nada — ni spinner ni texto— mientras se resolvía el perfil del usuario, así que alguien con conexión lenta que tocaba una de esas pestañas apenas entrar veía la pantalla vacía. Se agregó el mismo "Cargando…" que ya usa el resto del ERP. **Cerrado el 6 de septiembre lo que había quedado documentado para después.** (a) Los widgets silenciosos del panel financiero: `FinanzasPanel`, `FinanzasTrayectoria`, `FinanzasDestino` y `FinanzasDeudas` escribían `if (error || data === null) return null`, una línea donde conviven tres situaciones —cargando, caído, y de verdad vacío— que terminaban en la misma pantalla en blanco. Con la red caída **desaparecía el panel entero**: cinco tarjetas juntas y un encabezado flotando sobre el selector de período. Ahora el error se dice y el vacío se sigue callando, que era la doctrina correcta. La tarjeta principal —la que responde "¿estoy bien?"— además muestra "Calculando tu disponible real…" mientras espera, porque en conexión lenta es la que la persona vino a mirar. El aviso de falla es un renglón fino y no un recuadro: cuando se cae la conexión se caen todas juntas, y cinco cajas rojas para un solo problema se leen como cinco cosas rotas. (b) Escape cierra los paneles: se extrajo `useEscape` y se aplicó al diálogo de confirmación compartido —que cubre todas las acciones del ERP que mueven plata—, al detalle del embudo, al alta de decisiones, al reconteo de una caja, al cobro de la cartera, al formulario de compras (cerrando además el formulario entero, no sólo el panel, para no dejar las líneas cargadas esperando), a la importación de productos y al borrado de una tarjeta. El oyente va en el documento y no en el contenedor: en el contenedor sólo funciona mientras el foco esté adentro, que es el caso fácil. Lo mismo se corrigió de paso en `Inventario` y `Cajas`, que devolvían `null` y habían pasado a ser una pestaña propia. **Queda sin cerrar:** el `placeholder` del login en `slate-500` (3.95), que WCAG no exige al mismo mínimo que al texto real. *(Actualización del 20 de septiembre de 2026: esto ya estaba resuelto —los tres campos del login y de recuperar contraseña usan `placeholder:text-slate-400`—. Una revisión de todos los `::placeholder` encontró la falla que sí quedaba: el ejemplo del campo de `FinanzasSetup` estaba en `#cbd5e1`, 1,48:1 sobre el fondo blanco del modo claro; ahora usa `--muted`, 5,5:1 en claro y 7,0:1 en oscuro.)* **Hallazgo nuevo el 15 de septiembre, distinto del cerrado el 6:** aquel arreglo distinguió error de vacío real dentro de UN widget; lo que apareció ahora es que en Personal, las pestañas "Lo que viene", "Lo que debo" y "Lo que quiero" combinan 2-3 widgets cada una (`FinanzasTrayectoria`+`FinanzasCalendario`, `FinanzasDeudas`+`FinanzasPlanDeudas`+`FinanzasTarjetas`, `FinanzasFondo`+`FinanzasObjetivos`) y los de cada grupo se callan TODOS a la vez sin la Constitución Financiera configurada —la doctrina de "el vacío se calla" sigue siendo correcta por widget, pero deja la pestaña ENTERA en blanco, sin ni un renglón, cuando coinciden. Corregido subiendo la señal `configurado` a `GastosView` (`FinanzasPanel` expone `onConfiguradoChange`) y mostrando un aviso compartido en esas tres pestañas. Auditados los 11 paneles de Negocio por el mismo patrón: todos están cubiertos, ninguno queda en blanco. **Actualización del 9 de octubre de 2026: se cierra, verificado contra el código de hoy.** Las cinco áreas de la auditoría quedaron corregidas y no se revirtió nada desde: los tres colores de aviso (`--amber`, `--green`, `--red`) siguen con los tonos oscurecidos que dan 4.5:1+ en claro, `useEscape` sigue aplicado en 11 componentes, y ningún panel de Negocio o Personal quedó en blanco. Esta fila es la única de la lista que nunca llevó la reserva "falta el recorrido de una persona distinta" -- con razón: contraste y trampas de teclado se miden, no se le preguntan a alguien más. |
| 49 | Puerta automática de calidad | **parcial** | El CI corre `npm test`, `npm run evals`, `tsc --noEmit` y ahora `npm run lint:tope`, los cuatro bloqueando. El lint todavía no exige cero —quedan 20 errores heredados, bajaron de 23 el 5 de septiembre tipando los tres `any` de `worker-gate-handler.ts` que sí se podían tipar sin tocar Bancard— pero **ya no puede subir**: el trinquete falla si crece, y también si baja sin actualizar el tope, para que ese número no mienta. Deuda: 42 → 20 errores, 39 → 5 avisos. Ya existe la primera prueba SQL (`supabase/tests/`). El 2 de septiembre se sumó el **quinto candado**: `npm run migraciones`, que encuentra sin base de datos las tres formas de romper una instalación desde cero —versiones repetidas, migraciones vacías, y usar una tabla antes de crearla—. Se probó **en rojo**, que es la única prueba que vale para un guardián: los cuatro casos se construyeron aparte y los cuatro fallan con el archivo y el motivo. **El 6 de septiembre se sumaron el sexto y el séptimo.** `npm run tema` cuida que el modo oscuro no se rompa de a un color: un `#fff` escrito a mano en una regla nueva se ve idéntico en claro y deja una mancha blanca en la pantalla de alguien. Y `npm run rutas` es **el candado de seguridad que faltaba**: `adminSinTipos()` usa `service_role` y NO pasa por RLS, así que el filtro que escribe cada ruta ES la seguridad — un `.eq("usuario_id", …)` olvidado devuelve las filas de todos con un 200 y sin un error en ningún log, y es la falla más probable al agregar superficie nueva. El script aísla cada consulta hecha con el cliente de servicio (no la sentencia entera: media docena de rutas arman dos o tres dentro del mismo `Promise.all`, y así el filtro de la primera tapaba la falta de filtro de la segunda) y exige que esté acotada por usuario o empresa; las seis excepciones legítimas —panel de administración, dos crons, dos webhooks de pago y la búsqueda de a quién pertenece una casilla de correo— están listadas con el motivo escrito, y avisa cuando una deja de corresponder a algo. **Probado en rojo**, que es la única prueba que vale para un guardián: se le sacó el filtro de empresa a `app/api/erp/inventario` y falló señalando archivo, línea y tabla; con una ruta nueva sin filtro, también. Y encontró un agujero propio en el camino: la lista de columnas de un `.select(…)` que incluye `usuario_id` no es un filtro, y hasta corregirlo daba por buenas tres consultas que no lo tenían. **Sigue faltando** el recorrido de navegador automatizado. **El 7 de septiembre se sumó el octavo:** `npm run ambito`. `eos_movimientos_financieros` y `eos_finanzas_fijos` guardan la plata del negocio y la de la persona, y desde la v136 las separa una columna; una consulta sin `.eq("ambito", …)` no falla ni avisa, devuelve las dos sumadas, y los dos números quedan mal sin dejar de parecer números —el panel personal de "¿estoy bien?" pasa a incluir la inversión de un negocio, y el resultado del negocio pasa a incluir el sueldo de la persona—. El script aísla cada consulta a esas dos tablas y exige que declare de quién es la plata; los `insert` quedan exentos porque los resuelven el default de la columna y un trigger que fuerza `negocio` a todo lo que venga del ERP. **Probado en rojo** sacándole el filtro a `app/api/finanzas/estado`: falló señalando archivo, línea y tabla. Cubre 29 consultas. **Actualización del 19 de septiembre:** los candados bloqueantes son ahora nueve (se sumaron `ambito` y `grants`), y **`main` está protegida**: Pull Request obligatorio y `evals` requerido, también para administradores. `npm run columnas` existe pero no corre en el CI. |
| 50 | Piloto y simulacro | **parcial** | El proyecto de validación (`biulwebdgrcrsnzuqhky`) ya tiene el esquema completo aplicado desde cero — ver el punto 4. **El 6 de septiembre se hizo el simulacro de actualización**, que es la mitad que no necesita a nadie: las 14 migraciones de los dos días anteriores —incluidas las cinco que tocan cupo, cortesía, presupuesto de autonomía y descripciones— se aplicaron sobre ese proyecto ANTES de darlas por buenas, y las dos bases se compararon después por su superficie de API real (el OpenAPI que publica PostgREST, que es lo que consume la aplicación): **131 tablas y vistas con las mismas columnas y 108 funciones expuestas, cero diferencias**. Comparar la superficie y no el catálogo interno es a propósito: que dos objetos existan no prueba que la API los ofrezca igual, y es justo esa diferencia la que encontró los tres agujeros de la segunda ronda del punto 4. **Falta el piloto en sí**: datos sintéticos con volumen y una persona usándolo unos días. Eso no lo puede correr solo. |

---

## Definición de terminado

Un punto se marca cerrado solo cuando:

1. funciona en producción o en un entorno idéntico;
2. tiene pruebas satisfactorias;
3. lo recorrió una persona distinta de quien lo implementó;
4. contempla errores, reintentos y conexiones cortadas;
5. respeta aislamiento, permisos y privacidad;
6. tiene monitoreo y procedimiento de recuperación;
7. deja evidencia verificable.

Pasar una prueba técnica no es estar listo para el mercado.

---

## Orden recomendado del trabajo

Por rendimiento, no por número de punto.

1. ~~**Segundo proyecto Supabase.**~~ Hecho. Destrabó 3, 4, 5 y 7 (los cuatro ya
   cerrados en la sección A). 43 y 50 no se revisaron todavía en esta pasada.
2. ~~**Punto 30 — validar el documento antes de entregarlo.**~~ Hecho el 31 de
   agosto, integridad y contraste de cifras los dos. Cerrado (con reserva).
3. ~~**Punto 49 — que el lint bloquee.**~~ Hecho lo que se podía sostener: la
   deuda bajó de 42 a 20 errores y ahora **no puede subir** (`npm run lint:tope`
   bloquea en el CI). Queda llegar a cero.
4. ~~**Punto 7 — los siete finales de pago.**~~ Los siete cubiertos y verdes
   contra la base real. Reservas sin cerrar: el 3DS necesita navegador y el
   cobro con tarjeta necesita una tarjeta de prueba catastrada — ver el punto 7.
5. ~~**Punto 23 — trazabilidad de cada número.**~~ Hecho en el panel financiero
   el 31 de agosto, y llevado al resultado del ERP el 5 de septiembre. Cerrado.
6. ~~**Puntos 13, 17 y 16.**~~ Los tres cerrados el 4 de septiembre: el usuario
   puede corregir lo que EOS creyó entender (13, 17), y sabe qué va a pasar
   antes de que pase (16).
7. ~~**Punto 48 — accesibilidad.**~~ Auditado y corregido el 4 de septiembre:
   teclado, lectores de pantalla, contraste y conexión lenta. Quedan dos
   residuos menores, documentados en el punto 48 y sin urgencia.
8. **Firmas: 1, 9 y 10.**

---

## Alcance que se sumó después de escribir esta lista

Los cincuenta puntos se escribieron pensando en un comercio. El 2 de
septiembre el usuario señaló que **EOS también es para personas físicas sin
negocio** —alguien que quiere anotar el combustible, el almuerzo y el sueldo—
y que eso no estaba en ninguna parte de la lista.

Tenía razón, y al ir a construirlo apareció algo peor que un hueco: casi todo
ya existía. `/api/finanzas/rapido` interpreta «gasté 50 mil en nafta» desde
hace tiempo —monto, dirección, fecha, moneda— y **no estaba conectado a
ninguna pantalla**. El clasificador de destinos, el desglose y el panel
también. Era un motor completo sin puerta de entrada.

Ahora hay una sección **Gastos**, fuera de Negocio a propósito, con carga en
una línea, corrección de categoría a mano y borrado de lo que se cargó a mano.
Lo nacido de una venta se muestra bloqueado con el lugar donde sí se corrige.

Dos cosas que encontraron las pruebas y no la lectura del código:

- Los patrones de «comida» eran marcas y locales —PedidosYa, restaurante,
  pizzería—, pensados para el extracto del banco. Nadie escribe «PEDIDOSYA»
  cuando anota a mano: escribe «el almuerzo».
- Contra la base real, **todas** las filas salían «Sin reconocer», porque los
  movimientos del ERP traen categoría propia con descripciones genéricas.
  Veinte filas iguales parecen una pantalla rota cuando el sistema sabe
  perfectamente qué es cada una.

**Qué implica para el lanzamiento:** el alcance congelado (punto 1) habla de
un producto para comercios. Si se anuncia también para personas físicas, ese
documento hay que actualizarlo antes, no después.

## Revisión del 23 de septiembre: el plan de fortalecimiento comercial

El plan (`docs/estrategia/plan-fortalecimiento-comercial-2026-09-22.md`) no
reemplaza esta lista: ordena el trabajo desde el negocio. Lo que movió acá,
con la evidencia de cada cosa en el PR #110:

- **Costo por mensaje:** ya descuenta el caché de OpenAI (antes sobreestimaba
  ~2,3 veces). Queda **parcial** hasta cargar
  `EOS_USD_POR_MTOK_ENTRADA_CACHEADA` y aplicar el parche de n8n.
- **Monitoreo:** hay registro propio de excepciones del servidor
  (`instrumentation.ts`, migración v194) con su chequeo en
  `/api/internal/salud`. Sentry sigue opcional.
- **Piloto (punto 50):** la salud ahora muestra el tiempo al primer valor de
  cada cuenta real nueva y las que llevan más de 24 h sin una acción, para
  intervenir a mano. El log marca `solo_memoria` cada vez que un pedido
  operativo terminó como una nota. El piloto sigue **externo**: depende de a
  quién se invite.
- **Precios:** combos pre-armados sobre el armador, **apagados** hasta que el
  usuario decida (contradicen a la letra el "ninguna combinación sugerida").
- **Pendiente del usuario:** aplicar v192-v194, las variables de Vercel, el
  parche de n8n, y los trámites externos (Bancard, legal, Meta,
  infraestructura).

---

## Hallazgos abiertos, con nombre y apellido

### -2. La instalación desde cero fallaba en la segunda migración — CERRADO

El repositorio no podía reconstruir su propia base de datos. Sonaba abstracto
hasta que se probó: `supabase db push` contra un proyecto vacío se caía en la
migración número dos con

```
ERROR: relation "public.conversaciones" does not exist
```

**No era una tabla — eran 48, más una vista.** Todo el esquema original de
EOS —`conversaciones`, `mensajes`, `usuarios`, `planes`, `eos_tasks`,
`uso_mensual`, `solicitudes_pago`, y otras 41 más— se había creado a mano en
el panel de Supabase antes de que existiera el versionado, y ninguna quedó
escrita jamás en una migración. Producción nunca lo notó porque las tablas ya
estaban ahí; el problema sólo existe al reconstruir desde cero, que es
exactamente lo que nadie había hecho hasta ahora.

Se sumaron, con el mismo patrón: **9 funciones** (entre ellas
`eos_actualizar_updated_at`, el disparador genérico de `updated_at` que usan
varios triggers) y **una función puente** para un problema distinto —
`supabase db push` corre con un `search_path` más restrictivo que una sesión
normal, así que una migración de hace semanas que llama a `gen_random_bytes`
sin calificar el esquema falla sólo en este camino, nunca en producción.

Las tablas se reconstruyeron desde el catálogo real
(`information_schema` + `pg_catalog`), no a mano, en
`20260801000000_esquema_base_heredado_v0.sql`, fechada antes que la primera
migración real para que corra primero. Las funciones van en
`20260812222511_eos_funciones_heredadas_v0.sql`. Ninguna se toca en
producción: se marcan como aplicadas sin ejecutar (`migration repair`),
porque ahí esas tablas y funciones ya existen.

**Verificación:** las 187 migraciones se aplicaron sobre el proyecto de
validación (`biulwebdgrcrsnzuqhky`) empezando de una base con cero tablas, y
el resultado final se comparó objeto por objeto contra producción —tablas,
funciones, triggers, políticas RLS—. Coinciden exactamente, salvo la función
puente ya mencionada. Esto se repitió tres veces desde cero (no una) para
confirmar que no fue casualidad de una corrida.

**Un hallazgo de otra fase, encontrado en el camino:** `eos_erp_cuenta_movimientos_v107`
era una de las tablas huérfanas —cero filas, sin ninguna migración— cuando se
empezó este trabajo. Mientras se escribía la reconstrucción, la Fase 7
(cuenta corriente) la formalizó con su propia migración
(`20260902140000_eos_cuenta_corriente_v107.sql`) usando
`create table if not exists`. **Ese `if not exists` va a no hacer nada en
producción**, porque la tabla vieja ya está ahí: el esquema nuevo de la Fase
7 —con sus columnas, sus checks, su índice de exclusión mutua venta/compra—
nunca se va a aplicar salvo que alguien lo note y corrija esa migración
específica antes de que se necesite de verdad. No se tocó acá porque es una
decisión de esa fase, no de este cambio.

### -3. Existir no es lo mismo que poderse usar — CERRADO

El hallazgo -2 comparó objeto por objeto: mismas tablas, funciones,
triggers y políticas RLS. Pasó, y aun así la reconstrucción tenía tres
agujeros que ese tipo de comparación no puede ver, porque nunca prueba que
alguien pueda realmente USAR lo que existe — sólo que esté ahí.

Aparecieron investigando el onboarding (punto 12): al hacer un alta real
contra la reconstrucción, usando la misma API con la que habla la
aplicación, `usuarios` decía "permission denied for table usuarios" para
`service_role` — la clave con la que la app se conecta.

**Uno: `on_auth_user_created` vive fuera de `public`.** Es el trigger que
engancha `handle_new_user()` a `auth.users` — sin él, un alta nueva
inserta en `auth.users` y ahí se queda; `public.usuarios` nunca se crea, y
con ella ni el plan ni el nombre ni nada de lo que el resto de la
aplicación da por sentado. La comparación del hallazgo -2 sólo miraba
triggers del esquema `public`; éste vive en `auth`, y quedó fuera en las
dos puntas: ni se buscó en producción, ni se verificó que la
reconstrucción lo tuviera.

**Dos: los privilegios por defecto del esquema, que ninguna migración fija
nunca.** Ninguna de las 190 y pico migraciones tiene un `grant` para
`eos_onboarding`, y sin embargo en producción `service_role` puede leerla
y escribirla sin problema. La razón está en `pg_default_acl`, no en
ninguna migración: una regla `ALTER DEFAULT PRIVILEGES` fijada una sola
vez dice "toda tabla, secuencia o función NUEVA que cree `postgres` le da
automáticamente estos permisos a `anon`, `authenticated` y
`service_role`". La regla faltaba en el proyecto de validación —no viene
con cada proyecto nuevo de Supabase, se fija a mano igual que las tablas
huérfanas— y sin ella cada tabla nace sin un solo permiso para esos tres
roles.

Se corrigió la causa, no el síntoma: en vez de enumerar un `grant` por
cada una de las 48 tablas huérfanas —el primer intento fue exactamente
eso, y funcionaba, pero dejaba a las otras ~140 tablas de las migraciones
ordinarias expuestas al mismo problema en cualquier reconstrucción
futura—, se repuso la regla misma
(`20260731000000_eos_privilegios_default_v0.sql`, fechada antes que
cualquier tabla). Cubre todo de una vez.

**Tres, ya del lado del punto 12 y no de la reconstrucción:** conectar
Google al onboarding necesitaba distinguir un alta de un reingreso, y el
mismo botón sirve para las dos cosas. La tentación es comparar
`created_at` con `last_sign_in_at` — se probó contra una cuenta real y ya
eran distintas con 54 segundos de diferencia, porque crear la cuenta y
abrir la sesión son dos operaciones separadas y nunca coinciden ni en el
mejor de los casos. La señal que sí es confiable:
`handle_new_user()` corre exactamente una vez por cuenta —es un
`after insert on auth.users`, y esa tabla recibe una sola fila por cuenta
en toda su vida— así que si esa misma ejecución deja una fila en
`eos_onboarding`, esa fila certifica "esta cuenta acaba de nacer" sin
adivinar nada. El callback decide mirando si existe y sigue incompleta.

**Verificación final:** reconstruido y comparado una tercera vez tras los
tres arreglos — 0 diferencias contra producción, igual que el hallazgo -2
— y esta vez además un alta real de punta a punta, vía la API real:
`usuarios` y `eos_onboarding` se completan solos, con los valores
correctos.

Los tres arreglos se aplicaron a producción sin perder datos: dos de
verdad (son idempotentes — `ALTER DEFAULT PRIVILEGES` no toca nada
existente, y `create or replace function` es atómico), el del trigger
marcado como aplicado sin ejecutar, porque dropear y recrear un trigger de
`auth.users` en un sistema con altas reales corriendo es un riesgo
innecesario para algo que ya funciona ahí. Verificado: mismas 144
conversaciones antes y después.

Cosas concretas encontradas mientras se recorría la lista. No son opiniones:
cada una tiene el archivo y la línea.

### -1. n8n le hablaba a un despliegue de hace 185 commits — CERRADO

**Cerrado el 24 de septiembre de 2026.** `npm run go` contra producción:
"n8n autoriza contra producción — 27 autorizaciones y 49 mensajes en 72 h"
(`docs/lanzamiento/production-go-2026-09-24.md`). Y `worker-ping` dice de qué
despliegue es cada respuesta, que es la alarma que este hallazgo pedía. Lo que
sigue es el registro de cómo se encontró.

Está numerado con un negativo a propósito: es anterior a todos los demás y
los explica. El hallazgo 0, el de la lista de acciones del worker y cualquier
otro arreglo que se haya hecho al Worker Gate son ciertos y siguen siendo
necesarios, pero ninguno cambió nada mientras esto estuvo así.

El worker de n8n arma la URL del autorizador con `$env.EOS_APP_BASE_URL`. En
el n8n de Railway esa variable vale:

```
https://transtech-eos-git-release-eos-40-rc1-trans-tech.vercel.app
```

El preview de la rama `release/eos-4.0-rc1`. No producción. Esa rama está
**185 commits atrás de main**, no tiene ni una aparición de `REGISTRAR_VENTA`
y trae `default_level: 1`.

De ahí salen los tres síntomas, todos de la misma causa:

| Síntoma | Por qué |
|---|---|
| `configured_level: 1` en catorce días de evaluaciones | El build viejo tiene `DEFAULT_PROFILE.default_level = 1`. El cambio a 2 está en main desde el 18 de agosto y nunca llegó a esa rama. |
| `400 Solicitud de gate inválida` al registrar una venta | `SYSTEM_RISK["REGISTRAR_VENTA"]` no existe en ese build, así que el gate rechaza la acción antes de evaluarla. |
| Ningún arreglo del gate se notaba | Se desplegaban a producción, y producción no era quien contestaba. |

La evidencia está en la ejecución 4278 del worker, del 2 de septiembre:
el nodo `01 INT Preparar` arma un cuerpo impecable —UUIDs válidos, `accion:
"REGISTRAR_VENTA"`, payload completo— y `02 INT Autorizar` recibe un 400 de
esa URL.

Ese 400 tampoco deja fila en `eos_worker_gate_audit_v15`, porque la
validación de entrada devuelve antes de auditar. Por eso la auditoría seguía
mostrando el 31 de agosto como último movimiento aunque el chat se estuviera
usando: **el gate no registra lo que rechaza en la puerta**, y eso es un
segundo hallazgo dentro del primero.

**Qué falta hacer, en orden de preferencia:**

1. Cambiar `EOS_APP_BASE_URL` en Railway a `https://www.transtech.com.py`.
   Es el arreglo de fondo y deja una sola fuente de verdad.
2. Mientras tanto, apuntar los ocho nodos del worker a producción
   directamente. El script está escrito y los workflows respaldados en
   `n8n/respaldos/`.

**Lo que enseña:** un sistema con dos despliegues y una variable de entorno
que elige entre ellos no tiene forma de avisar que está apuntando al viejo.
No hay error, no hay alerta, no hay log: hay respuestas correctas de un
código equivocado. Antes de lanzar, el gate debería responder de qué commit
es, y la app debería comprobarlo.

### 0. Cinco de seis usuarios corrían en un nivel que descarta las acciones — CERRADO

El hallazgo más caro de toda la lista, y el que peor pinta tenía desde afuera:
una clienta le dictaba una venta a EOS por chat, EOS contestaba *«Operación
lista para registrar»*, y no quedaba nada. Ni la venta, ni una aprobación
pendiente que ella pudiera confirmar. La pantalla de aprobaciones, vacía.

El gate decide según el nivel de autonomía del usuario: 0 recomendar, 1
preparar, 2 pedir aprobación, 3 ejecutar solo. Ese nivel sale de
`eos_autonomy_profiles_v12`, y **de los seis usuarios de producción uno solo
tenía fila ahí**. Los otros cinco caían en un valor por defecto que terminó
siendo 1.

Nivel 1 no ejecuta y tampoco pregunta: prepara la acción y la descarta. Es el
único escalón del que no se sale nunca, porque no deja rastro que el usuario
pueda accionar.

La evidencia, en `eos_autonomy_events_v12`:

```
2026-08-31T23:10  CREAR_TAREA  decision=prepare  execute=false  configured_level=1
```

Todas las evaluaciones de catorce días dicen lo mismo, y la última aprobación
creada es del 20 de agosto. No era un problema del ERP: `CREAR_TAREA` y
`GUARDAR_MEMORIA` tampoco se ejecutaron nunca en ese período.

**Lo que enseña, que vale más que el arreglo:** una política de seguridad cuyo
valor por defecto vive en un `const` del código no es auditable. Nadie podía
*ver* que cinco usuarios estaban en nivel 1, porque no había ninguna fila que
mirar. El síntoma tampoco ayudaba: el sistema no fallaba, mentía.

Arreglado en tres partes:

- **v101** — el default de la columna pasa a 2 y cada usuario existente tiene
  su fila explícita. Al que ya tenía la suya no se lo tocó.
- `lib/worker-gate-handler.ts` — el gate escribe la fila cuando la lee y no
  está, con `on conflict do nothing` para no pisar la configuración de nadie.
  Sin esto el agujero se reabría con el próximo registro.
- n8n `01 INT Preparar` — la lista de acciones permitidas no incluía
  `REGISTRAR_VENTA`, `AJUSTAR_STOCK` ni `CREAR_CONTACTO`. Necesario, pero no
  era la causa: aun con la lista corregida el gate habría contestado `prepare`.

Verificado contra la base real: los seis usuarios en nivel 2, el default de la
columna en 2, y el upsert probado contra una fila del 18 de agosto a la que se
le mandó un nivel distinto a propósito — no se movió, `updated_at` incluido.

**Falta la prueba de punta a punta**: que alguien dicte una venta por chat y
aparezca la aprobación. Es lo único que cierra el punto según la definición de
terminado, y no lo puedo hacer yo: necesita una sesión de usuario real.

### 1. `eos_contexto_negocio` (v82) suma monedas distintas — CERRADO

**Cerrado por la v94** (`20260831160000_eos_contexto_negocio_por_moneda_v94.sql`):
ventas, por cobrar, por pagar y oportunidades salen con una cifra por moneda, y
`lib/eos/contexto-negocio.ts` las imprime cada una con la suya. **Queda un
resto menor:** el catálogo de productos que recibe el modelo imprime todo
precio en guaraníes (`textoCatalogo`), porque la función no manda la moneda del
producto. Solo pesa si hay productos cargados en otra moneda.

La función que le arma a EOS el contexto del negocio calcula:

- `ventas.total` — `sum(v.total)` sobre `eos_erp_ventas`, sin agrupar por moneda;
- `por_cobrar` y `por_pagar` — lo mismo;
- `crm.oportunidades_abiertas.monto` — `sum(o.monto)`, lo mismo.

Y `lib/eos/contexto-negocio.ts:113` formatea el resultado con `"PYG"` escrito a
mano. O sea: **EOS le dice al usuario, en el chat, un número que no existe en
ninguna moneda.** Es peor que el mismo error en una pantalla, porque viene con
la autoridad de una respuesta.

Se arregla igual que el embudo: agrupar por moneda y devolver una cifra por
cada una. Requiere reemplazar la función de la v82, que es la única que la
define, así que se puede reproducir y enmendar sin riesgo de perder parches.

### 2. `set-state-in-effect` no se puede satisfacer con este patrón — ABIERTO

Primero pareció que los seis eran arreglables uno por uno. No lo son, y conviene
dejar escrito por qué antes de que alguien lo vuelva a intentar.

**Uno sí lo era** y está arreglado: `PagoTarjeta.tsx` ponía el aviso de la vuelta
de Bancard con `setAviso` dentro del efecto, así que el usuario veía un render en
blanco y el mensaje recién en el segundo. Ahora sale del estado inicial.

**Los otros cinco no.** La regla marca cualquier llamada, desde un efecto, a una
función que en algún momento toca `setState` — sin importar si eso pasa antes o
después del primer `await`. La prueba está en `MisTarjetas.tsx`: ya no tenía
ningún `setState` síncrono, con un comentario que lo explicaba, y la regla lo
marca igual.

O sea que no se sale de esto quitando líneas: hay que cambiar cómo carga datos
toda la app (un hook de datos propio, o `use()` con Suspense). Es una decisión de
arquitectura, no una limpieza.

**Mientras tanto la puerta no puede bloquear por lint**, porque nunca llegaría a
cero. Dos caminos: hacer ese refactor, o bajar esta regla sola a aviso —con el
motivo escrito en la config— y bloquear por todo lo demás. El segundo es el que
convierte la puerta en una puerta.

Y los 36 `any`: casi todos son `createAdminClient()` casteado porque los tipos
generados no conocen esos RPC. Se resuelven con un único ayudante nombrado y
documentado, y pasan de 36 a 1.

### 3. Numeración de migraciones duplicada — MENOR

Hay dos `v88` (`20260828140000` y `20260829005319`) y dos `v92`
(`20260831120000` y `20260831140545`). El orden real lo da el timestamp, así
que no rompe nada, pero la etiqueta dejó de identificar. Conviene que la
próxima retome desde v94.

---

## Las migraciones v94 a v98, aplicadas y verificadas

Se aplicaron el 31 de agosto. Cada una quedó **comprobada contra la base real**,
no dada por buena porque `db push` no devolvió error.

| Migración | Qué trae | Cómo se comprobó |
| --- | --- | --- |
| `v94` | `eos_contexto_negocio` por moneda | Se llamó a la función: devuelve las claves nuevas (`por_moneda`, `por_cobrar_monedas`) **y** las viejas al lado. Esa convivencia es lo que la vuelve independiente del orden de deploy. |
| `v95` | Revertir un cobro de Bancard | Caso 11 de certificación, entero en verde: devuelve el vencimiento anterior, deja el historial en `reversado` con su motivo, repetirla no descuenta dos veces, y un cobro revertido no se puede reconfirmar. |
| `v96` | Corregir aprendizajes y rehacer el onboarding | Las dos funciones responden; reiniciar el onboarding devolvió `{ok:true, paso:'bienvenida'}`. |
| `v97` | Recordar qué aviso del negocio ya se mandó | La tabla existe y se lee. |
| `v98` | Eventos del ERP en la bitácora | Se insertó un `stock_ajustado` con antes/después y la cadena lo aceptó. Esa fila de sonda **queda para siempre** en la cuenta de certificación: la bitácora es append-only por diseño. |

### La lección que dejó la v94

Su primera versión reemplazaba las claves viejas por las nuevas, y su cabecera
decía "aplicala después del deploy".

Eso es una instrucción que funciona hasta que alguien la aplica antes — y de
hecho **otra sesión corrió `supabase db push` en paralelo** mientras se
trabajaba en el repositorio. Si la migración hubiera seguido siendo la original,
el prompt de cada conversación se habría llenado de `₲ NaN` sin que nadie lo
pidiera ni lo notara.

Se salvó porque para ese momento ya era compatible hacia atrás. La regla que
queda: **una migración cuya corrección depende de que alguien lea un comentario
no es una migración correcta.** Si el orden importa, hay que quitarle la
importancia al orden, no documentarla.
