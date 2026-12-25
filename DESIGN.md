# Diseño de Hampton Estates Jersey

Dos superficies, dos aspectos: la **web pública** (parte 1) y el **panel** `/admin` (parte 2). Desde diciembre de 2026 no comparten paleta ni letra, y `tests/design.test.js` vigila cada una por su lado. Todo texto visible va en inglés británico; este documento explica en español.

# 1. La web pública

## La idea: doce parroquias
*El mar se queda, la tierra pasa.* El azul del papel de cartas de la agencia guarda lo que tiene que estar a la vista: dónde, cuánto, quién. Lo claro es lo que se lee. Y cada casa lleva por delante lo primero que pregunta un isleño: su parroquia.

## Las reglas
1. **Una página es mar o tierra.** Cada franja a todo el ancho lleva `.sea` o `.land`; esas dos clases fijan los colores de todo lo que hay encima (`--bg --fg --soft --rule --btn --btn-fg --here --chart`). Ninguna regla dice «sobre azul»: usa esas variables. Lo que no lleva fondo es tierra.
2. **Un solo corte**: un tercio que se queda y dos que pasan (`.split`). Por debajo de 900 px, el mar pasa de estar al lado a estar arriba y abajo.
3. **La parroquia es el titular en portada y listado; el nombre propio, en la ficha.** Nunca los dos en grande a la vez.
4. **El granito (`--granite`) solo dice «aquí»**: la parroquia encendida, el punto bajo la página del menú en la que estás y el botón, y solo sobre el mar. En tierra, las dos cosas son azules. Nunca es color de texto ni tiñe un bloque.
5. **La isla, dos veces por página como mucho**: una que trabaja y la del pie.
6. **La cursiva (`.voice`) es la agencia hablando, y solo en el mar.** En tierra se dan datos, en recta.
7. **Un botón sólido por pantalla.** Lo demás son palabras con una raya debajo (`.btn.ghost`, `.link`).
8. **Esquinas rectas, sin sombras, sin degradados.** Cambios de color de 0,2 s y un solo viaje: la foto de la casa que se pulsa va a su ficha, y vuelve (`travel()`, en `index.html`; 0,35 s, y sin soporte o con movimiento reducido el cambio es inmediato).

## Dónde está cada cosa
| Archivo | Qué lleva |
|---|---|
| `site/base.css` | Valores y piezas comunes. La primera hoja de todas las páginas; `site/404.html` la enlaza |
| `site/home.css`, `catalog.css`, `listing.css` | Portada, listado, ficha. Solo en la app (`data-app`); las categorías piden además `catalog.css` |
| `site/catalog.js` | Lo que el listado hace en el navegador: encender la parroquia que se lee y volver a dibujar la lista al filtrar, conservando las casas que siguen. `/properties` y las categorías |
| `site/content.css` | Páginas de texto (`data-content`) |
| `site/chapters.js` | En una página por capítulos: la barra dice el que se está leyendo, enseña la casa del logotipo al pegarse arriba y calla su botón cuando hay otro igual a la vista |
| `site/cover.js` | La casa del dueño que abre `/sell`: su nombre a todo lo que da y lo que viaja a la tasación |
| `site/arrival.js` | En `/valuations`, la casa que el dueño nombró en `/sell`, encima del formulario. Se ejecuta antes de dibujarlo: nada salta |
| `site/forms.css` | Campos, reserva, registro, chat. En todas; es la última y gana los empates |
| `site/fields.js` | Lo común a todos los formularios: los errores, el botón que envía, el control antispam y el final |
| `site/lost.js` | En `404.html`, las tres casas más nuevas debajo. Sin él, la página está entera |
| `site/booking.js` | El formulario de visitas: en la ficha, para esa casa; en `/contact#viewing`, para cualquiera |
| `site/index.html` | La cabecera, el pie y el dibujo único del logotipo, la isla (la costa va en curva: aguanta cualquier tamaño) y los iconos. `404.html` lleva una copia; una prueba exige que sea igual |
| `site/presentation.html`, `rental-application.html`, `repair-report.html`; `page()` en `server/saved-searches.js` | Lo que se abre por enlace privado o desde un correo de alertas. Van sueltas: llevan dentro una copia de los valores, los campos y el logotipo (hay prueba de los colores y del logotipo); los errores son los de `fields.js`. Si cambian en `base.css` o `forms.css`, cámbialos también aquí |
| `site/pages.js` | Las piezas en HTML. Las usan el servidor y el navegador, y tienen que dar **el mismo HTML**: nada de hora, azar ni ancho de pantalla |

`server/seo.js` mete las hojas dentro de la página al servirla: son archivos aparte para trabajar, no peticiones. Una zona no toca `:root`, `.btn`, `.card` ni otra pieza de la base; sus selectores empiezan por su raíz (`.hero …`, `.catalog …`).

