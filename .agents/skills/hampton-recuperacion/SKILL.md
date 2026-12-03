---
name: hampton-recuperacion
description: Retoma la recuperación de anuncios inmobiliarios de HamptonJersey. Úsala para revisar pendientes, reintentar fichas y galerías, archivar en Listings sin duplicados y consolidar lotes hasta una meta explícita.
---

# Recuperación de fichas de Hampton Jersey

Abre el repositorio clonado `HamptonJersey`. La carpeta privada `hampton-recuperacion` se conecta desde el host que ejecuta el trabajo. Para arrancar en otra PC o VPS, lee primero [inicio en otro equipo](references/lotes.md#inicio-en-otro-equipo). Lee `HamptonJersey/AGENTS.md` y `HamptonJersey/docs/fichas-archivadas.md`. Usa [el flujo de lotes](references/lotes.md) para encontrar el último corte y retomar los auxiliares correctos. Para una consulta de estado, basta con las comprobaciones de lectura.

## Fuentes y reintentos

- Comprueba la decisión de acceso vigente en el registro de canales indicado en el flujo de lotes. Recorre cada canal con su método, rutas y cadencia autorizados. Si dice `manual_only`, usa un navegador disponible en un host autorizado. Aplica la preferencia expresa del usuario de pulsar «Accept All», «Allow All», «Allow all cookies» o el equivalente cuando el aviso sea de cookies. Comprueba que se cierre, abre el detalle y verifica que el visor carga y permite avanzar.
- Empieza por pendientes con una comprobación resoluble y por fichas que se puedan verificar y archivar. Reintenta las que antes fallaron por cookies o por una carga incompleta. Si el detalle redirige o está retirado, registra el destino y busca otra fuente permitida que acredite la misma unidad. Si el intento queda limitado, respeta la espera aplicable y avanza con otra fuente. Anota y comunica los cambios de acceso a una galería cuando se produzcan.
- Para reconocer una ficha exige evidencia de unidad o dirección y operación, más referencia o URL cuando existan. Una página de promoción puede cubrir varias unidades. Distingue sus números con el plano o inventario oficial y enlaza a la evidencia pertinente. Mantén separadas una venta y un alquiler de la misma vivienda. Conserva los alias y valores originales. Fusiona duplicados confirmados mediante el procedimiento vigente y verifica que sus datos e historial se conserven.
- Guarda solo copias privadas autorizadas y atribuidas a la unidad, con procedencia y SHA-256. Documenta los enlaces a planos, folletos y galerías según sus permisos y su alcance. Cuando la evidencia sea documental, un plano o folleto oficial puede respaldar la ficha si acredita su identidad y el estado se verifica con la fuente correspondiente. Deja pendientes los datos que la evidencia no establece. Usa `null` en JSON y la celda vacía en CSV para desconocidos. Un estado «Sold» o «Let» y la fecha de consulta por sí solos dejan la fecha de cierre desconocida.

## Cierre y continuidad

- Dimensiona cada lote según las fichas verificables y el saldo hasta la meta. Valida antes de escribir. Archiva en privado y sin publicar. Comprueba la escritura, las identidades y los archivos en Listings.
- Cierra cada lote verificando su recibo, el respaldo del CSV maestro y su procedencia. Actualiza la bitácora respetando las entradas anteriores. Si se autorizó publicar el avance, haz commit y push de la bitácora en `main` con la identidad Git local indicada por el usuario y comprueba la referencia remota. Conserva los paquetes con fotos y recibos en el archivo privado.
- Si el usuario activó una meta, continúa con el siguiente lote sin pedir que repita «sigue». Cuenta el total de fichas únicas desde Listings en producción. Usa el CSV para cobertura y trazabilidad. Cierra la meta con el recuento leído de producción, los recibos, el CSV y la comprobación remota cuando corresponda. Si se agotan los caminos razonables o hace falta intervención del usuario, registra el recuento confirmado, el último lote recuperable y el bloqueo concreto.
