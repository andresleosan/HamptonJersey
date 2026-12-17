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
- **Cómo se miró.** El 17-dic se leyeron una o dos páginas de cada web, con el agente de la app y 5 minutos entre peticiones a una misma web. Hubo dos fallos míos:
  - Hunt, Slomans, Fine & Country y Broadlands recibieron sus dos primeras peticiones con uno o dos minutos de diferencia.
  - Siete webs recibieron una petición con una dirección mal formada, que dio 404.
- **Segunda mirada, el 17-dic por la tarde.** Se volvieron a mirar Hunt, Slomans, Dandara, Maillard y Rolland, también a 5 minutos por web:
  - de Hunt, su feed y su página 2;
  - de Dandara, el feed de Jersey;
  - de Maillard, su JavaScript;
  - de Slomans, dos tramos de precio, el alquiler y una ficha, para saber qué es cada icono;
  - de Rolland, la página del feed después de la última.

## Resultado

| Agencia, de más a menos fichas | ¿Se lee hoy? | Por qué |
| --- | --- | --- |
| Hunt Estates | No | Por GET solo salen 12 casas por tipo; las demás llegan con «Load More», que es una petición POST. Su página 2 (`/properties/type/sale/page/2/`) da 404, y su feed (`/properties/feed/`) no lleva precios. |
| Broadlands | No | Sus dos rutas revisadas ya no sirven: `/properties` redirige a `/sales/property-for-sale`, fuera de la ruta, y `/rent` da 404. |
| Fine & Country Jersey | No | El precio va partido por etiquetas (`£</span>…`), así que el custodio no lo encuentra escrito tal cual. |
| Slomans | **Sí, por tramos de precio** | `/buy` y `/rent` muestran 12 casas; las demás llegan con «Load More» (Livewire, POST). Su buscador filtra por precio con GET (`?minprice=…&maxprice=…`), y cada página declara su total en el estado de Livewire; el orden por precio no se aplica por GET. El lector parte cada índice en tramos hasta que cada uno cabe en una página. El 17-dic, en 10 páginas: en venta las 34 casas que declara la web, de las que entran 29 (fuera 2 «Sale Agreed», 2 «Under Offer» y una sin dormitorios, de tipo «Other»); en alquiler las 17, de las que entran las 5 «To Let» (12 «Let Agreed»). |
| Le Maistre Estates | **Sí** | Venta y alquiler, 12 por página (`?start=12`). En venta había 37 fichas: entran 15, y 22 llevan el cartel «Sold STC». El cartel «New» no deja fuera la ficha. Ese día no había alquileres. |
| Maillard & Co | No | Los anuncios llegan por una petición POST a `/api` (GraphQL); en el HTML solo están los filtros. |
| Sarre & Co | No | Lo mismo que Maillard (misma plataforma). |
| Dandara Rentals | No | El precio va partido por etiquetas, como en Fine & Country. Su feed de Jersey (`/location/jersey/feed/`) no siempre lleva el precio en el texto. |
| Columbia Estates | **Sí** | Todas las fichas en `/listings`, en una página: entran 9 pisos de alquiler y quedan fuera 8 locales y plazas de parking. |
| Bricks & Mortar Jersey | **Sí, solo ventas** | Las 15 fichas de `/view-properties/`: entran 10. Quedan fuera 2 en Chipre, una casa de huéspedes, un edificio de habitaciones y una inversión de varias unidades. Una ficha solo entra si su título termina en una de las 12 parroquias, porque la web marca las de Chipre como St Helier. Hoy no publica alquileres: su búsqueda de alquiler (`/search-results/?department=residential-lettings`) no da ninguno. |
| Atelier Property | **Sí** | Las 14 casas en una página (`/properties/`): entran 13 y 1 SSTC queda fuera. Hoy no tiene fichas en el archivo; entra porque su web se lee entera. |
| Property Store Jersey | No | `psj.je` redirige a otro dominio (`propertystorejersey.com`), que no está revisado. |
| Rolland Estates | **Sí, juntando dos páginas** | `/properties/` muestra sus 24 fichas (17 en venta) y dice cuáles están vendidas, pero cada precio queda más cerca del enlace de la ficha siguiente que del suyo: con esa página sola, el custodio rechazaría 15 de los 17. Su feed (`/properties/feed/`, 10 por página) pone el precio justo después de su enlace. El lector toma el estado de la primera y solo da una casa si el feed tiene su enlace con el mismo precio: entran 16. La otra no está en el feed. `/lettings/` es la página de servicios para propietarios, sin anuncios, y el mapa (`/map-search/`) no dice qué casas están vendidas. |
| Harding Green | No | No es una agencia de Jersey: su portada lista propiedades internacionales y nombra Jersey una sola vez. |

