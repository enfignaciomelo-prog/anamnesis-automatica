# Conector a la ficha clínica (Rayen): prototipo

Estado: **prototipo funcional contra un simulador con datos ficticios.** No se usa con Rayen real ni con
fichas reales. Fecha: 02-12-2026.

## Qué es

Una extensión para Chrome o Edge de computador (carpeta `extension/`) que toma una anamnesis **finalizada**
en Anamnesis Automática y la escribe en el formulario de la ficha clínica, con vista previa y confirmación.

1. En la app, en una anamnesis finalizada, «Enviar a la extensión» (pestaña Finalizar).
2. Mantén abierta la app. En otra pestaña de **la misma ventana**, activa el simulador y abre el panel lateral con el ícono de la extensión.
3. El panel muestra paciente, RUT, atención y formulario detectados. El profesional confirma que la
   anamnesis corresponde a ese paciente; sin esa confirmación el botón queda deshabilitado.
4. Para cada campo de la ficha: texto actual y texto propuesto. Un campo con texto distinto solo se
   reemplaza si el profesional lo marca. Lo «No referido» no se escribe, salvo que se pida.
5. «Completar en Rayen» escribe solo lo marcado, verifica cada valor y se detiene. **Nunca presiona
   Guardar, Firmar ni Finalizar**. Esas decisiones quedan a cargo del profesional.

**Si el llenado se interrumpe**, revisa la ficha. El sistema puede haber guardado un borrador
desde el primer cambio. Cerrar el panel o descartar el envío no deshace cambios en el simulador.
Las entrevistas no contienen una identidad clínica verificada contra Rayen. La correspondencia
inicial con el paciente y la atención la confirma el profesional.

## Reglas que cumple (y cómo se prueba)

| Requisito | Cómo | Prueba |
|---|---|---|
| Acción explícita «Completar en Rayen» | Botón en el panel, habilitado solo tras confirmar paciente | E2E |
| Confirmar paciente, atención y tipo de formulario; bloquear si no se puede verificar | Lectura por selectores del perfil; si falta un dato o el formulario no es el esperado, no hay vista previa | E2E (formulario distinto) |
| Vista previa: campo, valor actual y propuesto | Panel lateral | E2E (captura) |
| No sobrescribir sin confirmación | Campos con texto: desmarcados por defecto; antes de escribir se comprueba que el valor actual siga igual al de la vista previa | E2E |
| Solo datos revisados y con respaldo | El traspaso solo existe para anamnesis finalizadas (revisión y declaración del profesional); valores confirmados, sin propuestas pendientes ni transcripción | Unitarias |
| Sin puntajes, diagnósticos ni clasificaciones inventadas | Solo se copia el texto final de la anamnesis; varios campos hacia uno se unen con su etiqueta | Unitarias |
| Selectores verificables, no coordenadas | `extension/perfiles.js` (id, name, data-*) | Unitaria (busca coordenadas y clics) |
| Evitar errores previsibles antes de empezar | Verifica controles únicos, pertenencia al formulario, posibilidad de editar, textos previos y largos de todos los campos marcados | E2E con campo duplicado, protegido y demasiado largo |
| Detenerse ante cambios | Revalida sesión, pestaña, paciente, atención, formulario, nodos y valores durante el llenado y antes de informar éxito | E2E con cambio de paciente, atención, cuenta y edición simultánea |
| Validar cada valor | Comprueba valor, estado de validación y registro por la página. Solo intenta restaurar un valor rechazado si sigue intacto en la misma atención | E2E con rechazo dinámico y corrección manual |
| Verificar guardado automático | Espera hasta 6 s un cambio del indicador de borrador; si no lo ve, avisa que hay que guardar a mano | E2E |
| Nunca guardar, firmar ni finalizar | El código no hace clics ni envía formularios; el simulador cuenta clics | E2E (contadores en 0) + unitaria |
| No capturar contraseñas, cookies ni tokens | Sin permiso `cookies`, `webRequest`, `tabs` ni `scripting`; los scripts leen solo los selectores del perfil | Unitaria (permisos) |
| Permisos solo para los dominios necesarios | `host_permissions`: el sitio de la app (y `localhost` solo en pruebas; el ZIP publicado lo quita) | Unitaria |
| Sin información clínica en registros | La extensión no escribe en la consola; el servidor registra solo conteos | Unitaria (servidor) |

## Vigencia y privacidad

La versión 0.2 requiere actualizar la extensión y recargar la app. El puente pide los datos
directamente al servidor. Los valores permanecen en la memoria aislada de la pestaña de origen
y se usan en el panel y la ficha durante el traspaso. En `chrome.storage.session` solo hay una
referencia temporal al envío y al documento. No hay contenido clínico en el almacenamiento de la
extensión ni en los mensajes públicos de la página.

