# Hermes de Hampton · plan de la conexión

Plan del 9-dic-2026. Viene del segundo grill-me del [plan de la interfaz Agent](plan-interfaz-agent.md), apartado 9. Fija qué es el Hermes dedicado de Hampton, qué hace primero y qué no puede hacer. Este plan no construye nada. La ficha de la tarea se crea cuando empiece la construcción.

## 1. Qué se consigue

Un Hermes nuevo, el tercero del servidor, solo para Hampton Estates. Tiene su propio contenedor y su propio bot de Telegram, enlazado a las dos cuentas de Luis. Hermes 1 y Hermes 2 no se tocan.

Su primer trabajo es poner al día el archivo de Listings para que los aplicantes de cada día encuentren casa en él. Revisa en la web de cada agencia si una ficha archivada sigue anunciada, propone su categoría de vivienda y trae las fotos que le faltan. El cruce con los aplicantes lo sigue haciendo el matcher de la app.

## 2. Punto de partida (9-dic-2026)

- Listings tiene unas 10.000 fichas y casi todas están archivadas. Es un archivo histórico: la mayoría figuran como vendidas o retiradas.
- Unas 1.900 fichas archivadas figuraban en venta o alquiler el día de su importación. Ese estado puede estar desfasado.
- El matcher solo usa fichas activas y `matchable`. Hoy son unas 20.
- Casi ninguna ficha archivada tiene categoría de vivienda. Sin ella, la regla legal de BUS-13 no puede saber quién puede alquilarla.
- El resumen diario del canal repite el mismo número de aplicantes nuevos por revisar desde el 5-dic. Son aplicantes que nadie ha revisado, no llegadas diarias.

## 3. Decisiones de Luis (9-dic-2026)

| N.º | Tema | Decisión |
| --- | --- | --- |
| 1 | Inventario | Las fichas archivadas que figuraban en el mercado. Hermes revisa la página real de cada una y descarta las que ya salen como alquiladas, vendidas o retiradas (404). Lo que sigue anunciado queda «visto hoy en la web». |
| 2 | Disponibilidad | Que el anuncio siga en la web no prueba que la casa esté libre. Antes de que el cliente vea una casa, la agencia confirma su disponibilidad por el flujo de AGE-17, que se enciende con el interruptor de Luis. |
| 3 | Categoría de vivienda | Una regla fija, sin IA, lee el texto del anuncio y rellena los casos claros. Hermes propone los dudosos con la frase en la que se basa, y una persona los confirma. Una ficha sin categoría decidida queda «a confirmar» y nunca se ofrece a un aplicante que no sea Qualified. |
| 4 | Fotos que faltan | Se guarda la versión web, la que sirve la página, sin editar, junto con la miniatura. Queda privada como hoy (`origin=external`, `public=0`), con su URL de origen y su huella. No se baja el original de alta calidad. |
| 5 | Modelo | El plan ChatGPT Pro de Luis con el mismo inicio de sesión de Hermes 1 y 2, sin proveedor de reserva. Si se agota el límite, los encargos esperan. |
| 6 | Herramientas | Un programa fijo abre las páginas y baja las fotos. El modelo solo lee lo que el programa le pasa y decide. Hermes no tiene terminal. Solo trabaja con los canales autorizados para lectura automática (`allowed`/`http`), con su lista de dominios y su ritmo. Los canales `manual_only` siguen en manos de personas y de la sesión de recuperación. |
| 7 | Telegram | Un bot nuevo que solo responde a las dos cuentas de Luis e ignora cualquier otra. Acepta órdenes: cruzar los aplicantes nuevos, buscar las fotos que faltan y pausar. Contesta con recuentos, la referencia del aplicante y un enlace al panel. Nombres, presupuestos y direcciones solo aparecen en el panel. |
| 8 | Cuándo trabaja | Revisa las fichas que encajan con cada aplicante nuevo a los pocos minutos de su registro. Cada noche, antes del resumen del canal, vuelve a comprobar las casas ya propuestas y avanza por tandas con las fotos que faltan. También trabaja cuando Luis se lo ordena. |
| 9 | Resultado | Hermes no decide los matches. Pone la ficha al día y la ficha vuelve a estar activa, privada y sin publicar. Después, el matcher de siempre la cruza con sus reglas. Aparece en Matches y en Review, y «Accept» pregunta a la agencia (AGE-17). Si la web la da por alquilada o vendida, la ficha vuelve al archivo. |
| 10 | Llave | Tiene su propia llave, distinta de las del avisador, Hermes 2, el lector y el cartero. Solo puede pedir fichas para revisar, informar del estado de una página, proponer la categoría de vivienda, subir fotos privadas y pausar. Nunca puede publicar, aceptar matches, enviar correos, borrar ni reanudar lo pausado. |
| 11 | Mudanza | La lectura nocturna del mercado (BUS-09) pasa de Hermes 2 a este Hermes y se desinstala de Hermes 2. Construir código en el taller sigue en Hermes 1 y Hermes 2: el Hermes de Hampton nunca toca código. |

