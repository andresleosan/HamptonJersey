# Sección Agent · plan de la interfaz

Plan del 7-dic-2026. Cubre **solo la interfaz**: las pantallas del panel para pedir al agente de Hampton los encargos de las 32 guías de trabajo de la agencia, y lo que la app guarda de cada encargo. La conexión con Hermes (el contenedor, sus herramientas y el proveedor del modelo) se decide en un segundo plan; sus preguntas están al final. El 9-dic-2026 quedó decidida en el [plan de la conexión](plan-conexion-hermes.md).

Este plan no construye nada. Las tareas llevan códigos provisionales (AUT-26 a AUT-33) y sus fichas se crean cuando empiece la construcción.

## 1. Qué se consigue

Una sección **Agent** en el menú del panel. Desde ahí el equipo pide un documento, el marketing de una propiedad o una consulta. Cada formulario pide solo los datos que esa tarea necesita y llega relleno con lo que la ficha ya sabe. El resultado vuelve como borrador a la ficha o al alquiler al que pertenece.

## 2. Decisiones de Luis (7-dic-2026)

| N.º | Tema | Decisión |
| --- | --- | --- |
| 1 | Datos personales | En las funciones nuevas, el agente puede ver todo lo que la tarea necesite. En lo que ya existe, Hermes conserva los permisos de siempre. |
| 2 | Quién ejecuta | Un contenedor nuevo con un Hermes dedicado solo a Hampton Estates. El lector de la cola de propiedades no se toca. |
| 3 | Resultados | Todo llega como borrador. Hay un interruptor por tipo: encendido, el resultado se aplica solo a la ficha. Publicar en la web sigue siendo un clic de una persona, y nada se envía solo. |
| 4 | Pantallas | Una sección **Agent** con Prepare marketing, Documents, Ask Hermes y Requests. |
| 5 | Orden | Primero los documentos de oficina, después el marketing, y al final los escaneos y las consultas. |
| 6 | Plantillas | Una página Templates donde se suben los Word que la agencia usa hoy. |
| 7 | Modelo y esfuerzo | Cada sección tiene su modelo de IA, su nivel de esfuerzo y un pequeño documento `.md` de contexto, todos configurables. Cada encargo viaja con ellos y con sus guías. |
| 8 | Acceso | Todo el equipo con acceso al panel ve y usa Agent completo. |
| 9 | Cómo se pide | Una caja «What do you need?» que abre el formulario correcto ya relleno, y además acceso directo a cada formulario. |
| 10 | Avisos | Aviso en el Inbox y una línea en el canal de Telegram del equipo, sin nombres, importes ni archivos. |

Consecuencias que conviene tener presentes:

- **Decisión 1.** El proveedor del modelo recibirá nombres, rentas y domicilios. El acuerdo de tratamiento de datos (PRE-13) debe cubrirlo. La intención es que la cuenta bancaria no viaje al modelo, porque vive dentro de la plantilla Word. Eso solo se cumple si quien abre la plantilla es un programa y no el modelo, y se decide en la pregunta 3 del apartado 9.
- **Decisión 8.** Agent enseña a todo el equipo datos de alquileres y ventas. Al construir hay que comprobar que eso coincide con lo que cada persona ya puede ver hoy en Rentals y Sales.
- **Decisión 2.** La ficha AUT-13 dice hoy que el Hermes de Hampton va sin terminal y sin guías propias. Cuando se conecte el Hermes dedicado, esa ficha necesita una actualización con fecha.

## 3. Las pantallas

Agent es una entrada nueva en la barra del panel, junto a Listings, Rentals e Insights. Dentro tiene seis páginas.

