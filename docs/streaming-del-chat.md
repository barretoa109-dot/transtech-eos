# Respuesta en streaming del chat

El chat puede mostrar la respuesta de EOS mientras se escribe, en vez de
esperar a que termine: arriba «Pensando…» con brillo y después el texto
entrando con un fundido (estilo Grok). **No se muestran pasos intermedios**
(el dueño los probó en producción el 03/12/2026 y no le gustaron).

## Cómo se prende

**`EOS_STREAMING=1`** en Vercel. Sin esa variable no cambia nada: la app pide el
stream, el servidor contesta el JSON de siempre y el chat se ve como antes.
Este documento no dice si está prendida: no se ve desde una sesión de trabajo.
Preguntá, o mirá en el chat si aparece «Pensando…».

Solo hay texto en vivo en los turnos que atiende el gateway en TypeScript
(`npm run go` dice qué etapa). Un turno que sigue en n8n manda los pasos y
después la respuesta entera, igual que hoy.

## Cómo funciona

1. La app manda `stream: true` en el cuerpo de `POST /api/eos`.
2. Con la bandera, el servidor contesta `text/event-stream` con cuatro tipos de
   evento (`lib/eos/stream-eventos.ts`): `paso`, `texto`, `reiniciar` y `final`.
3. `conversar` llama a OpenAI con `stream: true`. El modelo escribe un JSON
   (`{"respuesta": "...", "acciones": [...]}`); `crearExtractorDeRespuesta`
   (`lib/eos/stream-respuesta.ts`) saca solo el texto de `respuesta`.
4. El evento `final` trae el mismo cuerpo y estado HTTP que el JSON de siempre.
   **Es lo único que cuenta**: lo anterior es una vista previa y se reemplaza.

## Qué no cambia

- El buzón (`guardarRespuesta`) se escribe antes del `final`, igual que antes.
  Si el teléfono corta la conexión, el trabajo sigue y la app recupera la
  respuesta de `/api/eos/resultado`.
- Cupo, tope de uso, historial, acciones y facturación: mismo camino.
- Si el stream se corta antes del `final`, la app lo trata como un corte de red.

## Los pasos

El servidor sigue emitiendo eventos `paso` (mensaje recibido, contexto leído,
búsqueda web, ejecución de acciones), pero la pantalla **no los dibuja**: solo
le sirven para saber que el streaming está andando y mostrar «Pensando…» desde
el primer momento (`EstadoEnVivo.activo`). Si algún día se quieren mostrar,
solo falta dibujarlos en `RespuestaEnVivo`.

## `reiniciar`

Se emite cuando el texto que se mostró no va a ser la respuesta: el modelo
barato pidió una acción y el turno se rehace con otro, el modelo pidió buscar en
la web, o el turno sigue en n8n. El cliente borra el texto que se había mostrado.

## La vista en vivo se va junto con la burbuja final

`useChat` apaga la vista en vivo en el mismo momento en que agrega la respuesta
final al historial, no al terminar todo el turno. Antes se apagaba después de
recargar el briefing, y mientras tanto la respuesta se veía dos veces (la
burbuja y, debajo, la vista previa con «Pensó N s»). Caso real, 04/12/2026.

## Pendiente de probar en producción

- Que Vercel entregue los pedazos sin juntarlos (la ruta manda `no-transform`).
- Cómo se comporta el stream dentro de la app nativa (WebView de iOS/Android).