## Valores
Todos son variables de `:root` en `base.css`. Un color, un tamaño o un espacio que no esté ahí no se usa.

| Color | Valor | Para |
|---|---|---|
| `--blue` | #2b6ca3 | El mar. En un negocio, en `/properties/commercial` y en `/sell-a-business`, #1b4a76 (`.trade` en el `body`; lo pone el servidor con `trade`) |
| `--blue-deep` | #1f5485 | Pasar por encima, sobre claro |
| `--blue-chart`, `--chart-light`, `--chart-lit` | #17436a, #c5d3df, #8db2cf | La isla en el mar, en tierra, y una parroquia con casas mientras se lee otra |
| `--blue-ink` | #17436a | La tinta de los retratos y de lo ya vendido |
| `--granite` | #f0c7b8 | «Aquí» |
| `--shore`, `--white` | #f8efeb, #fff | Suelo de lectura; campos y letra sobre el mar |
| `--ink`, `--ink-soft` | #323644, #566274 | Texto y segunda voz en tierra |
| `--line`, `--line-sea` | #d5cbc7, blanco al 35 % | Rayas |
| `--alert` | #a12b1f | Errores de formulario |

Contraste AA medido en las dos paletas (mar y negocio) por la prueba. Dos letras propias, con su licencia en `site/assets/fonts/`: **Land** (Special Gothic, 400 a 600) para todo y **Sea** (Libre Caslon Condensed cursiva) para `.voice`. Un archivo de letra cambiado necesita un nombre nuevo (se guarda un año). Las dos tienen un repuesto con sus mismas medidas: al llegar la buena, nada salta.

| Tamaño | 1440 / 390 px | Para |
|---|---|---|
| `--size-parish`, `--size-group` | 204 / 66, 101 / 58 | Parroquia como titular; sobre sus casas en el listado |
| `--size-voice` | 58 / 36 | La agencia hablando |
| `--size-page`, `--size-side` | 78 / 36, 56 / 40 | El título de una página de texto (en `content.css`): cuando la cruza y cuando vive en una parte de ella |
| `--size-heading`, `--size-title` | 42 / 30, 31 / 24 | Capítulo; nombre en una tarjeta o en una lista (siempre menor que la pregunta que contesta) |
| `--size-lead`, `--size-text`, `--size-data` | 23 / 19, 18 / 17, 17 / 16 | Entradilla; texto; datos y tablas |
| `--size-hint`, `--size-small` | 15, 14 | Ayudas; línea legal. Nada baja de 13 px |

Espacio, de menos a más: `--t0` 4 px dentro de una línea · `--t1` 8 px entre las líneas de una cosa · `--t2` 14 px entre dos cosas · `--t3` 22 px entre dos grupos · `--t4` 30 px entre dos casas · `--gap` 8 px entre fotos de una casa · `--s1` dentro de una pieza · `--s2` entre piezas · `--s3` entre capítulos · `--m` margen de página. `--column` es la línea de texto más larga; `--hit` (44 px), lo mínimo que se toca; `--field` (54 px), alto de campos y botones. En las seis hojas ningún `margin`, `padding` ni `gap` lleva un número suelto (hay prueba): lo que cae entre dos pasos es su suma, `calc(var(--t0) + var(--t2))`. `--m` nunca es menor que la muesca de un teléfono tumbado.

**Tres ejes y ninguno más**: el margen, un tercio de la página más `--s2`, y dos tercios más `--s2`. En ellos empiezan el menú, el texto de `.split`, la segunda columna de `.ledger` y los enlaces del pie. Dentro de una caja con el margen a los lados, el primer tercio es `calc((100% + 2 * var(--m)) / 3 + var(--s2) - var(--m))`.

| Ancho | Qué cambia |
|---|---|
| 1339 o menos | En la portada, el mapa y la lista dejan de ir al lado (`home.css`) |
| 1240 o menos | El menú es un botón. `nav.js` usa el mismo número (hay prueba) |
| 899 o menos | Una columna |
| 759 o menos | El pie pone la dirección encima de las listas: al lado, el correo se partiría |
| 599 o menos | Botones a todo el ancho; las tablas `.stack` se apilan |
| 374 o menos | «Call» en vez del número |
| 319 o menos | En las páginas de texto, también se apilan las tablas de cifras (`content.css`) |
| 259 o menos | Un teléfono con zoom al 200 %: la casa sola, «Call» y «Menu» |

No añadas otros cortes sin motivo escrito.

## Las piezas
Las que tienen función se pintan **solo** con ella; escapan lo que reciben.