| Página | Para qué sirve |
| --- | --- |
| **Home** | La caja «What do you need?», los accesos directos a cada tarea y los últimos encargos. |
| **Documents** | Crear documentos de oficina y arreglar documentos existentes. |
| **Prepare marketing** | Preparar fotos, texto, folleto y redes de una propiedad. |
| **Ask Hermes** | Consultas, búsquedas y textos sueltos. |
| **Requests** | La bandeja de todos los encargos, con su progreso y sus descargas. |
| **Settings** | Modelo, esfuerzo y contexto por sección, interruptores y Templates. |

Además hay atajos en las pantallas que ya existen. Cada uno abre el formulario de Agent ya relleno:

- **Listings:** «Prepare marketing» en Add new property y en el editor de la ficha.
- **Rentals:** «Create document» en el detalle del alquiler (contrato, factura, carta, inventario).
- **Sales:** «Create document» en el detalle de la venta (carta, factura, valoración).

### 3.1 La caja «What do you need?»

1. La persona escribe o dicta una frase, en español o en inglés. Ejemplo: «hazme una factura para el inquilino de la ficha 12 por la renta de enero».
2. El agente la interpreta y abre el formulario correcto, relleno con lo que dijo la frase y con lo que la ficha ya sabe.
3. Los campos que faltan o que el agente no pudo asegurar salen marcados.
4. La persona comprueba, completa y pulsa **Send**. Hasta ese clic no se crea ningún encargo.

La caja llega en dos pasos. Con la base (fase 0) filtra la lista de tareas por palabras y abre el formulario vacío. La interpretación de la frase llega en la fase 3, con Hermes conectado.

### 3.2 Documents

Dos pestañas. En cada una se elige el tipo y aparece un formulario corto.

**Pestaña Create**

| Tipo | Guía | Campos que pide | Resultado |
| --- | --- | --- | --- |
| Invoice or statement | hampton-facturas | Clase (factura, estado de cuenta o recibo), destinatario, fecha, propiedad o servicio, concepto, importe, moneda, periodo y referencia de factura | Word y PDF de una página |
| Letter | hampton-cartas | Quién firma, destinatario, inmueble, fecha, propósito, idioma, con membrete o sin marca, y el texto o las notas de partida | Word y PDF |
| Notice A4 | hampton-avisos | Mensaje, fecha exacta, horario de atención, contacto y orientación | PDF de una página |
| Tenancy agreement | hampton-contratos-alquiler | Modo (plantilla limpia o contrato relleno), alquiler de origen y campos que se dejan en blanco | Word, y PDF si se pide |
| Valuation | hampton-valoraciones | Venta o alquiler, fecha de valoración, inmueble, cliente, quién firma, importe o rango, notas y fotos | Word y PDF de dos páginas |
| Inventory or condition report | hampton-inventarios-estado | Inmueble, fecha, clase (lista, inventario, entrada, salida o comparación), notas u hojas escritas y fotos | Word y PDF |
| Photo schedule | hampton-anexos-fotograficos | Inmueble, fecha, objetivo, fotos, orden y fotos por hoja | Word y PDF en A4 horizontal |

Reglas de los formularios:

- **Relleno desde el expediente.** Abierto desde un alquiler, el contrato toma de ahí propietario, inquilino, inmueble, plazo, renta, depósito y fechas. La persona solo revisa.
- **Nada se inventa.** El número de factura, los impuestos, los descuentos y el estado «paid» solo salen si la persona los escribe.
- **Sin plantilla no hay documento.** Si falta la plantilla Word de un tipo, ese tipo aparece desactivado con el aviso «Upload the template».

**Pestaña Scans & Word**

| Tipo | Guía | Qué se sube | Resultado |
| --- | --- | --- | --- |
| Transcribe | hampton-transcribir | Fotos de hojas o un PDF, y el modo (literal, mejorar o traducir) | Texto o Word |
| Handwritten comments | hampton-comentarios-manuscritos | El informe corregido a mano | Lista corta o texto corregido |
| Compile scans | hampton-compaginar-escaneos | El documento base y las hojas escaneadas | PDF, con el mapa de páginas para confirmar |
| Fit a Word document | hampton-maquetar-word | El Word y el requisito (letra mínima, número de páginas o espacio de firmas) | Word y PDF |
| Extract photos | hampton-extraer-fotos | Un PDF, un Word o un enlace de Drive | ZIP con una foto por archivo |

