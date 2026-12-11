# AGE-19 · Estado manual del match hasta «Deal agreed»

Petición de Luis del 11-dic-2026. Por ahora, el staff confirma cada casa llamando a la agencia. Necesita marcar a mano en qué punto está cada match y, al cerrar un acuerdo, dejar registrados los datos de la venta o del alquiler.

## Estados (en este orden)

| # | En pantalla | Qué significa | Efecto |
|---|---|---|---|
| 1 | Need to contact the agency | Aceptado; falta llamar | Estado inicial al pulsar «Accept» |
| 2 | Waiting for viewing arrangement | La agencia confirma la casa y se está cerrando la visita | — |
| 3 | Not interested | El cliente o la agencia no siguen | Cierra el match y pide un motivo (los de hoy: price, area, size, condition, other) |
| 4 | Property not available anymore | La casa ya no está | Cierra el match y registra la casa como no disponible (channel phone) |
| 5 | Deal agreed | Acuerdo | Abre el formulario; al guardarlo, el match queda cerrado y la búsqueda pasa a Agreed |

## Formulario «Deal agreed»

Antes de añadir nada, se reutiliza lo que ya existe.

- **Venta** (búsqueda To Buy): crea la venta en Sales con comprador (el aplicante), casa, precio acordado, comisión (`fee`) y comisión compartida (`shared_fee`) si la hay.
- **Alquiler** (búsqueda To Let): crea el alquiler en Rentals con su propietario (landlord, que se elige o se da de alta), el tipo de gestión (`service`) y el porcentaje de comisión (`fee_percent`). Crea también el inquilino (tenancy) con renta y periodo, depósito, fecha de entrada y duración. Es lo mismo que pide la pantalla Rentals de ADM-01.
- **Datos previos:** el formulario se abre con lo que ya se sabe (aplicante, casa, precio del anuncio). Solo se pide lo que falta. Si falta algo obligatorio, no se guarda.

## Pasos

1. Leer cómo se guardan hoy el estado del match (found, shortlisted, rejected), la trayectoria de EST-14, Sales y Rentals. Después, decidir si el estado manual es una columna nueva de `matches` (migración aditiva) o un hecho añadido a la trayectoria. Anotar la decisión en la evidencia.
2. Servidor: cambio de estado con quién y cuándo, y pruebas de cada transición, incluida la corrección de un estado puesto por error.
3. En la tarjeta del match:
   - el bloque de contacto de la agencia, con lo que guarde AGE-18 (teléfonos para pulsar y llamar, y correo);
   - el selector de estado.
4. El formulario de «Deal agreed», en sus dos versiones (venta y alquiler), con sus pruebas.
5. Recorrido en navegador a 1280 y 390.

## Fuera de esta tarea

- No envía correos ni mensajes.
- Las comisiones a cobrar y las liquidaciones siguen en Sales y Rentals, como hasta ahora.
- Lo que ya hace `AGE17_AGENCY_ENQUIRY_READY` (el correo automático a la agencia tras «Accept») no cambia aquí. Encenderlo o apagarlo lo decide Luis.