| Pieza | Cómo | Cuándo no |
|---|---|---|
| Foto de una casa | `foto(f, "wide" \| "half", {alt, first})` dentro de `<div class="ph">` | Nunca un `<img>` a mano. `first` solo para la única foto que espera la primera pantalla. El original, solo en el visor |
| Tarjeta | `card(p, {place, parish, note, first})`; sus dormitorios, baños y, en alquiler, la categoría, con `keysOf(p)` | Con `parish` solo si la lista no va ya por parroquias. La foto lleva `alt` vacío: el enlace ya dice su nombre. Dentro no se pone nada que se pulse |
| Casas por parroquia | `byParish(PUB)`, `leadHome(PUB)`, `placeOf(p)` | |
| Parroquia | `.parish` con el nombre entero. La «t» volada de Sᵗ la pone la letra: el texto sigue siendo «St Martin» | No escribas `<sup>`: rompe buscadores y lectores |
| La isla | `isla({on, counts, pick, office, label})` y, si es grande, `OSM` al lado | Con `counts`, los nombres miden 13 px o más en cualquier pantalla; en un teléfono, solo los de las parroquias con casas. Sin `label` calla: vale solo si las palabras de al lado ya lo dicen. El crédito del mapa va siempre: está en el pie |
| Encender al elegir | `.lights` alrededor y `data-p="st-helier"` en el enlace o la opción | |
| Nombre de una casa | `nameFit(title)`: `cls` y `style` en el contenedor, `html` en un `<h1>` sin atributos. Una línea acaba justo en el margen derecho y su primera letra cae en el izquierdo (`--lsb`) | Solo en la ficha |
| Una palabra grande de una línea | `style="${fitLine("Friday")}"` y la clase `.flush`: la tinta empieza en el margen; con `font-size: calc(ancho / var(--w))` acaba en el otro. `fitLine(nombre, true)` si es `.parish` | Si puede partirse en dos líneas |
| Palabras que no se separan | `nb(texto)`, en `lib.js`: St y su santo, Le, La o Les y lo que sigue, 42 Bath Street, número y calle, cifra y unidad, día y mes, nombre y apellido. **Ya lo llevan** todo lo que dibujan `pages.js` y `server/content`. Los formularios que pinta el navegador lo escriben a mano | Títulos de búsqueda, descripciones, JSON-LD, direcciones y valores de un campo: ahí, espacio normal |
| Icono | `icono("left")`; los 18 están en `index.html` (`#i-…`), 24 × 24, trazo de 1,7, sin cerrar del todo | Nada de «‹», «×» ni emoji |
| Retrato | `portrait(t)`; `portrait(t, true)` pequeño, junto a su nombre | A más de 400 px de ancho: es lo que mide el archivo |
| Precio | `priceText(p)` | En títulos y descripciones, `titlePrice` |
| Migas | `crumbs([[nombre, ruta], …])` | |
| Lista con rayas | `ledger([[ruta, título, texto], …])` | |
| Botón | `.btn`; segunda opción `.btn.ghost`; en grupo, `.btns` | Dos sólidos en la misma pantalla |
| Enlaces sueltos | `.link`, `.linkbtn` (si es un `<button>`), `.phone-lg` | |
| Texto | `.voice`, `.heading`, `.title`, `.lead`, `.hint`, `.prose` | `.voice` en tierra |
| Datos | `<dl class="facts">`; tablas con `caption` y `th scope`. `.stack` en las de palabras; las de cifras siguen siendo tablas | |
| Personas | `.people`, `.people-say`, `.person`; `.agent-mini` | |
| Avisos | `.notice`, `.confirm`, `.empty` | |
| Elegir una entre varias, en rayas | `.pick`: `input + span`. La calculadora | |
| Una casa nuestra junto a lo que decimos | `homePhoto(p)`; una o dos a todo el ancho con su rótulo, `showing("selling" \| "letting", casas)`. `homesNow(PUB, op)` da las que valen: ni negocios ni la que abre la portada. `/about`, un jardín (`gardenNow`), por el nombre que el personal puso a la foto | La misma foto en más de dos páginas (hay prueba). La foto de un negocio en `/sell-a-business`: su dueño pide discreción |
| Primera pantalla de una guía | `first` en `guide()` (`server/content/guides.js`): la tabla corta, la calculadora o las cuatro cifras. Su cifra en `/guides` sale de `GUIDES` | Una cifra que la guía no explique |
| Tabla de palabras que se compara | `pairs(table(…))`: en el teléfono, el nombre de la fila y debajo sus dos respuestas, con los rótulos de las columnas siempre a la vista | Más de dos columnas que comparar |
| Una guía en un minuto | `inOneMinute([[parte, cifra, qué significa], …])`, lo primero de cada guía | Cifras que la guía no explique |
| Fuente | `src(clave, texto)`: enlaza al documento con su nombre corto y dice si es PDF. La flecha de los enlaces que salen de la web la pone `content.css` | «Government of Jersey» como texto de dos fuentes distintas |
| Índice | `toc` corto (una a tres palabras) en cada apartado. Por capítulos es la barra que se queda arriba; en las demás, una columna o, en el teléfono, una línea que se abre | `index: false` en una página corta |
| Calculadora | `dutyCalculator(pages, precio)`, de `site/duty.js`. Se llega con el precio puesto: `/guides/buying-property-in-jersey?price=675000#calculator`; sus cuentas, `homeDuty(precio, "main" \| "first" \| "other")` | Copiar los tramos en otro sitio |
| Cierre | `band`, en el mar y unido al pie: una frase nuestra en cursiva, pocas palabras y una acción, todo en una pantalla a 1366 × 768; `who`, el retrato de quien atiende, nunca mayor que su archivo (360 × 450) y, en el teléfono, pequeño junto a las palabras; `big`, algo más grande todavía | El teléfono al lado del botón: está justo debajo, en el pie |
| Campo | `.field` con su `label` o `legend`, el control y su `.hint`; las opciones, en `.opts` | Un ejemplo dentro de un campo de cifras o de nombre: parece ya escrito |
| Errores | `formErrors(form).show({campo: "qué hacer"})`: uno solo, bajo su campo y con el foco en él; dos o más, también en una lista arriba, que recibe el foco y se ve | Los globos del navegador (`reportValidity`) |
| Final de un formulario | `thanks(caja, {title, lead, facts, reach, who, next})`: gracias, qué sigue, lo que se pidió, a qué teléfono o correo contestamos y quién. El mismo en los cinco | En el registro, nada que diga si ya conocíamos a esa persona (REG-12) |
| Pie | Bajo en todas: la dirección en una línea con la isla entera al lado y, por debajo de 900 px, sola y de margen a margen; también en pantalla ancha si la página ya tiene una isla en su columna (listado, categorías, registro). En el teléfono, sin rótulos ni horario: firma y se quita. Entero donde está `#team` o `#viewing` (portada, `/about` y `/contact`). Lo decide `base.css`, sin marcar nada. La isla solo se corta contra tierra: tras un cierre en mar (`.closing.sea`) va completa | |
| Página o casa que ya no está | `.lost`; la 404 lleva además `.door`, el número tachado y el nuestro | |
| Tres casas al final de una página | `otherHomes(título, casas)`. En la ficha, si es la única de su clase, `.only-one` | |

