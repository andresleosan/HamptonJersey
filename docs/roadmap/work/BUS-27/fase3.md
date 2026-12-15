# BUS-27 y BUS-09 · Fase 3: la lectura del mercado en el Hermes de Hampton

Plan del 15-dic-2026. Ejecuta la fase 3 del [plan de la conexión](../agent/plan-conexion-hermes.md) (decisión 11 de Luis, 9-dic) con la recomendación del [diagnóstico](diagnostico.md): los lectores de código ya escritos, ejecutados en el servidor propio.

## Qué se construye

- `hermes/lector-mercado.mjs`. Es un programa fijo: no usa modelo y no tiene la llave de la puerta. Cada 30 minutos pide al custodio del mercado (`hermes/mercado.mjs`, ya instalado) los canales del día.
  - Lee cada canal con el lector de código de la app (`server/market-readers/`). Las páginas pasan por squid y solo se abren las del canal revisado, con su intervalo mínimo entre páginas (nunca menos de 60 s).
  - Entrega al custodio el canal entero: las páginas leídas y sus anuncios.
  - El custodio comprueba cada anuncio contra la página en vivo y lo pasa a la app, como hoy.
- Los lectores dejan de depender del resto del servidor: `SourceReadError` pasa a su propio archivo. Así se copian tal cual al contenedor.
- El kit de instalación va en `/root/hampton-hermes/fase3/`, que es privado y está fuera del repositorio. Incluye:
  - un servicio nuevo en `compose.yaml`;
  - la IP del servicio en squid, con los dominios del piloto;
  - una copia de la llave con la que se llama al custodio, legible solo por el usuario del lector.
  
  Lo instala Luis, paso a paso.

## Decisiones (con su fuente)

- **Sin modelo.** Los tres canales del piloto (`HERMES_MARKET_SOURCES`) tienen lector de código, y ese código funciona desde el VPS (diagnóstico del 8-dic). El modelo solo hará falta para canales sin lector, que serán otra tanda.
- **El contrato estrecho del custodio.** La [regla de fichas archivadas](../../../fichas-archivadas.md) (26-nov y 3-dic) también nombra a los lectores. Aquí se aplica a los paquetes del archivo, no a la lectura nocturna, por dos fuentes posteriores a ella: el criterio de BUS-27 (8-dic: «nunca fotos ni datos de personas») y la decisión de Luis del 9-dic (los mismos lectores, en el Hermes dedicado). La lectura nocturna mantiene el contrato de BUS-09: el custodio solo deja pasar lo que puede comprobar en la página. Si Luis quiere fichas completas con fotos, es otra tanda.
- **Una entrega por canal leído.** Un canal leído se entrega una sola vez al día. Antes de informar un fallo se intenta tres veces, el valor por defecto aceptado el 9-dic. La app vuelve a ofrecer un canal fallido en las rondas siguientes, hasta 3 fallos al día (`MAX_FAILURES`). Si el acceso se deniega, el canal queda bloqueado ese día.
- **La llave se copia, no se cambia.** El custodio admite una sola llave de llamada. El lector lee una copia en un archivo de su propio usuario, así que no hace falta reiniciar el custodio. Hermes 2 conserva la suya hasta que Luis lo retire, tras las dos noches; entonces se cambia la llave. Fuente: la opción más simple y reversible, en el orden del paso 3 de «Cómo se acepta».
- **Parroquia vacía si no es válida.** Si la parroquia no es una de las 12, se entrega vacía, para que el custodio no descarte el anuncio entero.

## Cómo se acepta

1. **Pruebas locales.** El programa se prueba junto al custodio real con páginas de ejemplo de los tres formatos: el HTML de Gaudin, el RSS y el mapa del sitio de Keys, y el JSON de Finders Keepers. Los anuncios deben pasar la comprobación literal del custodio.
2. **Primera noche.** Con el programa ya instalado por Luis, el custodio registra entregados los canales del piloto y la app guarda sus anuncios.
3. **Dos noches cotejadas.** Se cotejan como pide el [cotejo del piloto](../BUS-09/cotejo-piloto.md). Después, Luis quita `hampton-mercado` de Hermes 2 y su red con el custodio.

## Ensayo con páginas reales (15-dic-2026)

- El programa leyó los cuatro canales del piloto en sus webs, desde el VPS y sin pasar por squid, con el agente de la app y 300 s entre peticiones a una misma web. El custodio real comprobó después cada entrega contra esas mismas páginas guardadas, con una puerta de la app simulada.
- Resultado con el código actual: los cuatro canales aceptados y 0 anuncios rechazados.
  - Finders Keepers: 3 páginas y 25 anuncios. El feed tiene 26; el que falta es un local comercial.
  - Gaudin alquiler: 2 páginas y 15 anuncios.
  - Gaudin venta: 16 páginas y 149 anuncios.
  - Keys: el mapa del sitio y el RSS, con 15 anuncios.
- La primera pasada usó el código de antes del arreglo del precio literal y el custodio rechazó entero Gaudin alquiler (`price_not_on_page`). Es el caso que cubre la prueba de integración con `<abbr>pcm</abbr>`.
- Una noche dura unas 3 h y media. Cada página de Gaudin pasa por una redirección a `www.`, y cada salto respeta el intervalo del canal. La ventana va de la 01:00 a las 20:00 de Jersey.
- Cuadre de cada ficha con las páginas guardadas:
  - Gaudin alquiler: 17 fichas; entran 15 y quedan fuera 2 «Let Agreed».
  - Gaudin venta: 184 fichas; entran 149. Quedan fuera 11 «Sold», 22 «Under Offer» y 2 «0 bed Property» sin tipo en el enlace, probablemente locales. La página 16 no enlaza a otra.
  - Keys: 15 de 15. Finders Keepers: 25 de 26 (uno comercial).
  - Un sondeo de esa mañana había contado 3 fichas y ninguna página más en Gaudin venta. Estaba mal: la página 1 tiene 12 fichas y enlaza a la 2.
- Límite conocido: Gaudin venta ocupa 16 de las 19 páginas que admite una entrega. Si crece por encima, el canal se informa como `invalid_response` y no entra nada de él. Queda en MEJORAS.

## Puesta en marcha

- Antes de arrancar, una prueba con el usuario, las IP y la llave del lector comprueba el custodio y squid, sin entregar nada. Está en el kit.
- El lector arranca a partir de la 01:15 de Jersey, cuando la app ya abrió la pasada del día. Una pasada sigue abierta hasta la 01:00 del día siguiente: arrancado de día, el lector leería la de hoy. Una agencia podría entonces cambiar un anuncio entre la lectura y la comprobación del custodio, y el canal entero se descartaría.
- Mientras Hermes 2 conserve la llave, cada noche se atribuye con el registro del propio lector, porque el del custodio no distingue quién entrega.

## Fuera de alcance

- Canales sin lector de código.
- Fotos.
- La página Channels.
- Avisos por Telegram.