- El envío caduca al primero de estos límites, 60 minutos, las 23:59 de Santiago o el vencimiento
  de sesión calculado al emitirlo. Una nueva actividad no prolonga el envío.
- El puente compara una referencia opaca de sesión con `GET /api/session` al preparar la vista,
  cada 15 segundos con el panel abierto y durante el llenado. No renueva la inactividad. Si no
  puede verificar la sesión, retira el envío. La referencia por sí sola no da acceso al servidor.
- Completar, descartar, salir de la sesión, recargar, cerrar o mover a otra ventana la pestaña de
  origen retira el envío. Se exige otra confirmación al cambiar de ficha o recibir otro envío.
  Una respuesta tardía no puede sustituir el último envío ni descartarlo.
- El modo privado usa `incognito: split` con referencia y alarma propias. Hay que permitir su uso
  en los detalles de la extensión y abrir la app y el simulador dentro de la misma ventana privada.
  No se necesitan permisos adicionales sobre sitios, cookies ni el historial.

## Piezas

- `extension/manifest.json`: Manifest V3, permisos `storage`, `sidePanel`, `alarms`.
- `extension/puente.js` consulta al servidor desde la app y comprueba la sesión.
- `extension/background.js` verifica origen, documento y destino, coordina envíos y aplica el vencimiento.
- `extension/ficha.js` + `extension/perfiles.js`: en la ficha; reconocen, verifican y escriben.
- `extension/panel.html|js|css`: panel lateral con la vista previa.
- `GET /api/interviews/:id/traspaso` (servidor): solo anamnesis finalizadas del propio profesional.
- `public/simulador-ficha/`: simulador con datos ficticios, guardado automático, validación de largo y
  herramientas para cambiar paciente, formulario o estructura.
- `public/extension/`: instrucciones e instalación; el ZIP se genera al compilar
  (`scripts/pack-extension.mjs`).

## Opción oficial de integración: qué está confirmado y qué no

Búsqueda en fuentes públicas (02-12-2026):

**Confirmado:**
- El Minsal impulsa una estrategia nacional de interoperabilidad con guías de implementación HL7 FHIR R4
  (consulta abierta en noviembre de 2023), centrada en índice maestro de pacientes, tiempos de espera,
  receta electrónica, prestadores y terminologías
  ([Estrategia de Interoperabilidad en Salud en Chile](https://www.achm.cl/wp-content/uploads/2023/12/Estrategia-de-Interoperabilidad-en-Salud-en-Chile.pdf)).
- Rayen es la ficha de Saydex usada en APS ([referencia académica](https://repositorio.unab.cl/server/api/core/bitstreams/41efd455-04b0-4dbd-81fa-7fd49eb1dd81/content)).

**No encontrado / pendiente:**
- No se encontró documentación pública de una API de Rayen que permita **escribir** anamnesis en la ficha.
  No se inventan endpoints: que exista interoperabilidad (por ejemplo, para leer o enviar a nivel nacional)
  no significa que haya permiso de escritura en la ficha local.
- Hay que preguntar a Saydex/Rayen (a través de TI del establecimiento o del Servicio de Salud) si existe una
  integración oficial de escritura, en qué condiciones y con qué ambiente de pruebas.

## Qué falta para usarlo con Rayen real

1. Autorización de TI del CESFAM y de Saydex/Rayen. Validación con el área legal
   (Ley 20.584, 19.628 y 21.719).
2. Un ambiente de pruebas de Rayen sin pacientes reales para registrar el **perfil real**: selectores de
   paciente, RUT, atención, tipo de formulario, campos, indicador de guardado y criterios de aceptación.
3. Adaptar y revisar la política de orígenes y los permisos para el entorno autorizado. Hoy el
   servicio de la extensión admite únicamente el simulador en el origen exacto de la app.
4. Confirmar que los equipos del CESFAM permiten instalar extensiones (o distribuirla por política de TI).
5. Prueba en Chrome y Edge instalados (las pruebas automáticas son emulación en Chromium).

## Pruebas

- `npm test`: traspaso (solo finalizadas, dueño, sin transcripción ni respaldos, vencimiento), propuestas
  por perfil, permisos mínimos y ausencia de clics o coordenadas.
- `npm run test:e2e:extension` carga la extensión en Chromium y recorre el flujo con el simulador.
  Incluye descarte con el panel abierto, envíos simultáneos, cierre entre pestañas, cambio de cuenta,
  vencimiento abreviado y revocación simulada durante la escritura. El panel se abre como página de
  extensión en la prueba. Queda comprobar el panel lateral en Chrome y Edge instalados.