`titlePrice`, `headline`, `listingTitle`, `photoAlt` y `copySize` no se cambian: entran en la huella que autoriza una dirección exacta.

## Las páginas por capítulos
`page({chapters: true, …})`, en `server/content/layout.js`. No hay columna azul al lado del texto: el mar que se queda es una barra fina con los nombres de los apartados y la acción de la página (`aside`), y todo lo demás es tierra. Desde 1241 px los nombres van todos en una línea (hay prueba: si no caben, `toc` más corto); por debajo, solo el que se lee, entero, y al tocarlo se abre la lista. La pregunta ocupa el primer tercio y la respuesta los otros dos; desde 1600 px, lo que la acompaña pasa a una tercera columna. Cada apartado usa uno de cuatro moldes, según lo que traiga, y dos seguidos no repiten el mismo (salvo el primero; hay prueba):

| Molde | Se pide con | Para |
|---|---|---|
| Pregunta y respuesta | nada; pasos y tablas, en `body` | Lo que se explica |
| Cifra | `figures: [["3 months", "qué significa"], …]` | Una o dos cifras que son la respuesta, del mismo tamaño y dichas una sola vez: el texto de al lado no las repite. Un signo nuevo se añade a `LETTERS` |
| Lista | `items: [[nombre, texto], …]` o `[nombre, …]` | Lo que se enumera o se compara, en columnas (cuatro, dos y dos). La respuesta dice lo que la lista no puede |
| Voz | `say: "…"` y, si hay, `photo` | Una frase de la agencia, en el mar, con una casa al lado. Una o dos por página |

- Bajo cada pregunta, `answer`: 40 a 60 palabras que se entienden solas (hay prueba).
- Ni una pantalla y media sin foto, color, cara o cifra. En las guías: una casa nuestra entre dos apartados (`homeHere`), la respuesta que es una cifra (`figureRow`), los tramos en barras (`bar`) y «Friday» en pequeño (`.friday.low`).
- **Cada página abre con un gesto suyo** (`opening`): `/sell`, la casa del dueño; `/landlords`, Joshua; `/sell-a-business`, lo que vendemos hoy como una lista de precios; `/about`, los dos y «1982»; `/contact`, el teléfono con los dos encima. La foto del château abre la portada y su ficha, y ninguna más.
- En `/sell`, la parroquia y el nombre que escribe el dueño solo se guardan al pulsar un enlace a la tasación, en esa pestaña: `sessionStorage["hampton-home"] = {parish, name}`. `/valuations` los lee, los borra de ahí en ese momento y abre el formulario con ellos: el nombre a todo lo que da, su parroquia encendida y la dirección empezada (`site/arrival.js`). Nunca van en una dirección.

