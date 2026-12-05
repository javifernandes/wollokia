# Wollok.ia

Asistente de diseño para ejercicios de Wollok. El estudiante toma las decisiones;
el asistente pregunta cuando falta alguna. La app reúne conversación, enunciado,
código, cambios por turno y tests en el navegador.

## Cómo usarlo

Necesitás Node.js 22 o superior, pnpm, Git con nombre y correo configurados,
y OpenCode **1.19.6** en el PATH (`npm install -g opencode-ai@1.19.6`).
Wollok CLI se instala con las dependencias de la app.

1. Cloná este repo y prepará otro clon para el ejercicio, por ejemplo desde el
   [template de WollokIA](https://github.com/wollok/wollokia-poc).
2. Copiá [estudiante.md](estudiante.md) de esta app a
   `.opencode/agents/estudiante.md` **del clon del ejercicio**. El adapter usa
   las instrucciones pedagógicas de ese clon y habilita las preguntas abiertas.
3. Desde el directorio de Wollok.ia ejecutá:

   ```sh
   pnpm install --frozen-lockfile
   pnpm local /ruta/al/clon-del-ejercicio
   ```

4. Abrí [Wollok.ia](http://127.0.0.1:4180/). Probá «Agregá una clase vacía en
   `solucion.wlk`. Preguntame el nombre antes de escribirla». Respondé en el
   chat y revisá el diff. Usá **Correr tests** para ver el resultado de Wollok CLI.

Al volver a ejecutar la app con el mismo clon se recuperan la conversación,
los diffs y la última corrida de tests. El estado se guarda en `.local-state/`
y el agente puede editar y commitear en el clon del ejercicio. La app corre en
tu máquina y usa `opencode/big-pickle` para procesar los mensajes y el contexto
del ejercicio en el servicio de OpenCode.

`pnpm test` verifica el flujo local con OpenCode simulado y Wollok CLI real.
El ícono y la paleta provienen del
[sitio oficial de Wollok](https://github.com/uqbar-project/website-wollok-ts).