Valores por defecto aceptados:

- Cada encargo tiene 3 intentos. Si los agota, queda en «Failed» con su motivo y se avisa a Luis.
- De 21:00 a 08:00, hora de Jersey, no envía avisos: los junta en un mensaje por la mañana. Las respuestas a las órdenes de Luis salen siempre.
- Cada canal se lee respetando su intervalo mínimo (`min_interval_s`, que nunca baja de 60 s).
- Las secciones del plan Agent (documentos y marketing) llegan después a este mismo Hermes, con su propio grill-me, porque necesitan programas de Word y PDF.

## 4. Consecuencias

- **Privacidad.** La decisión 9 hace que Hermes no necesite datos del aplicante. La app le pasa solo fichas para revisar, con su dirección y la URL de un anuncio público, y el cruce con el presupuesto y el estatus ocurre dentro de la app. El modelo solo ve datos de clase C0. PRE-13 sigue pendiente para las secciones Agent que sí traten datos personales.
- **Sesión compartida.** Codex renueva su sesión cada cierto tiempo. Si tres contenedores comparten un mismo inicio de sesión, la renovación de uno puede desconectar a los otros. Hay que comprobarlo al instalar. Si ocurre, este Hermes pasa a tener su propio inicio de sesión de dispositivo, como el lector de la cola.
- **AUT-13.** La regla de un Hermes de Hampton «sin terminal ni código» se mantiene. Se añade con fecha que puede leer páginas de agencias a través del programa fijo.
- **BUS-27.** La decisión que esperaba («los lectores en el servidor o en el Hermes dedicado») queda tomada: en el Hermes dedicado, con el mismo programa.
- **Reactivar una ficha** es una escritura nueva por la puerta, con su propia operación. No la hace el modelo: el programa la pide cuando la página confirma que el anuncio sigue en pie.

## 5. Orden de entregas

| Fase | Entrega | Cómo se acepta |
| --- | --- | --- |
| 0 | Luis crea el bot con BotFather y sus dos cuentas pulsan *Start*. Se crea la llave propia y su intermediario. | El bot contesta solo a esas dos cuentas, y la puerta distingue sus llamadas de las del avisador. |
| 1 | En la app: la regla fija de la categoría de vivienda, las operaciones nuevas de la puerta y la cola «fichas a revisar» por aplicante. Todo detrás de un interruptor apagado. | Con encargos simulados, una ficha archivada «vista hoy» vuelve a estar activa y el matcher la cruza. Una ficha sin categoría no se ofrece a un aplicante Entitled. |
| 2 | En el VPS: el contenedor del Hermes de Hampton con el programa de páginas y fotos, limitado a los canales autorizados. | Un aplicante de prueba recibe en minutos casas «por confirmar con la agencia» en Review, con su categoría y fotos web. Los dos teléfonos de Luis reciben «Aplicante A-xx: N casas» con el enlace al panel. |
| 3 | La lectura del mercado se muda desde Hermes 2. | Dos noches de entregas cotejadas como pide BUS-09, y Hermes 2 sin la tarea. |

## 6. Pendiente de Luis

1. ~~Crear el bot nuevo con BotFather y pulsar *Start* desde sus dos cuentas.~~ Hecho el 9-dic-2026: @HamptonEstatesHermesBot, sin acceso a grupos (`/setjoingroups` Disable). Las dos cuentas pulsaron *Start*. El token sigue en el chat de BotFather y se guardará en el VPS con entrada oculta en la fase 2.
2. Encender AGE-17 cuando haya leído el texto de su correo. Sin ella, «Accept» no pregunta a la agencia.