## La ficha
- **El nombre entero se lee en la primera pantalla**, también en dos líneas y a 1366 × 768: `nameFit` dice cuántas (`--l`) y la foto se queda con el alto que sobra. Antes de dejar mar al lado, una foto apaisada cede hasta un tercio de su alto; las verticales y las de tamaño desconocido no se recortan en pantalla ancha, y en el visor están todas enteras. Su borde izquierdo es siempre el corte. En el teléfono, la cuenta deja además el precio entero encima de la barra (`--under`), y lo que la barra cortaría (la frase, la isla) espera debajo de ella: se ve entero o todavía no (`--free`).
- **Una vertical sola** llena el alto y deja un tercio a su parroquia: la isla se dibuja entera y a la escala que pide esa parroquia (`CLOSE`), y la costa sigue por debajo de los datos.
- **Fotos por compases**: la grande de la apertura y después filas de dos y de tres (`photoRows`). El tamaño baja con el orden: la última nunca va sola. La primera fila va antes de los datos. En el teléfono cada fila se parte en líneas (`phoneLines`): parejas, y una a todo el ancho, que no es la que cierra.
- **Una foto de lado a lado de la pantalla** por ficha (`edgePhoto`, `.edge`), donde acaba la columna azul: solo con seis apaisadas o más de 1.000 px. Es la séptima o, si hay pocas, la de en medio; nunca la última ni una cuyo pie diga que es un baño o un vestidor. Sin ella, la grande es la tercera fila.
- **Las que no han salido**: si quedan seis o más, seis de ellas tomadas a intervalos, en una tira encima de «View all» (`moreHtml`).
- **Cada dato, en un sitio.** Lo primero que se pregunta (`KEY_FACTS`, superficie, quién puede comprar o alquilar, impuesto) va en la columna; lo que el texto ya cuenta no se repite; y si quedan menos de cuatro datos se suman a la columna o al texto y no hay «Property details».
- **Lo que ya dice la columna no se repite en la lista del texto** (`saidBeside`), si todo lo demás que dice esa línea está en el texto.
- **Titular propio**: la primera línea del resumen si se lee como un titular; si no, qué es y dónde. El propio, hasta 80 letras, abre la página en el mar, en cursiva (`.said`); donde no cabe al lado de la foto, es el título del texto (`.told`). Nunca se ven los dos.
- **Desde 1600 px** el texto ocupa tres quintos y su lista los otros dos; en los apartados, el título va en los dos y el texto en los tres.
- **«Book a viewing» es un botón lleno también en la columna**, con la próxima hora debajo.
- **Superficie** (`floorArea`): la fila «Floor area», la suma de las plantas (desde la baja) o la que dice el resumen. Sin cifra, nada.
- **Las otras**: solo las de su clase, la más cercana en precio primero. Si no hay ninguna, se dice y se ofrece el registro.
- La calculadora, solo en viviendas en venta en Jersey: un negocio o una casa fuera tienen otras condiciones. Plegada, ya contesta (`monthly`).
- **El visor** es la única agua casi negra (`#0e1b27`): no tiñe la foto. «View all» abre la hoja de contactos (`sheetHtml`); en las dos vistas, precio y reserva a mano.
- En el teléfono, el chat es un icono dentro de la barra (`placeChat`, en `index.html`): nada flota sobre la página. Desde 600 px se abre al lado y no la bloquea.
- En pantalla ancha, el botón del chat no aparece hasta que el nombre de la casa ha pasado: lo taparía (`.in-sight`).
- Un elemento con `data-next-free` recibe la primera hora libre («Next free viewing: …») cuando llega la disponibilidad. Nunca un festivo de Jersey (`holiday` en `/api/availability`, de `bankHoliday()`), que sí se puede elegir en el formulario: allí, una línea dice qué días con horas libres son festivos.
- Una visita 3D o un vídeo se empiezan y se cierran; antes de empezar se dice a quién se conecta el navegador.

## Los formularios
- Solo se marca lo que se puede dejar: `(optional)`. Lo obligatorio lo dice el campo (`required`) a quien no ve la página; en un grupo de opciones, un `.sr`.
- Lo opcional se puede volver a dejar en blanco: un grupo de una sola opción lleva «Clear» junto a la pregunta (`group`, en `apply.js`). Tiene su sitio guardado y solo se ve con el grupo contestado: al salir no mueve nada.
- Un error solo se dice bajo su campo; si son dos o más, también en la lista de arriba.
- **Se ve qué es cada cosa antes de tocarla:** en lo blanco con una raya debajo se escribe; lo que lleva marco se pulsa, y con un cuadro vacío dentro admite varias. Elegido es siempre azul con la marca.
- **Lo escrito no se pierde nunca:** un fallo se dice junto a lo que falla, con «Your answers are still here», otro intento y el teléfono. Los envíos van con `postForm` (20 segundos como mucho) y `sending`. Si no hubo respuesta, no se invita a repetir algo que quizá llegó: la tasación reutiliza su número, la reserva mira si la hora ya está cogida, el chat busca el mensaje en la conversación y el registro dice que, si ya teníamos la búsqueda, comparamos las dos (REG-12).
- Lo que pide datos encima de un formulario lleva la clase `before` (o es la `.lead`): desaparece con el recibo.
- Un mensaje de fallo se entiende también fuera de su campo, en la lista de arriba: nombra lo que falla («The least cannot be more than the most you would pay») y se da en el paso donde está.
- Un campo, un nombre: «Phone», «Email». Vacío y mal escrito son dos mensajes (`phoneSlip`, `emailSlip`). Donde el servidor exige el prefijo (registro y chat), `areaSlip` dice cuál falta. Un teléfono opcional se puede dejar vacío; si se da, se comprueba.
- Las horas de una visita son las de Jersey y lo dicen a quien tiene otro reloj.

