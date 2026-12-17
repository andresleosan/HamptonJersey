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

## Estado 17-dic-2026

- **Pasos 1 a 3, hechos de otra forma.** El 15-dic el agente del PC de Luis dio de alta en Advertisers, desde la web de cada agencia, las agencias con más fichas: contacto de oficina, teléfono y web. Las enlazó a mano solo a las casas que tenían match ese día.
- **Paso 4.** Las casas con match abierto sin anunciante son de Hampton o una ficha creada a mano sin su anunciante. La tarjeta y Shortlisted dicen el motivo: una casa de Hampton (en su web o con sus fotos) no tiene agencia a quien llamar y se confirma con su dueño; en las demás no se encontró contacto, y quien creó la ficha añade su anunciante en Advertisers.
- **Paso 5, la pasada diaria.** Está en `server/advertiser-sync.js` (`advertiserLinkPass`), detrás de `AGE18_ADVERTISER_LINKS_READY`, en el reloj y sin migración. Luis la aceptó el 17-dic sabiendo que amplía el envío solo de AGE-17.
  - Cada ficha que nadie tiene se enlaza con la agencia del directorio que nombran sus fotos: el nombre exacto o un alias revisado.
  - Solo rellena huecos y recuerda lo que vio enlazado, así que un enlace que alguien quita no vuelve.
  - Deja fuera las casas de Hampton (publicadas en su web o con sus fotos), el portal Places.je, a los particulares y los nombres repetidos.
  - Una agencia nueva en el directorio recibe sus fichas al día siguiente, así que las tandas siguientes son darlas de alta (MEJORAS).
- **Paso 2, portales.** Casi todas las fichas archivadas sin anunciante llegaron por el portal Places.je, sin fotos ni nombre de agencia. Va a MEJORAS, porque hoy ninguna está viva.
- **Paso 6.** Pasa al `falta` de BUS-27.