### 3.3 Prepare marketing

Sigue la propuesta de Marketing Pack. Una pantalla con cuatro entradas y las entregas a elegir.

| Entrada | Qué aporta el equipo |
| --- | --- |
| Photos and plans | Una carpeta, fotos sueltas, un enlace de Drive o un documento del que extraer las fotos |
| Property note | Dormitorios, baños, operación, precio y lo que merezca destacarse |
| Location | Dirección, pin o parroquia, y qué ubicación se muestra al público |
| References | Enlace de otra agencia, ficha en PDF o notas del propietario |

| Entrega | Guías | Resultado |
| --- | --- | --- |
| Photos | hampton-retocar-fotos, hampton-extraer-fotos | Fotos corregidas con su antes y después, portada y orden propuestos, versión web y versión de impresión |
| Website | hampton-descripciones, hampton-property-copy, hampton-fichas-inmuebles, hampton-catalogo-web | Título, descripción, puntos clave y campos SEO, cada dato del entorno con su fuente y fecha |
| Window brochure | hampton-folletos-escaparate, hampton-identidad-visual | PDF A4 de 1, 2, 4 o 6 páginas, con el QR de la ficha si está publicada |
| Facebook & Instagram | hampton-property-copy, hampton-anuncios | Un texto por canal, portada y secuencia de fotos |

Lo que añade la pantalla:

- **Ficha maestra.** Antes de generar, muestra los datos cruzados de la nota, la ficha y las referencias. Si dos fuentes discrepan, por ejemplo 2 baños frente a 1 baño y 1 aseo, la persona lo resuelve una vez.
- **Cambios.** Si cambia el precio, se regeneran solo las piezas que lo muestran. Si cambia la portada del folleto, se regenera solo el PDF.
- **Corregir un folleto aprobado** (hampton-revisar-folletos). Se elige la versión aprobada y se escribe la lista de cambios por página.

### 3.4 Ask Hermes

Una caja de texto con cuatro tipos.

| Tipo | Guía | Qué se pide | Resultado |
| --- | --- | --- | --- |
| Jersey question | hampton-consultas-jersey | La pregunta, quién actúa y la fecha de corte | Nota con sus fuentes citadas, o borrador para la autoridad |
| Find in Gmail | hampton-consultar-gmail | Persona o agencia, propiedad y qué se busca | El dato o el adjunto, con asunto, fecha y enlace al hilo |
| Write a message | hampton-correos | Destinatario, canal, quién firma, novedad y próximo paso | Texto listo para copiar |
| Wanted ad | hampton-anuncios | La búsqueda de un cliente y el canal | Anuncio «buscamos para un cliente», sin nombres |

### 3.5 Requests

Una lista de todos los encargos, con filtro por sección, por persona y por estado.

| Estado | Significado |
| --- | --- |
| Waiting for Hermes | Enviado; el agente aún no lo ha recogido |
| Working | El agente lo está haciendo |
| Ready | Terminado y pendiente de revisar |
| Applied | Usado en la ficha o guardado en su expediente |
| Failed | No pudo terminar; dice qué dato falta |
| Cancelled | Cancelado por una persona |

Cada encargo tiene **Retry** y **Cancel**, enseña sus archivos de entrada y de salida, y guarda una versión nueva cada vez que se regenera. Los originales nunca se sobrescriben.

### 3.6 Settings