## El registro
- **La columna azul escribe la búsqueda** (`searchWords`, en `apply.js`): cada parte es un enlace a su pregunta, y la isla se enciende con las parroquias. En una columna, la frase se escribe al abrir cada paso, para que nada se mueva bajo el dedo. En el teléfono, del paso 3 al último son dos líneas y «Show it all»: lo que no cabe se quita por partes enteras, desde el final, y acaba en «…»; en el recibo vuelve a leerse entera.
- Las respuestas de una pregunta son una rejilla con tantas columnas como respuestas (`n3`, `n5`…): ninguna queda sola y elegir no mueve nada.
- Lo imprescindible se pregunta una vez, al final del paso 6, y solo de lo ya contestado. Los animales lo son siempre y salen los primeros en «Essential:». En la web no se dice «must-have»: esa palabra es del panel.
- Quitar algo no pide permiso: se hace, se dice y se ofrece «Undo».
- Lo personal no se guarda en la pestaña: cada paso lo dice, y al recargar se vuelve al primero que lo ha perdido.
- Un local no pasa por los pasos de una casa (`home` en `STEPS`).

## El listado
- `/properties` y las tres categorías son la misma pieza, `catalogHtml`: la categoría es el listado con su opción elegida, su `<h1>`, sus migas y, debajo, su texto.
- Las cuatro opciones (Homes for sale, Homes to rent, Businesses for sale, Outside Jersey) se excluyen y se llaman igual en toda la web (`KINDS`). El número es lo que se verá al pulsar, contando los dormitorios elegidos (en negocios no se preguntan). La elegida es blanca, del ancho de las demás y sin marca: la marca es de los formularios. Sin nada elegido no se escribe el total: una casa puede contar en dos. Las tres primeras son «en Jersey»; una casa de huéspedes en venta sale en viviendas y en negocios.
- **Los dos desplegables, solo si la clase tiene más de cinco casas** (`few`), y mientras haya algo elegido en ellos: lo que filtra está a la vista. Van colgados del título: al aparecer o irse no mueven las opciones.
- **En el teléfono, la primera foto de una categoría empieza antes de los 500 px**: ni la última miga ni la cuenta, que ya dicen el título y la casilla blanca.
- En alquiler, si todas las casas tienen categoría y ninguna es «Registered», se dice antes de la primera (`noRegistered`): quien es Entitled for Work Only o Standard no puede alquilar ninguna por su cuenta.
- El registro se pide una vez, al acabar la lista; el texto de la categoría no lo repite.
- En cada parroquia, primero viviendas y luego negocios. Una sola, a lo ancho; las demás, de tres en tres, con las parejas que hagan falta para cerrar todas las filas. Desde trece casas, letra menor y, en el teléfono, la foto al lado.
- Solo las doce parroquias van en grande. Lo demás se nombra en pequeño: «Jersey» cuando falta la parroquia, «Normandy, France» fuera.
- Por debajo de 900 px, una barra baja (`.strip`) acompaña la lista: la isla, la parroquia que se lee y, al abrirla, el salto a las demás. Sin JavaScript también se abre y lleva.
- Ninguna lista vacía calla: dice qué se pidió y no hay, ofrece quitar lo que estorba y el registro, y enseña las tres casas más cercanas.

## La portada
- Foto, fotos, mapa, fotos: una casa abre; dos más con las entradas de quien compra, alquila o busca un negocio; todas, por parroquias, junto a la isla; y otras dos. El dueño tiene su sitio en «And yours?», una vez.
- Las dos fotos grandes las elige `bestFirst`: que llene el hueco, vivienda en venta, y con estrella del panel o un pie que diga que es el exterior. A igualdad, primero las de la isla y luego el orden del panel.
- En el teléfono, cada parroquia es una línea con foto, y las casas alternan una de lado a lado y otra con sus palabras al lado.

