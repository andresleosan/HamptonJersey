# BUS-28 · Hermes de Hampton, fase 1 en la app

Plan del 10-dic-2026, ajustado ese mismo día tras la revisión independiente. Ejecuta la fase 1 del [plan de la conexión](../agent/plan-conexion-hermes.md), con las decisiones de Luis del 9-dic. Solo cambia la app y queda todo apagado. El contenedor, la llave y el bot corresponden a las fases 0, 2 y 3, en el VPS.

## Qué queda construido

Se enciende con `BUS28_ARCHIVE_REFRESH_READY = "1"` en los dos `wrangler.toml` y con la llave `HERMES_HAMPTON_KEY` guardada como secreto:

1. **Cola por aplicante.** En cada pasada, el reloj cruza una búsqueda activa que aún no se haya cruzado, empezando por la más reciente. El matcher de siempre (`evaluate`) revisa las fichas archivadas que figuraban en venta o alquiler y pone en la cola las 20 que mejor encajan sin incumplir ningún requisito obligatorio. La cola usa el matcher sin la compuerta del punto 8, así que una ficha sin categoría puede entrar y Hermes puede proponer la suya. Cada búsqueda se cruza una sola vez. Si ningún canal está revisado y en fecha, el reloj no cruza ninguna búsqueda, para no gastarlas. No entran en la cola las fichas cuya página ya se vio alquilada, vendida, retirada o desaparecida.
2. **Puerta propia** `/hermes/hampton/…`, con una llave distinta de todas las demás:
   - `GET next`: hasta 20 fichas por revisar, con referencia, título, dirección, operación, URL del anuncio y si le faltan fotos. Primero salen las nuevas de la cola cuya búsqueda sigue activa, después las reactivadas que llevan más de 20 horas sin comprobar y por último las que siguen sin fotos, cada una como mucho una vez cada 20 horas. No incluye ningún dato del aplicante.
   - `POST listings/<id>/check`: la URL y el estado de la página (`listed`, `let`, `sold`, `withdrawn`, `gone` o `unreadable`).
   - `POST listings/<id>/category`: `qualified` o `registered`, con la frase en la que se basa.
   - `POST listings/<id>/photos`: la versión web de la foto y su miniatura.
   - `POST pause`: el motivo de la pausa.
3. **Reactivar y archivar.**
   - Con `listed`, la ficha vuelve a estar activa, el matcher puede ofrecerla y la cruza con todas las búsquedas, y aparece en Matches y en Review. No se publica en la web. Para reactivarse tiene que seguir archivada, seguir en venta o alquiler y no haber sido reactivada antes por Hermes. Si una persona la retiró, le cambió el estado o la volvió a archivar, no vuelve.
   - Con `let`, `sold`, `withdrawn` o `gone`, vuelve al archivo solo si la reactivó Hermes y nadie la ha tocado después: ni editada, ni marcada «Still available», ni con ninguna otra acción de una persona.
   - En cualquier otro caso, y siempre que la ficha siga archivada, la comprobación solo queda anotada.
4. **Regla fija de la categoría de vivienda, sin IA.** Al reactivar una ficha sin categoría, la regla lee su texto y solo la rellena con una etiqueta explícita y única, como «Residential status: Qualified», «Housing category - Registered», «Qualified property» o «(Registered)» tras un sustantivo de vivienda. Registered, la que abre la ficha a más estatus, solo sale de «Residential status: Registered» o de «(Registered)»: tras la revisión del 10-dic, «Registered property» en texto libre no basta («a registered property owner»). No la rellena en estos casos:
   - aparecen las dos categorías;
   - la frase o la línea anterior lleva una negación o una exclusión («Not suitable for Registered status», «not a Registered property»);
   - habla de turismo u hoteles («tourism registered accommodation»);
   - la palabra tiene otro sentido («qualified electrician», «registered office»);
   - una propuesta de Hermes espera a una persona.

   La frase queda en el historial de la ficha.
5. **Propuestas de Hermes.** Cuando Hermes propone una categoría, se abre una tarea en el Inbox de la ficha con la frase. Una persona pone la categoría en la ficha y la tarea se cierra sola. Si pulsa Done sin poner categoría, la propuesta queda descartada y no se vuelve a proponer. Hermes nunca escribe la categoría.
6. **Fotos.** Solo se aceptan de fichas que `next` haya entregado y cuya página siga en un canal revisado. Se comprueba que son imágenes, con un máximo de 10 MB por foto y 30 por ficha. Quedan como `origin=external` y privadas, con su URL de origen y su huella SHA-256 en el nombre del archivo. Ni la misma foto dos veces ni la número 31 se guardan, aunque lleguen a la vez.
7. **Pausa.** `pause` abre la tarea «Hampton Hermes paused» en el Inbox. Mientras dura, `next` no entrega fichas y Hermes no puede comprobar páginas, proponer categorías ni subir fotos. Cuando una persona pulsa Done, Hermes vuelve a trabajar. Hermes no puede reanudar por sí mismo.
8. **Compuerta del matcher.** Hoy una ficha sin categoría de vivienda queda «por confirmar» para los estatus Entitled for Work Only y Registered. Con el interruptor encendido deja de ofrecerse a esos estatus y, por la decisión 3, tampoco a quien no tiene estatus anotado (salvo en una venta ante el Royal Court, que decide el estatus), también en una venta sin tenencia conocida, que podría ser un share transfer: cuenta como requisito obligatorio incumplido, con el motivo «Housing category to confirm». Para los demás estatus no cambia nada.

La puerta solo entrega fichas cuya URL pertenece a un canal revisado para lectura automática (`allowed`/`http`, con la revisión en fecha). La URL se toma al poner la ficha en la cola: de la línea «Original listing» de la ficha o, si no la tiene, de su fuente de investigación y, en último lugar, de la clave de la importación.

## Lo que la puerta nunca hace

No publica, no acepta ni rechaza matches, no envía correos, no borra fichas ni fotos, no reanuda la pausa, no escribe la categoría y no toca fichas que no haya entregado. Su llave no abre las otras puertas, y las otras llaves no abren la suya. Con el interruptor apagado, la puerta responde 404 y el reloj y el matcher se comportan como hoy.

## Migración 0134 (aditiva)

Añade tres tablas:
- la cola: aplicante, ficha, fecha, URL y dominio;
- las búsquedas ya cruzadas;
- la última comprobación de cada ficha: URL, estado, fecha, si la reactivó Hermes y cuándo se pidieron sus fotos.

Sus filas se borran con su ficha o con su aplicante.

## Cómo se acepta

Pruebas en D1 local con encargos simulados que comprueban que:
- una ficha archivada entra en la cola de un aplicante nuevo;
- `next` la entrega sin datos del aplicante;
- `listed` la reactiva y el matcher crea el match;
- `let` la archiva si nadie la tocó y solo lo anota si una persona la editó o la confirmó;
- la compuerta no ofrece una ficha sin categoría a un aplicante Entitled for Work Only;
- la regla fija acierta los casos claros y deja los dudosos y los negados;
- en pausa no se escribe nada;
- las llaves no se cruzan;
- apagado, todo responde 404 y nada cambia.

## Decisiones de construcción

Fuente: la opción más simple y reversible (skill, sección 4). Son 20 fichas por búsqueda, como las alternativas de BUS-17, y una búsqueda por pasada, para que el reloj no se cargue. La pausa y las propuestas funcionan como tareas del Inbox, sin pantalla nueva. La regla fija es estricta: ante la duda no rellena. Luis puede cambiar cualquiera de estas decisiones.