| Bloque | Contenido |
| --- | --- |
| Per section | Para Documents, Prepare marketing, Scans & Word y Ask Hermes: modelo de IA, nivel de esfuerzo y el documento `.md` de contexto, editable en la propia página. Queda registrado quién lo cambió y cuándo. |
| Switches | Un interruptor por tipo, todos apagados al empezar: fotos a la galería, texto a la ficha y documento guardado en su expediente. |
| Master switch | Activa la sección cuando Hermes esté conectado. Apagado, los encargos quedan en «Waiting for Hermes». |
| Templates | Las plantillas Word de la agencia, una por tipo de documento, con su fecha y quién la subió. |

## 4. Qué viaja en cada encargo

La app arma el encargo y el agente no decide nada de esto por su cuenta:

1. El tipo de tarea y las guías que le tocan.
2. El modelo y el esfuerzo de su sección.
3. El `.md` de contexto de su sección, tal como estaba al enviar.
4. Los campos del formulario, ya comprobados por la persona.
5. Los archivos de entrada y, si aplica, la plantilla Word.
6. Si el resultado se aplica solo o queda como borrador, según el interruptor de su tipo.

## 5. Lo que la app guarda

| Qué | Dónde |
| --- | --- |
| Encargos (tipo, estado, campos, quién lo pidió, modelo, esfuerzo, contexto, intentos) | Tabla nueva en D1, con migración aditiva |
| Archivos de entrada y de salida, con sus versiones | Almacén privado, nunca servido al público. Hoy solo las fichas tienen documentos privados, y solo en PDF. Alquileres y ventas no tienen dónde guardar archivos, así que la base lo añade. |
| Plantillas Word | Almacén privado |
| Configuración por sección e interruptores | `app_settings`, como el resto de Automations |

Conservación:

- Lo que queda unido a una ficha, un alquiler o una venta se conserva mientras exista ese expediente.
- Los archivos sueltos de Scans & Word se borran a los 30 días.

## 6. Lo que ya existe y se aprovecha

| Pieza del panel | Uso en Agent |
| --- | --- |
| Borradores de Hermes en el editor («Use this text») | Mismo patrón para aplicar un resultado |
| Cola de propiedades | Mismo patrón de reservar, reintentar y revisar |
| Documentos privados de la ficha | Mismo criterio de almacén privado |
| Inbox y canal de Telegram del equipo | Avisos de encargo listo o fallido |
| QR de escaparate | Se incluye en el folleto |
| Interruptores de Automations | Mismo patrón para los interruptores por tipo |

Guías que ya tienen pantalla y solo reciben un botón de exportar a Word: buscar propiedades (shortlist), base de inmuebles (lista de disponibles) y auditar cobertura (parte de cobertura). Coordinar visitas y el directorio de fuentes no cambian.

Fuera del plan: tours 360 y 3DGS, descartados en el roadmap (T3D).

## 7. Orden de entregas

| Fase | Código provisional | Entrega | Cómo se acepta |
| --- | --- | --- | --- |
| 0 | AUT-26 | Base: sección Agent con su Home (caja que filtra por palabras), Requests, tabla de encargos, avisos y almacén privado, también para alquileres y ventas | Un encargo de prueba pasa por todos los estados, avisa en el Inbox y en Telegram, y su archivo queda en el expediente del alquiler |
| 0 | AUT-27 | Settings: modelo, esfuerzo y `.md` por sección, interruptores y Templates | El encargo guarda el modelo, el esfuerzo y el contexto vigentes al enviarlo |
| 1 | AUT-28 | Documents › Create: factura, carta y aviso A4 | Abierto desde un alquiler, llega relleno; sin plantilla, el tipo sale desactivado |
| 1 | AUT-29 | Documents › Create: contrato, valoración, inventario y anexo de fotos | El contrato toma los datos del alquiler y deja en blanco los campos marcados |
| 2 | AUT-30 | Prepare marketing, con ficha maestra y corrección de folleto | Piloto con un piso en alquiler, una casa en venta y un local |
| 3 | AUT-31 | Documents › Scans & Word | Un archivo subido se borra a los 30 días |
| 3 | AUT-32 | Ask Hermes, y la interpretación de frases en la caja «What do you need?» | Una frase abre el formulario correcto con los campos dudosos marcados |
| 3 | AUT-33 | Botones de exportar a Word en Applicants, Market inventory y cobertura | La exportación coincide con lo que muestra la pantalla |