## Añadir una página
1. Una entrada nueva en `server/content/` (con `page()` de `layout.js`) y su Function de una línea en `functions/`. Sale sola en el mapa del sitio.
2. Franjas `.sea` y `.land`; un `<h1>` sin atributos; `.split` para lo que se queda y lo que pasa.
3. Piezas de la tabla. Si de verdad falta una, va a `base.css` y aquí; si es de una sola zona, a su hoja.
4. Míralo a 1440, 390, 820, 1920 y 320, con zoom al 200 %, sin JavaScript, sin movimiento y en papel (`@media print` en cada hoja que use fondos o `sticky`).

## Lo que se comprueba siempre
- AA, foco visible (3 px del color del texto), 44 px, 13 px, 320 px sin desborde.
- **Se lee entera sin JavaScript.** Controles nativos primero; ARIA solo donde no llegan.
- Una opción es siempre `input + span`: las pruebas pulsan el `span`.
- Todo dato pasa por `esc()`; direcciones, por su validador (`safeMedia`, `safeHttps`, `embedUrl`). Sin `onclick=` y sin `style=` que no sea una variable (`--w`, `--photo`, `--r`).
- Datos personales, nunca en `localStorage` ni en una dirección; el registro guarda en la pestaña solo lo no personal, y `/sell` la casa que se lleva a la tasación.
- Nada de terceros hasta que el visitante lo pida (formulario, visita 3D). Ninguna librería.
- Una foto en la primera pantalla. Salto (CLS) por debajo de 0,1.
- Solo hechos que la agencia haya confirmado. Un cambio de aspecto no mueve la fecha `updated`.

# 2. El panel `/admin`

Conserva su aspecto: galería cálida y neutra, densa y sobria. Referencias a `admin/src/styles.css` y `admin/src/*.jsx`. `site/requirements.css` se compila dentro del panel: tocarla lo cambia. Los iconos de la pestaña son los de la web.

## Valores
- **Color**: `--ink #151515`, `--paper #ffffff`, `--mist #f4f3f0` (fondo de página), `--line #e3e0da`, `--stone #6b665e` (texto secundario), `--bronze #a56b3d` solo para lo que no es texto (foco, borde activo, `accent-color`) y titulares de 24 px o más, `--bronze-dk #86542d` para texto pequeño y fondos con texto blanco, `--ok #2f6b4f`, `--err #a32020`, `--warn-bg #fff6e5`, `--field-line #8f8a82` (borde de campos). Nada nuevo fuera de este juego.
- **Un solo acento.** El bronce marca la acción principal y el foco. Nunca fondos grandes ni iconos decorativos.
- **Texto y no color.** Un estado lleva siempre su etiqueta escrita (como «Visible/Hidden»).
- **Letra**: Tenor Sans para titulares (sin mayúsculas), Montserrat para lo demás, desde Google Fonts (`admin/index.html`). H1 26 px, H2 19 px, cuerpo 14 px/1,5, `.muted` y `label` 12 px. Cabeceras de tabla y `dt` en minúscula, 12 px/600 en `--stone`. Pesos 400, 500 y 600.
- **Medidas**: contenedor de 1240 px (`.page`), 120 px abajo para la barra de guardado. Tarjetas de 14 px de radio, campos de 10 px, botones en píldora. Cortes en 760, 820 y 900 px.
- **Capas**: menú de fila 3, barra de guardado 4, barra superior 5, ventana 20. El desenfoque, solo en las dos barras.

## Piezas
- **Botones**: primario en tinta, píldora, mayúsculas 600, 10 × 20 px; `.sm` 6 × 14; `.ghost` con borde; `.danger` en rojo; apagado al 45 %. Enlace con aspecto de texto: `.linkish`.
- **Tarjeta** `.card`: blanca, borde, sombra suave, 24 px.
- **Campos**: `label` envuelve; foco con borde bronce y halo; error con `aria-invalid` y `<small id="e-…" class="err">` enlazado por `aria-describedby`.
- **Navegación**: barra oscura con píldoras y `aria-current="page"`.
- **Segmentado** `.seg` con `aria-pressed` y contador; **filtros** `.filters` con recuento `aria-live`.
- **Tabla** `table.list`: bajo 760 px cada fila es una tarjeta. Acciones de fila en `<details class="row-menu">`. Reordenar: arrastre y botones ↑ ↓ (`.nudge`).
- **Bandeja** `.inbox` (340 px y detalle) y **editor** `.editor` (lateral de 280 px).
- **Estados** `.badge` en contorno; interruptor `role="switch"` con su texto.
- **Ventanas**: `role="dialog"` y el resto `inert`; confirmar con `window.confirm`; borrar del todo pide teclear el número.
- **Mensajes**: sin avisos flotantes. `<p role="status" class="ok">` o `role="alert" class="err"` junto a la acción.
- **Barra de guardado** `.actionbar`: fija abajo, «Unsaved changes», aviso al salir (`unsaved.js`).
- **Vacío**: `.empty.card` con la causa y un botón. **Cargando**: texto que dice qué.

