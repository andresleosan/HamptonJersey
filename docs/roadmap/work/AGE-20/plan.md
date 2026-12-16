# AGE-20 · Shortlisted: las casas aceptadas de todas las búsquedas

Decisión de Luis del 16-dic-2026: una página en Clients con todas las casas aceptadas de todos los aplicantes, para confirmar la disponibilidad y seguir el proceso. Hasta hoy cada casa aceptada solo se ve en la pestaña Matches de su aplicante.

## Qué ve el equipo

- **Clients › Shortlisted.** Las coincidencias aceptadas de las búsquedas activas, en dos grupos según dónde quedó cada una tras la llamada (AGE-19):
  - «Need to contact the agency»;
  - «Waiting for viewing arrangement».

  Dentro de cada grupo, la aceptada hace más tiempo va primero. Se muestran por páginas de 25, como en Matches.
- **Cada casa es una fila**, como en Matches (BUS-25).
  - Encima de la fila va para quién es: el aplicante, con enlace a su pestaña Matches, y quién la aceptó y cuándo.
  - Debajo van los teléfonos para pulsar y el correo de quien anuncia la casa (Advertisers, como en AGE-19), sin abrir nada.
  - «Details» abre la misma tarjeta de la pestaña Matches, con todo lo que ya hace:
    - la consulta de disponibilidad (AGE-03): el texto para copiar y pegar en un correo, marcarla como enviada y anotar la respuesta (AGE-06);
    - dónde está el match tras la llamada (AGE-19), hasta «Deal agreed» con su formulario;
    - lo que dijo el cliente (EST-14);
    - «Book viewing».
- **El borrador sigue a la consulta real.** El botón de la tarjeta dice «View enquiry» cuando ya hay una consulta preparada, en cola o enviada, con su fecha y su vía. Así nadie escribe dos veces a la misma agencia, tampoco después de la consulta automática de AGE-17.

## El proceso tras confirmar la disponibilidad (planes de Luis y reunión del 4-dic)

1. La agencia confirma por teléfono o por correo. Se anota en la consulta, que la confirma en la casa (EST-16).
2. Se presenta la casa al cliente: enlace privado de AGE-11 y AGE-17. El correo con el enlace sigue apagado hasta que Luis lo encienda.
3. Se anota lo que dice el cliente (EST-14). Si quiere verla, la fila pasa a «Waiting for viewing arrangement» y se reserva con «Book viewing».
4. Tras la visita, la oferta y «Deal agreed» (AGE-19), y la búsqueda pasa a Agreed.

La página no añade pasos: muestra cada casa en el suyo y la acción del siguiente.

## Cómo se construye

- **Servidor.** `GET /admin/shortlisted?status=contact_agency|awaiting_viewing&after=<match>`:
  - lee las filas con la misma tarjeta (`CARD`, `matchCards`), las de búsquedas activas (`activeSql`) y aceptadas;
  - pagina por clave (aceptación y id), nunca la lista entera;
  - devuelve el recuento de cada grupo;
  - cada fila lleva su aplicante: id, nombre, `matches_revision` y los datos que «Deal agreed» rellena para un alquiler, como en la ficha del aplicante;
  - responde 404 mientras AGE-19 está apagada, porque los grupos son sus estados.
- **Panel.** `admin/src/Shortlisted.jsx`, enlazada en el menú Clients.
  - Usa `MatchCard` sin cambios. Las acciones van con la revisión del aplicante de cada fila, como en Review.
  - Tras cada acción recarga su grupo; tras una llamada, los dos.
- **Permisos.** Es una ruta del panel como `/admin/review`: solo para el equipo con sesión. No hay permisos por búsqueda, porque los roles se descartaron (PRE-05). No envía nada.

## Pruebas

- Servidor, primero las que fallan:
  - solo salen las aceptadas de búsquedas activas;
  - cada una en su grupo;
  - la paginación no repite ni salta filas;
  - la fila lleva el contacto y el aplicante;
  - sin sesión, 401;
  - con AGE-19 apagada, 404.
- Navegador aislado a 1280 y 390: la página carga los dos grupos, la fila muestra el teléfono y «Details» abre la tarjeta con la consulta.

## Fuera de esta tarea

Los contactos que faltan los lee AGE-18. Si una casa no tiene anunciante, la tarjeta lo dice y enlaza a Advertisers, como hoy.