Todas las fases se pueden construir y probar con encargos simulados antes de conectar Hermes.

## 8. Pendiente de Luis

1. **Guía de diseño y plantillas.** La guía visual de documentos llegó el 8-dic y está adaptada en el apartado 10. Sigue pendiente: los Word que la agencia usa hoy para valoración, inventario y contrato, y rellenar una vez los datos fijos de la base de factura antes de subirla a Templates.
2. ~~**Hacer el segundo grill-me**, el de la conexión con Hermes.~~ Hecho el 9-dic-2026: [plan de la conexión](plan-conexion-hermes.md).
3. **PRE-13:** incluir al proveedor del modelo en los acuerdos de tratamiento de datos.

## 9. Preguntas para el segundo grill-me: conectar Hermes

1. **Proveedor.** ¿Los modelos del selector salen del plan de ChatGPT, como en el lector de la cola, o de una API de pago? ¿Con qué tope de gasto? ¿Puede el Hermes dedicado cambiar de modelo y de esfuerzo en cada encargo? ¿De dónde sale la lista del selector antes de conectarlo?
2. **Herramientas.** ¿Qué programas lleva el contenedor para Word, PDF y fotos, y quién los instala y actualiza? También necesita las fuentes de la guía visual: Open Sans Regular, Bold y Condensed Bold, y DejaVu Serif y Sans para las valoraciones.
3. **Modelo con herramientas o sin ellas.** ¿El modelo ejecuta programas por sí mismo, o un programa hace el trabajo mecánico y el modelo solo lee y redacta, como hoy en el lector? De esto depende que la cuenta bancaria de la plantilla no llegue al modelo.
4. **Retoque de fotos.** ¿Solo corrección de luz, color y verticales con un programa, o también quitar objetos y reflejos con IA? ¿Con qué coste por foto?
5. **Búsqueda web.** ¿En qué secciones se enciende y a qué sitios puede salir el contenedor?
6. **Datos sensibles.** ¿Qué clases de datos quedan fuera incluso con la decisión 1, por ejemplo pasaportes y documentos de identidad (C3 de PRE-32)?
7. **Archivos.** ¿Cómo llegan los archivos al contenedor y cómo vuelven, y con qué límites de tamaño y de tiempo por encargo?
8. **Gmail.** Hoy el cartero solo lee los hilos que la app nombra. ¿«Find in Gmail» puede buscar en todo el buzón?
9. **Telegram.** ¿Quién puede pedir un encargo por Telegram, y qué tipos?
10. **Las guías.** Están escritas para otro entorno y enlazan a una biblioteca que Hermes no puede abrir. Una de ellas cita la guía `hampton-recuperacion`, que está en este repositorio y no en el paquete. ¿Quién las adapta y dónde se guardan?
11. **Fallos.** ¿Cuántos reintentos tiene un encargo y qué pasa con uno que se quedó a medias?
12. **Identidad y llaves.** ¿El Hermes dedicado tiene su propia llave de la puerta, separada de las de Hermes 1, Hermes 2, el lector y el cartero?
13. **Respuesta en segundos.** Hoy Hermes recoge el trabajo preguntando cada cierto tiempo. ¿Cómo contesta la caja «What do you need?» en pocos segundos?
14. **Regla escrita.** AUT-13 dice que el Hermes de Hampton va sin terminal y sin guías propias. ¿Se actualiza esa regla para el Hermes dedicado, y con qué límites?
15. **Trabajos que ya existen.** La lectura de mercado y la redacción de correos de Hampton corren hoy en los Hermes de la oficina. ¿Se mudan al Hermes dedicado? Lo pidió Luis en la [reunión del 4-dic](../reunion-2026-12-04/plan.md).

