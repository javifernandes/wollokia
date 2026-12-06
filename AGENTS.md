# Guía para contribuir a Wollok.ia

## Arquitectura

- `src/client` contiene la app React. Ubicá los componentes reutilizables en `components/`, las transformaciones de presentación en `model/` y la conexión a Ontahí en `runtime/`.
- `src/server/main.mjs` arranca el proceso y `src/server/app.mjs` conecta Express con Ontahí. Declaramos entidades y operaciones en `src/server/entities/`. La entidad delega el ciclo del turno en `src/server/conversation/`.
- `src/server/opencode/` integra OpenCode. El backend consume su SSE y el navegador observa el progreso de los turnos por el Runtime Protocol de Ontahí sobre WebSocket. Usá las operaciones y capacidades del protocolo para ampliar el flujo del chat.
- `src/server/workspace.mjs` integra los archivos y los tests de Wollok. `agent/` contiene el prompt y las instrucciones del agente.

## Cómo organizar los cambios

- Mantené una responsabilidad clara por módulo. Si un archivo empieza a coordinar estado, renderizar una vista y hablar con un servicio, separá esas responsabilidades antes de agregarle otra.
- Extraé un componente, servicio o módulo de presentación cuando tenga un propósito propio y pueda probarse por separado. Agrupá módulos relacionados en carpetas por responsabilidad. El tamaño de un archivo es una señal para revisar su cohesión, sin un límite fijo de líneas.
- Mantené los componentes de presentación independientes del transporte cuando puedan recibir datos y acciones por props. Así se pueden probar y mostrar por separado en futuras stories.
- Colocá los tests junto al código que verifican. Antes de terminar, corré `pnpm test` y `pnpm build`. Para iterar en la interfaz usá `pnpm local --watch --devtools /ruta/al/clon-del-ejercicio`.
