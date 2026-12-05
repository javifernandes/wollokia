# Wollok.ia

React sirve la conversación desde Express. El navegador invoca las Operations
`Conversation.send`, `Conversation.inspect` y `Conversation.answer` por el runtime
HTTP de Ontahí. `opencode.mjs` adapta la API de OpenCode 1.19.6. Cuando el motor
abre una pregunta de texto libre, la pantalla consulta el estado y presenta el
campo de respuesta. El backend reenvía la respuesta al ID pendiente de la
sesión original.

El launcher conserva el historial en SQLite y guarda el vínculo a la sesión,
los diffs y el último resultado de tests en un JSON local. Usa
`.local-state/` con una carpeta por ruta real del repo, fuera del repo del
alumno. Reiniciar con el mismo clon retoma la conversación. Recargar sólo el
navegador recupera la pregunta pendiente mientras siga corriendo OpenCode.
Si se interrumpe el proceso de OpenCode, una ejecución pendiente puede
perderse aunque se conserve el historial. El registro y los commits del
ejercicio siguen en el repo, según las reglas de WollokIA.

## Probarlo

Requiere Node moderno, pnpm, OpenCode 1.19.6 en el PATH y el checkout vecino
`../ontahi` con sus dependencias instaladas y paquetes compilados. Si hace
falta compilar los paquetes, usar `pnpm -C ../ontahi build:packages` desde este
proyecto.

1. Usá un clon descartable del repo de WollokIA, con identidad Git configurada.
   En ese clon, instalá el adapter de este proyecto en
   `.opencode/agents/estudiante.md` si todavía no incluye la pausa con
   `question` y el permiso explícito.
2. Ejecutá `pnpm install` y `pnpm local /ruta/al/clon-descartable` desde este
   proyecto. El launcher levanta los dos procesos en loopback, protege la API
   de OpenCode con una contraseña por ejecución y le asigna una base por repo.
   Usá una instancia de WollokIA por clon.
   El modelo configurado es `opencode/big-pickle`, que procesa los mensajes y
   el contexto del ejercicio fuera de la máquina.
3. Abrí <http://127.0.0.1:4180> y enviá «Agregá una clase vacía en solucion.wlk.
   Preguntame el nombre antes de escribirla». Cuando aparezca el campo de
   respuesta, recargá la página y contestá con un nombre nuevo. Podés verificar
   el resultado en el repo y en el registro.

Cada turno compara el contenido de `.wlk`, `.wtest` y `.wpgm` antes del
mensaje y después de que termina OpenCode. El resultado incluye archivos
nuevos y borrados aunque OpenCode haya hecho un commit. El panel de código
muestra los archivos actuales con Shiki y la gramática TextMate de Wollok.
Se puede ocultar para dar más espacio a la conversación.

**Correr tests** invoca la Operation `Conversation.runTests`. Ejecuta
`wollok test --skipValidations` sobre el repo y lee el reporte JSON de la CLI
desde un directorio temporal por corrida. El panel muestra totales y detalles
de los casos fallidos. Podés elegir otro ejecutable local con `WOLLOK_BIN`.
El resultado queda asociado al contenido de los archivos y se marca como
desactualizado si cambia.

`pnpm test` prueba el runtime HTTP real con un OpenCode simulado. El POC
proyecta la espera desde el estado de OpenCode con una pregunta de la app.
El ícono y la paleta derivan del
[sitio oficial de Wollok](https://github.com/uqbar-project/website-wollok-ts).