## 10. Guía visual de documentos (recibida el 8-dic-2026)

Luis entregó la guía de diseño de los documentos y de los folletos, en su edición del 7-dic-2026. Era el punto 1 de lo que tenía pendiente.

**Qué trae**

| Parte | Contenido |
| --- | --- |
| Guía consolidada | Identidad, color y tipografía, cartas y facturas, folletos y fotografía, fichas y valoraciones, contratos e inventarios, avisos, escaneos y planos, y la revisión antes de entregar. |
| Guía original de noviembre | La misma identidad, con más medidas y un apartado para pantallas. Es también la referencia que lleva la guía `hampton-identidad-visual`. |
| Marca | El logotipo claro para poner sobre azul, la placa de la factura y tres fuentes Open Sans con su licencia abierta. |
| Bases Word | Carta con membrete y factura o statement. |
| Ejemplos | Dos folletos de escaparate terminados, de una y de cuatro páginas. |

**Dónde queda en Agent**

| Sección | Texto de partida de su `.md` de contexto | Tipos que cubre |
| --- | --- | --- |
| Documents | [contexto/documents.md](contexto/documents.md) | Carta, factura o statement, aviso A4, valoración, contrato, inventario o informe de estado, y anexo fotográfico |
| Prepare marketing | [contexto/prepare-marketing.md](contexto/prepare-marketing.md) | Folleto de escaparate, fotos, ficha maestra y corrección de un folleto aprobado |
| Scans & Word | [contexto/scans-and-word.md](contexto/scans-and-word.md) | Compaginar escaneos, ajustar un Word, transcribir, comentarios manuscritos y extraer fotos |
| Ask Hermes | Ninguno | La guía no trata sus consultas ni sus mensajes |

Cada archivo lleva dentro su bloque de identidad, porque un encargo viaja solo con el contexto de su sección. Son reglas de diseño generales: no llevan nombres de inmuebles, contactos ni importes de ningún expediente. AUT-27 los carga como valor inicial, y después se editan en Settings.

**Reglas que salen de aquí**

- **Dos fuentes de diseño en un mismo encargo.** El folleto viaja con la guía `hampton-identidad-visual`, que lleva la referencia de noviembre, y con el contexto de su sección, que es la edición de diciembre. Coinciden en color y tipografía. Si alguna vez difieren, manda el contexto de la sección.
- **Las pantallas de Agent no cambian de estilo.** Siguen el `DESIGN.md` de la app. La guía visual rige los documentos que Agent produce, no el panel.
- **Las dos bases Word son reconstrucciones.** Se prepararon para la guía a partir de documentos del proyecto; no son los Word que la agencia usa hoy. Su texto son marcadores entre corchetes. Sirven para empezar con la carta y la factura.
- **Datos fijos de la factura.** La base trae entre corchetes los contactos de la agencia, el beneficiario, el banco, el sort code y el número de cuenta. Alguien los rellena una vez antes de subirla a Templates. Si no, el formulario tendría que pedirlos, y la decisión de que la cuenta viva solo en la plantilla no se cumple.
- **Tipos que siguen sin base Word.** Contrato, valoración, inventario, anexo fotográfico y aviso A4. La guía dice cómo se compone cada uno, pero no trae su Word. Con la regla «sin plantilla no hay documento», un tipo sin plantilla sale desactivado.
- **Fuentes.** El contenedor necesita Open Sans Regular, Bold y Condensed Bold, y DejaVu Serif y Sans para las valoraciones. Está añadido a la pregunta 2 del apartado 9.
- **Lo que no está en este repositorio.** Los logotipos, las fuentes, las bases Word y los folletos de ejemplo no se han subido: los ejemplos llevan datos reales de su fecha. Siguen en la carpeta que entregó Luis hasta que existan Templates y el almacén privado.
