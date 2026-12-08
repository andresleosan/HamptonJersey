# BUS-27 · Lectores de agencias por tandas

**Pide Luis (reunión del 4-dic):** que el robot haya pasado por cada agencia como máximo hace una semana. El 8-dic decidió construir lectores por tandas para los canales permitidos, primero las agencias con más propiedades. Decisiones: [reunión del 4-dic](../reunion-2026-12-04/plan.md).

## Hoy

- Hay tres lectores en `server/market-readers/`. En las tres últimas semanas, uno leyó bien cuatro días y desde entonces recibe «no disponible»; otro lee, pero da muy pocos anuncios; el tercero nunca recibió una respuesta válida.
- 62 canales están permitidos para lectura automática. Los demás no se leen por código: son solo a mano o siguen sin revisar (BUS-19, BUS-24).
- Hermes lee además un piloto de tres agencias por su puerta (BUS-09).

## Qué se construye

1. **Diagnóstico primero.** Para cada lector actual: qué responde hoy la web a la app en producción y qué responde a una lectura desde fuera. El resultado queda escrito en esta carpeta.
2. Si las webs rechazan la lectura desde la nube, la tarea se para aquí y se informa a Luis: más lectores por código fallarían igual, y la alternativa es la lectura por Hermes.
3. Si no, se arreglan los tres y se construye la primera tanda: los canales permitidos con más propiedades, cada lector con su contrato y sus pruebas con páginas guardadas.

## Criterio de hecho

El de la ficha: canales leídos enteros en producción, con anuncios. Un lector publicado que no lee no cuenta.

## Pruebas

- Unidad por lector, con páginas de ejemplo.
- Producción: lectura completa registrada y anuncios guardados, comprobado con lecturas de la base.

## Fuera de alcance

Canales no permitidos. Fotos. La página Channels (BUS-26).