## Qué se construye

- Un lector por agencia en `server/market-readers/`, con pruebas de HTML sintético. Cada uno se probó además sobre sus páginas reales del 17-dic, con el custodio real, sin rechazos.
- La parroquia, cuando la ficha no la trae aparte, es la última parte del título si es una de las 12 (`parish.js`). Un camino o un pueblo con nombre de parroquia («La Grande Route de St Martin», «St Aubin») no cuenta, y entonces queda vacía.
- Rolland lee dos clases de página, como Keys: su lista dice qué casas están en venta y su feed ata cada precio a su enlace. La página del feed después de la última responde 404 con un feed vacío, y el lector la toma como el final.
- Slomans se lee por tramos de precio:
  - cada tramo con más de 12 casas se parte por los precios de las casas que muestra;
  - si las casas vistas no suman el total que declara la web, el canal entero falla;
  - la web pone las casas sin precio («POA») en el tramo más bajo, así que también cuentan (el 17-dic, una «Under Offer» en el tramo de 0 a 289.000 £).
- Ningún lector entrega una parte como si fuera el todo (revisión independiente del 17-dic):
  - Le Maistre y Columbia comprueban el recuento que escribe la propia web («Results 13 - 24 of 37», «Showing 17 of 17»).
  - Atelier, Bricks y Rolland fallan si no leen ninguna ficha, o si la lista sigue más allá de las páginas que pueden pedir.
  - Rolland falla también si su feed tiene menos de la mitad de las casas de su lista.
- Quedan fuera, además:
  - en Rolland, las fichas del departamento comercial;
  - en Atelier, las «Reserved», las «Offer Accepted» y las tiendas.
- Los lectores **no se registran todavía** en `READER_FACTORIES`. El barrido de la app (`server/jobs.js`) usa los mismos lectores y empezaría a leer esas webs desde Cloudflare, donde Luis decidió que no se lea (9-dic: «en el Hermes dedicado»).

## Activación, después de las dos noches del piloto

1. La revisión independiente del diff de los lectores se hizo el 17-dic (evidencia en BUS-27), porque leen precios que llegan a los matches. Lo que encontró en los lectores de la tanda está arreglado. Faltan cuatro arreglos en `gaudin.js`, que se hacen antes de copiarlo al kit; es el lector del piloto y no se toca mientras dura el cotejo:
   - Un precio doble («£350 pw (£1,517 pcm)») sale solo como el primero con su unidad. Si la web lo escribiera sin etiquetas, la puerta de la app leería «pcm» y apuntaría £350 al mes. Hoy escribe la unidad con etiquetas y no pasa.
   - «Reserved» y «Offer accepted» cuentan como ocupadas.
   - «No es vivienda» se decide por el tipo de la ficha, no por su enlace. Hoy quedan fuera casas cuyo enlace dice «les-landes» o «island».
   - Una página en la que no entra ninguna casa no termina la lectura si hay página siguiente.

   Entra también el arreglo del 17-dic, que lee los enlaces que empiezan por la operación si la ficha muestra dormitorios.
2. En un mismo commit:
   - registrar los lectores en `server/market-readers/index.js`;
   - añadir sus fuentes a `HERMES_MARKET_SOURCES` en los dos `wrangler.toml`.
3. Luis, guiado paso a paso, en la misma sesión en que retira Hermes 2:
   - copiar los lectores al kit del lector, `gaudin.js` incluido;
   - añadir los dominios a squid, tanto para el lector como para el custodio;
   - reiniciar el lector y hacer la prueba previa.
4. A la noche siguiente se comprueba el criterio de BUS-27: cada canal leído entero en producción, con sus anuncios y su fecha.

## Las demás, en otra tanda

- **Broadlands y Property Store.** Revisar en Market inventory las rutas nuevas de Broadlands y el dominio nuevo de Property Store. Es una decisión de la revisión de canales (BUS-19).
- **Fine & Country y Dandara.** Que el custodio compare el precio sin las etiquetas que lo parten. Es un cambio del custodio, que hoy las conserva a propósito, y necesita su propia prueba y volver a instalarlo.
- **Hunt, Maillard y Sarre.** Necesitan un navegador o un contrato que admita sus peticiones POST: el «Load More» de Hunt y la API de Maillard y Sarre. Es la tanda de canales sin lector de código ([fase 3](fase3.md), fuera de alcance).
