# Retomar y cerrar un lote de Hampton

## Inicio en otro equipo

1. Abre un chat de Codex en la raíz del clon de `HamptonJersey` después de `git clone` o `git pull --ff-only`. La skill viene en `.agents/skills/hampton-recuperacion/`. En la VPS sirven Codex por SSH o el CLI, con Node y las dependencias del proyecto instaladas mediante `npm ci`.
2. Para leer Listings usa Wrangler autenticado en ese host con el acceso correspondiente a Hampton. Desde la raíz del clon, ejecuta `node .agents/skills/hampton-recuperacion/scripts/leer-listings.mjs "<directorio-privado>/listings-fresco.json"`. El directorio privado debe existir. El lector usa Node y Wrangler tanto en Windows como en Linux y guarda las fichas, claves y referencias en una ruta nueva fuera de Git. Si solo tienes el clon, puedes comprobar el inventario por este medio en cuanto tengas acceso a D1 y comenzar el cotejo de fuentes.
3. Para retomar el mismo maestro y su historial, copia o monta por un canal privado autorizado `hampton-recuperacion` junto al repositorio. Conserva `anuncios-recuperados.csv`, `canales.csv`, los cortes anteriores y los paquetes de ronda con sus recibos, auxiliares y medios autorizados. Comprueba el SHA-256 del último corte al conectar la copia. Los permisos de GitHub, Cloudflare y del navegador se configuran en el host por sus vías normales. Mantén los datos y credenciales fuera de Git.
4. El registro del archivo privado guarda los accesos decididos. En un clon nuevo, parte de `docs/roadmap/work/BUS-19/access-review-queue.csv` y verifica el método y alcance vigente antes de automatizar un canal. Si la VPS carece de navegador compatible, revisa los canales que permiten el método disponible y deja las fichas `manual_only` para el host con navegador. Una portada o un índice externo sirven para cotejar datos dentro de su permiso original.
5. Si faltan el CSV o los recibos privados, conserva los nuevos hallazgos en un lote de trabajo y registra esa dependencia para la consolidación histórica. La lectura de D1 prueba el inventario y las identidades actuales de Listings. El CSV histórico se retoma desde su respaldo verificado.

## Punto de partida

1. Revisa la rama, el remoto, el estado de trabajo y el último lote en `HamptonJersey/docs/roadmap/work/BUS-19/solo-manual-11-listas/seguimiento-extraccion.md`. Si se autorizó sincronizar, inspecciona el remoto antes de integrar y conserva ediciones locales de la bitácora. Si se autorizó publicar, el repositorio usa el nombre Git local `andresleosan`.
2. Localiza el directorio de ronda con los últimos recibos `carga-lote-*-verificada.json`, el `resumen.json` correspondiente en `consolidacion-rondaNN/` y `hampton-recuperacion/anuncios-recuperados.csv`. Contrasta estos archivos con una lectura fresca de producción. El último corte aquí documentado es ronda 47, lote 09, con 2.000 fichas en Listings y 2.987 filas en el CSV. La lectura nueva determina el punto de partida real.
3. Usa el cruce de identidad y las decisiones pendientes de la última ronda para priorizar. Revisa las observaciones por exportación y el registro de acceso por canal antes de volver a abrir una fuente. Los recibos distinguen el último lote aplicado, verificado, consolidado y publicado.

## Auxiliares existentes

La ronda 47 tiene auxiliares en `hampton-recuperacion/ronda47/`. Para una ronda posterior, revisa sus rutas, encabezado, actor, arrastre de cortes y premisas del verificador antes de reutilizarlos. Usa el lector de esta skill para el inventario y Python con Pillow para la fase de medios.

| Etapa | Auxiliar de referencia |
|---|---|
| Releer inventario y claves de identidad de producción | `leer-listings.mjs` de esta skill |
| Congelar candidatas y revisión de fuentes | `reunir-lote.py NN candidatas-fuentes-lote-NN.json` |
| Atribuir fotos y preparar entrada | `preparar-lote.py --medios NN`, revisar contacto visual, guardar `fotos-seleccionadas-NN.json` y ejecutar `--preparar NN` |
| Validar contra Listings y aplicar el lote autorizado | `node archivar-listings.mjs --prepare NN`, revisar plan y volver a confirmar el saldo, luego `--apply NN` |
| Verificar una carga existente | `node archivar-listings.mjs --verify NN` contra el plan conservado |
| Consolidar maestro, respaldar y registrar | `cerrar-lote.ps1 -Lote N` |
| Publicar y cotejar el commit remoto | `publicar-lote.ps1 -Lote N` |

En Linux, si prescindes de PowerShell, conserva una copia de la lectura anterior y usa la lectura fresca en la ruta que espera la ronda. Ejecuta en orden `conciliar-revision.py`, `consolidar-maestro.py`, `verificar-corte.py` y `registrar-lote.py N`. Usa `cerrar-lote.ps1` como referencia de los respaldos que deben quedar por lote. Para publicar, verifica esos respaldos y su hash, registra solo la bitácora con Git y compara `HEAD` con `git ls-remote --heads origin main`.

El sufijo `NN` del lote es de dos dígitos. Conserva la revisión de fuentes y sus decisiones junto a la entrada aprobada. Si la prevalidación detecta una coincidencia, revisa su evidencia antes de decidir si es una nueva unidad, un alias o un pendiente. Si la producción cambió entre validar y aplicar, vuelve a leer y cotejar.

## Si hubo una interrupción

- Si se desconoce el resultado de `--apply`, preserva el plan y comprueba los IDs, el actor del lote y las escrituras efectivas mediante una lectura fresca. Si llegaron, ejecuta `--verify` y continúa con consolidación, bitácora y publicación según falte. Si llegaron solo algunas, concilia cada ID contra los eventos del actor, las claves de identidad y los medios guardados. Preserva el plan original y prepara el saldo solo cuando sepas qué quedó confirmado y qué falta. Reintenta únicamente cuando se haya comprobado el estado que hace seguro el reintento.
- Si hay un recibo válido y el CSV quedó desactualizado, recupera la consolidación y compara los identificadores de origen con el corte anterior. Comprueba el SHA-256 del maestro, el total de filas, los códigos confirmados y los conflictos. La cobertura de fuentes y las fichas pendientes hacen que el número de filas del CSV difiera del inventario de Listings.
- Si el CSV y la bitácora ya están cerrados, comprueba el commit local y `origin/main` antes de decidir si falta el push. Reinicia el ciclo desde el último lote efectivamente cerrado.
