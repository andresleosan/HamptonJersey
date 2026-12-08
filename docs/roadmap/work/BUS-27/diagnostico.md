# BUS-27 · Diagnóstico de los tres lectores (8-dic-2026)

Paso 1 del [plan](plan.md). Pregunta: ¿por qué los tres lectores que existen casi no leen en producción?

## Resultado

**El código de los lectores funciona. Lo que falla es desde dónde se lee.** Las tres webs contestan bien a una lectura hecha desde el servidor propio, y fallan cuando la lectura sale de la app en producción, es decir, desde la red de Cloudflare.

| Agencia | En producción, última semana | Desde el servidor propio, hoy |
| --- | --- | --- |
| Gaudin & Co (dos canales) | «No disponible» en cada intento. Leyó bien del 20 al 23-nov y no ha vuelto a leer. | Página correcta, 10 anuncios en la primera página y más páginas. |
| Finders Keepers | «Respuesta no válida» en cada intento, desde el primer día. | Respuesta correcta, 10 anuncios en la primera página y más páginas. |
| Keys Properties, canal principal | «No disponible». | Respuesta correcta, 10 anuncios en la primera página y más. |
| Keys Properties, segundo canal | «Completo» cada día, con 0 anuncios. | Ese canal no aporta anuncios por diseño. |

Por eso el único canal «leído entero» de la última semana es uno que no da anuncios. En la práctica el barrido no está leyendo ninguna agencia.

## Cómo se comprobó

- **Producción:** lecturas de `market_sweep_attempts` por canal y día.
- **Servidor propio:** una petición a cada página con el mismo nombre de cliente que usa la app, y después los propios lectores (`server/market-readers/`) ejecutados sobre la primera página de cada canal. Solo lectura de páginas ya revisadas como permitidas (BUS-19).

## Lo que no se sabe

No se ha visto qué recibe exactamente la app en producción: si la web corta la conexión, tarda más del límite o devuelve una página de comprobación. Verlo exige publicar código de diagnóstico. No cambia la conclusión: desde la nube no se lee y desde el servidor propio sí.

## Qué significa para la tarea

Escribir más lectores que corran dentro de la app daría el mismo fallo. El plan manda parar aquí y decidir.

**Recomendación:** ejecutar los lectores en el servidor propio, una vez por semana, y entregar los anuncios a la app por la puerta que ya existe para la lectura de mercado (BUS-09). El código de los tres lectores se aprovecha tal cual. Es un cambio en el servidor, así que necesita el sí de Luis.

**Alternativa:** esperar al Hermes dedicado y que lea él las agencias. No aprovecha los lectores ya escritos y llega más tarde.
