# BUS-27 · Primera tanda de lectores nuevos

17-dic-2026. Paso 3 del [plan](plan.md), con la regla de Luis del 8-dic ([reunión del 4-dic](../reunion-2026-12-04/plan.md)): lectores por tandas para los canales permitidos, empezando por las agencias con más propiedades.

## Cómo se eligió

- **Candidatas.** Los canales de lectura automática que la pasada diaria marca «sin lector»: 57 el 17-dic.
- **Orden.** Las agencias con más fichas en el archivo (Advertisers) van primero. Las cifras se quedan en producción.
- **Condición.** Solo entra una web que cumple el contrato del custodio ([fase 3](fase3.md)):
  - páginas que se leen por GET bajo la ruta revisada;
  - el enlace y el precio de cada casa escritos tal cual en el HTML;
  - solo viviendas;
  - como mucho 19 páginas por canal.
- **Cómo se miró.** El 17-dic se leyó una página de cada web, con el agente de la app y 5 minutos entre peticiones a una misma web.

## Resultado

| Agencia, de más a menos fichas | ¿Se lee hoy? | Por qué |
| --- | --- | --- |
| Hunt Estates | No | Por GET solo salen 12 casas por tipo; las demás llegan con «Load More», que es una petición POST. |
| Broadlands | No | Sus dos rutas revisadas ya no sirven: `/properties` redirige a `/sales/property-for-sale`, fuera de la ruta, y `/rent` da 404. |
| Fine & Country Jersey | No | El precio va partido por etiquetas (`£</span>…`), así que el custodio no lo encuentra escrito tal cual. |
| Slomans | No | Por GET salen 12 de las 34 casas en venta; las demás llegan con «Load More» (Livewire, POST). |
| Le Maistre Estates | **Sí** | Venta y alquiler, 12 por página (`?start=12`). Lo que lleva el cartel «Sold STC» queda fuera. |
| Maillard & Co | No | Los anuncios se cargan con JavaScript; en el HTML solo están los filtros. |
| Sarre & Co | No | Lo mismo que Maillard (misma plataforma). |
| Dandara Rentals | No | El precio va partido por etiquetas, como en Fine & Country. |
| Columbia Estates | **Sí** | Todas las fichas en `/listings`, en una página. Entran los pisos de alquiler; quedan fuera los locales y las plazas de parking. |
| Bricks & Mortar Jersey | **Sí** | Las fichas de `/view-properties/`, con su disponibilidad y su departamento en la propia ficha. |
| Atelier Property | **Sí** | Las 14 casas en una página (`/properties/`). Hoy no tiene fichas en el archivo, pero es la siguiente por anuncios vivos. |

## Qué se construye

- Un lector por agencia en `server/market-readers/`, con pruebas de HTML sintético. Cada uno se probó además sobre su página real del 17-dic, con el custodio real, sin rechazos.
- Los lectores **no se registran todavía** en `READER_FACTORIES`. El barrido de la app (`server/jobs.js`) usa los mismos lectores y empezaría a leer esas webs desde Cloudflare, donde Luis decidió que no se lea (9-dic: «en el Hermes dedicado»).

## Activación, después de las dos noches del piloto

1. Antes del commit, una revisión independiente del diff de los lectores: leen precios que llegan a los matches.
2. En un mismo commit:
   - registrar los lectores en `server/market-readers/index.js`;
   - añadir sus fuentes a `HERMES_MARKET_SOURCES` en los dos `wrangler.toml`.
3. Luis, guiado paso a paso, en la misma sesión en que retira Hermes 2:
   - copiar los lectores al kit del lector;
   - añadir los dominios a squid, tanto para el lector como para el custodio;
   - reiniciar el lector y hacer la prueba previa.
4. A la noche siguiente se comprueba el criterio de BUS-27: cada canal leído entero en producción, con sus anuncios y su fecha.

## Las demás, en otra tanda

- **Broadlands.** Revisar en Market inventory sus rutas nuevas. Es una decisión de la revisión de canales (BUS-19).
- **Fine & Country y Dandara.** Que el custodio compare el precio sin las etiquetas que lo parten. Es un cambio del custodio, que hoy las conserva a propósito, y necesita su propia prueba y volver a instalarlo.
- **Hunt, Slomans, Maillard y Sarre.** Necesitan un navegador o un contrato que admita la petición de «Load More». Es la tanda de canales sin lector de código ([fase 3](fase3.md), fuera de alcance).