## Reglas
- Cada pantalla gira alrededor de la decisión que se toma en ella, no de «cifras, gráfico y tabla». El campo decisivo, pronto.
- Clases existentes antes que nuevas. Rangos con guion corto; «—» solo como valor vacío.
- Sin emoji, degradados, segundo acento, modo oscuro parcial ni datos inventados.
- Lo que se arrastra tiene botones. Objetivo de 32 px como mínimo. Todo movimiento se apaga con `prefers-reduced-motion`.
- Nunca `dangerouslySetInnerHTML`; enlaces por `safeHref` (`format.js`); los errores de la API, como texto; subidas reducidas con `resizeImage`.

## Patrones para pantallas nuevas (propuesta)
### Lista + detalle (Applicants, Properties, Action inbox)
- Cabecera: `.head` con H1 y una acción primaria a la derecha (`New applicant`). Debajo `.seg` para la dimensión principal con contadores (Applicants: `To Let` / `To Buy` / `All`; Inbox: `Needs action` / `For info`), luego `.filters` y el recuento `aria-live`.
- Applicants: `table.list` (o tarjetas bajo 760px). Columnas: Name, Phone, Applied, Stage, Queue, Matches ("12 found · 3 confirmed · 2 available"), Last contact, Assigned to. Orden por fecha con un `<button>` en la cabecera y `aria-sort`.
- Properties: rejilla de tarjetas como la de la web pero densa (foto 4:3, badge de estado, precio con periodo, calle y parroquia, camas/baños, disponibilidad, fuente y "Checked 2 days ago"). Filtros: To Buy/To Let, bedrooms, parish (las doce), precio, estado, fuente, "Changed in last 7 days".
- Action inbox: patrón `.inbox` existente. Pestañas de categoría con `.seg` (All, New applicants, Matched, Agency replies, Viewings, Missing payments, Messages, Compliance); en el detalle, 1 primario + máx. 2 ghost (como `Viewings.jsx:54-58`); lo destructivo dentro de `<details class="more">`.
- Ficha con pestañas (Requirements, Matches, Timeline, Messages, Viewings): ARIA tablist copiando el patrón de `.media-tabs` (tabindex itinerante, flechas, Home/End), con el aspecto de `.seg`. La pestaña va en la URL (`#/applicants/<id>/matches`) para poder enlazarla.

### Cola de revisión por teclado (A / R / S)
- Una propiedad por vez en una tarjeta: foto, precio, score 0-100 y la lista de requisitos Meets / Fails / Unknown con su evidencia.
- Botones visibles `Approve (A)`, `Reject (R)`, `Skip (S)` con `<kbd>`. Cada atajo es también un botón.
- Atajos activos **solo con el foco dentro de la región de la cola** y nunca dentro de un campo de texto (WCAG 2.1.4).
- Reject abre el selector de motivo (price, area, size, condition, other) elegible con 1-5 o con clic; Escape cancela.
- Tras cada acción: mensaje `role="status"` ("Approved. 14 left.") con `Undo` disponible hasta la siguiente acción; el foco vuelve a la tarjeta siguiente.
- Aprobación en lote por umbral con confirmación que dice cuántas.

### Badges de estado (aplicante, match, propiedad)
Un único componente `.badge` en contorno con cinco tonos, siempre con texto:

| Tono | Estilo | Aplicante (stage / queue) | Match | Propiedad / ficha |
|---|---|---|---|---|
| neutral | stone | Paused, Archived, Waiting for investigation, No matches | Found, Not available, No response, Rejected by staff | Detected, Draft, Withdrawn, Gone |
| active | ink | Searching, Viewing, In process | Shortlisted, Viewed | Active |
| attention | bronze-dk | New, Waiting for review, New properties found, Gone quiet | Waiting for agent confirmation, Waiting for applicant response | Ready for review, To confirm, Stale, Under offer, Let agreed |
| positive | ok | Agreed, Completed, Viewing booked | Interested, Viewing booked, Offer / Application, Agreed | Availability confirmed, Published |
| closed | ink relleno | | | Sold, Let (igual que `.pill.sold`) |

`err` no es un tono de badge: se reserva para fallos y para lo urgente (pago atrasado), que va como mensaje o fila marcada, no como estado. Lost y Not interested llevan su motivo al lado en texto. Decisión pendiente: el `archived` actual en bronce (`styles.css:49`) debería pasar a neutral.

### Cargando, vacío, error
- Cargando: texto que dice qué carga ("Loading applicants…"); si la carga pasa de ~300ms en listas, filas fantasma con la altura real de la fila, sin shimmer en bucle bajo reduced motion.
- Vacío: tres variantes distintas (primera vez con la acción que lo llena; filtrado a nada con "Clear filters"; sin permiso con a quién pedirlo).
- Error: qué falló y qué hacer, junto a la acción que lo causó; conserva lo escrito ("Your details are still here", `site:422`).
