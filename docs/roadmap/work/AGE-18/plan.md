# AGE-18 · Contacto de quien anuncia cada ficha

Decisión de Luis del 11-dic-2026. El staff confirma la disponibilidad llamando a mano justo después del match, así que necesita el correo y el teléfono de quien anuncia cada casa. Hoy esos datos casi no existen: ninguna casa con match tiene teléfono, y solo 11 de 44 tienen correo.

## Pasos

1. **Origen de cada casa con match abierto.** Para cada una, averiguar de qué fuente viene: la agencia que nombran sus fotos importadas, `research_sources`, una observación del mercado o la URL del portal. Así se sabe qué página leer.
2. **Leer el contacto.**
   - De una agencia: el teléfono y el correo de su oficina, en su propia web, solo si es una fuente permitida (BUS-19).
   - De una ficha sin agencia: el correo y/o los teléfonos que publica el anuncio, y nada más.
   - Si la ficha viene de un portal (por ejemplo, Places.je), primero hay que identificar al anunciante real en el anuncio.
   - La lectura se hace desde el Hermes de Hampton, porque desde la app falla en producción (BUS-27). Antes de construir, comprobar qué hay ya de su lector.
3. **Guardar en Advertisers.** Igual que AGE-15: solo añade, con la URL y la fecha de cada contacto, y enlaza la ficha a su anunciante. Respeta lo que el equipo edite o quite, y nunca toca un anunciante suprimido (AGE-14).
4. **Casas sin contacto.** Las que queden sin ninguno se anotan como «sin contacto encontrado», con el motivo.
5. **Resto de fichas archivadas.** Por tandas, primero las agencias con más fichas.
6. **Fichas nuevas.** Que el lector de BUS-27 guarde el mismo contacto en cada anuncio nuevo. Se traslada al `falta` de BUS-27 si no se hace aquí.

## Fuera de esta tarea

Mostrar el contacto en la tarjeta del match y registrar la llamada (disponibilidad e interés en hacer viewing) va en su propia tarea, cuando Luis la pida.

## Privacidad

Los contactos viven solo en D1, en Advertisers. No entran en el repositorio, ni en las fichas, ni en la web pública. Las cifras de la evidencia son conteos.
