# BUS-28 · Hermes de Hampton, fase 1 en la app

Plan del 10-dic-2026. Ejecuta la fase 1 del [plan de la conexión](../agent/plan-conexion-hermes.md), con las decisiones de Luis del 9-dic. Solo cambia la app y queda todo apagado. El contenedor, la llave y el bot corresponden a las fases 0, 2 y 3, en el VPS.

## Qué queda construido

Se enciende con `BUS28_ARCHIVE_REFRESH_READY = "1"` en los dos `wrangler.toml` y con la llave `HERMES_HAMPTON_KEY` guardada como secreto:

1. **Cola por aplicante.** En cada pasada del reloj se toman hasta 5 búsquedas activas que aún no se han cruzado. Para cada una, el matcher de siempre (`evaluate`) revisa las fichas archivadas que figuraban en venta o alquiler y pone en la cola las 20 que mejor encajan sin incumplir ningún requisito obligatorio. La cola usa el matcher sin la compuerta del punto 8, así que una ficha sin categoría puede entrar y Hermes puede proponer la suya. Cada búsqueda se cruza una vez. Las primeras pasadas cubren también las que ya esperaban.
2. **Puerta propia** `/hermes/hampton/…`, con una llave distinta de todas las demás:
   - `GET next`: hasta 20 fichas por revisar, con referencia, título, dirección, operación, URL del anuncio y si le faltan fotos. Primero salen las nuevas de la cola, después las reactivadas que llevan más de 20 horas sin comprobar y por último las que siguen sin fotos. No incluye ningún dato del aplicante.
   - `POST listings/<id>/check`: la URL y el estado de la página (`listed`, `let`, `sold`, `withdrawn`, `gone` o `unreadable`).
   - `POST listings/<id>/category`: `qualified` o `registered`, con la frase en la que se basa.
   - `POST listings/<id>/photos`: la versión web de la foto y su miniatura.
   - `POST pause`: el motivo de la pausa.
3. **Reactivar y archivar.** Con `listed`, la ficha vuelve a estar activa y el matcher puede ofrecerla, pero no se publica en la web. El matcher la cruza con todas las búsquedas y aparece en Matches y en Review. Con `let`, `sold`, `withdrawn` o `gone`, vuelve al archivo, siempre que la haya reactivado Hermes y nadie la haya cambiado después. En otro caso solo queda anotado.
4. **Regla fija de la categoría de vivienda, sin IA.** Al reactivar una ficha sin categoría, la regla lee su texto. Solo la rellena si encuentra una etiqueta explícita y única: «Qualified», «Registered property», «(Registered)», «Residential status: Qualified», etc. No la rellena si aparecen las dos categorías o si la palabra tiene otro sentido, como en «qualified electrician» o «registered office». La frase queda en el historial de la ficha.
5. **Propuestas de Hermes.** Cuando Hermes propone una categoría, se abre una tarea en el Inbox de la ficha con la frase. Una persona pone la categoría en la ficha y la tarea se cierra sola. Si pulsa Done sin poner categoría, la propuesta queda descartada. Hermes nunca escribe la categoría.
6. **Fotos.** Solo se aceptan de fichas que `next` haya entregado. Se comprueba que son imágenes, con un máximo de 10 MB por foto y 30 por ficha. Quedan como `origin=external` y privadas, con su URL de origen y su huella SHA-256 en el nombre del archivo. Si llega la misma foto dos veces, no se duplica.
7. **Pausa.** `pause` abre la tarea «Hampton Hermes paused» en el Inbox y `next` deja de entregar fichas. Cuando una persona pulsa Done, Hermes vuelve a trabajar. Hermes no puede reanudar por sí mismo.
8. **Compuerta del matcher.** Hoy una ficha sin categoría de vivienda queda «por confirmar» para los estatus Entitled for Work Only y Registered. Con el interruptor encendido, deja de ofrecerse a esos estatus: cuenta como un requisito obligatorio incumplido, con el motivo «Housing category to confirm». Para los demás estatus no cambia nada.

La puerta solo entrega fichas cuya URL pertenece a un canal revisado para lectura automática (`allowed`/`http`, con la revisión en fecha). La URL sale de la línea «Original listing» de la ficha. Si no la tiene, se usa su fuente de investigación y, en último lugar, la clave de la importación.

## Lo que la puerta nunca hace

No publica, no acepta ni rechaza matches, no envía correos, no borra fichas ni fotos, no reanuda la pausa, no escribe la categoría y no toca fichas que no haya entregado. Su llave no abre las otras puertas, y las otras llaves no abren la suya. Con el interruptor apagado, la puerta responde 404 y el reloj y el matcher se comportan como hoy.

## Migración 0134 (aditiva)

Añade tres tablas: la cola (aplicante, ficha y fecha), las búsquedas ya cruzadas y la última comprobación de cada ficha (URL, estado, fecha y si la reactivó Hermes). Sus filas se borran con su ficha o con su aplicante.

## Cómo se acepta

Con pruebas en D1 local y encargos simulados se comprueba que:

- una ficha archivada entra en la cola de un aplicante nuevo;
- `next` la entrega sin datos del aplicante;
- `listed` la reactiva y el matcher crea el match;
- `let` la devuelve al archivo;
- la compuerta no ofrece una ficha sin categoría a un aplicante Entitled for Work Only;
- la regla fija acierta los casos claros y deja sin rellenar los dudosos;
- ninguna llave abre la puerta de otra;
- con el interruptor apagado, la puerta responde 404 y no cambia nada.

## Decisiones de construcción

Fuente: la opción más simple y reversible (skill, sección 4). Son 20 fichas por búsqueda, como las alternativas de BUS-17, y 5 búsquedas por pasada. La pausa y las propuestas funcionan como tareas del Inbox, sin pantalla nueva. La regla fija solo usa etiquetas explícitas. Luis puede cambiar cualquiera de estas decisiones.
