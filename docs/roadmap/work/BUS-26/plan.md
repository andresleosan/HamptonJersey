# BUS-26 · Página Channels en lugar de Advertisers

**Pide Luis (reunión del 4-dic):** quitar Advertisers del menú y poner Channels: todas las agencias, con la fecha de la última vez que se leyó cada una. Decisiones: [reunión del 4-dic](../reunion-2026-12-04/plan.md).

## Hoy

- `admin/src/Advertisers.jsx` es el directorio de anunciantes, con contactos y permisos de imágenes (AGE-04). Las consultas a agencias y la procedencia de las fichas dependen de esos datos: no se pueden borrar.
- Los canales y sus lecturas están en `market_sources`, `market_source_runs` y `market_sweep_attempts`. `admin/src/MarketInventory.jsx` ya enseña el estado de lectura por canal, dentro de Automations.
- Datos del 8-dic: 199 canales de 119 agencias. 62 están permitidos para lectura automática, 112 son solo a mano y 25 siguen sin revisar. En los últimos 7 días se leyó entero un canal.

## Qué se construye

1. Ruta de lectura que da, por agencia, sus canales con permiso, método, última lectura completa, anuncios de esa lectura y último resultado.
2. Página `Channels`: una fila por agencia, con filtro, y con el motivo en palabras cuando no se leyó. Nunca «0 anuncios» para un canal que no se leyó.
3. Menú: «Channels» en el lugar de «Advertisers». Los contactos y permisos de cada agencia se abren desde su fila.

## Criterio de hecho

El de la ficha.

## Pruebas

- Servidor: canal leído, sin lector, solo a mano, sin revisar y con fallo; permisos de la ruta.
- Navegador: recorrido propio a 1280 y 390, con la tabla sin desplazamiento lateral en el móvil.

## Fuera de alcance

Leer más canales (BUS-27). Cambiar el permiso de un canal: sigue en la revisión de fuentes (BUS-19).
