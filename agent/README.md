# Configuración del agente estudiante

Wollok.ia carga el adapter de [estudiante](../estudiante.md) y los documentos
de este directorio desde el launcher. OpenCode recibe el prompt completo y
habilita la herramienta de preguntas abiertas. El registrador también
pertenece a la app y opera sobre el repo del ejercicio.

La política A3, las referencias y el registrador se basan en
[WollokIA POC, revisión 0cc56fd](https://github.com/wollok/wollokia-poc/tree/0cc56fde83e56cbd8e79bb64812706462ef26471).
Los cambios locales adaptan su carga a Wollok.ia y conservan el formato del
registro y los commits por turno.

El launcher deshabilita la carga de la configuración de proyecto en OpenCode
y usa una carpeta de configuración separada. Los archivos del ejercicio
siguen siendo contenido que el agente puede leer. Las instrucciones de la
app definen cómo tratarlo. Esto no impide que quien controla la máquina
modifique la app o use otro cliente por fuera.
