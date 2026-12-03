# Conector a la ficha clínica (Rayen): prototipo

Estado: **prototipo funcional contra un simulador con datos ficticios.** No se usa con Rayen real ni con
fichas reales. Fecha: 02-12-2026.

## Qué es

Una extensión para Chrome o Edge de computador (carpeta `extension/`) que toma una anamnesis **finalizada**
en Anamnesis Automática y la escribe en el formulario de la ficha clínica, con vista previa y confirmación.

1. En la app, en una anamnesis finalizada, «Enviar a la extensión» (pestaña Finalizar).
2. En la ficha del paciente, el ícono de la extensión abre un panel lateral.
3. El panel muestra paciente, RUT, atención y formulario detectados. El profesional confirma que la
   anamnesis corresponde a ese paciente; sin esa confirmación el botón queda deshabilitado.
4. Para cada campo de la ficha: texto actual y texto propuesto. Un campo con texto distinto solo se
   reemplaza si el profesional lo marca. Lo «No referido» no se escribe, salvo que se pida.
5. «Completar en Rayen» escribe solo lo marcado, verifica cada valor y se detiene. **Nunca presiona
   Guardar, Firmar ni Finalizar**: eso lo hace el profesional.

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
| Detenerse si cambia paciente, formulario o estructura | Huella y re-verificación antes de cada campo | E2E (cambio de paciente y de estructura) |
| Validar que la ficha aceptó cada valor | Valor leído de vuelta, sin `aria-invalid` y registrado por la página; si no, se restaura el anterior y se detiene | E2E (largo máximo) |
| Verificar guardado automático | Espera hasta 6 s un cambio del indicador de borrador; si no lo ve, avisa que hay que guardar a mano | E2E |
| Nunca guardar, firmar ni finalizar | El código no hace clics ni envía formularios; el simulador cuenta clics | E2E (contadores en 0) + unitaria |
| No capturar contraseñas, cookies ni tokens | Sin permiso `cookies`, `webRequest`, `tabs` ni `scripting`; los scripts leen solo los selectores del perfil | Unitaria (permisos) |
| Permisos solo para los dominios necesarios | `host_permissions`: el sitio de la app (y `localhost` solo en pruebas; el ZIP publicado lo quita) | Unitaria |
| Sin información clínica en registros | La extensión no escribe en la consola; el servidor registra solo conteos | Unitaria (servidor) |

**Retención en la extensión:** la anamnesis se guarda solo en `chrome.storage.session` (memoria, inaccesible
para scripts de páginas) y se borra a los 60 minutos, a las 23:59 (corte diario), al cerrar el navegador o
apenas se completa la ficha.

## Piezas

- `extension/manifest.json`: Manifest V3, permisos `storage`, `sidePanel`, `alarms`.
- `extension/puente.js`: en la app; recibe la anamnesis de la propia página (mismo origen).
- `extension/background.js`: valida el origen y el formato; guarda en memoria con vencimiento.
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

1. Autorización de TI del CESFAM y, de ser posible, de Saydex/Rayen. Validación con el área legal
   (Ley 20.584, 19.628 y 21.719).
2. Un ambiente de pruebas de Rayen sin pacientes reales para registrar el **perfil real**: selectores de
   paciente, RUT, atención, tipo de formulario, campos, indicador de guardado y criterios de aceptación.
3. Agregar el dominio de Rayen a `host_permissions` y a los scripts de la ficha (solo ese dominio).
4. Confirmar que los equipos del CESFAM permiten instalar extensiones (o distribuirla por política de TI).
5. Prueba en Chrome y Edge instalados (las pruebas automáticas son emulación en Chromium).

## Pruebas

- `npm test`: traspaso (solo finalizadas, dueño, sin transcripción ni respaldos, vencimiento), propuestas
  por perfil, permisos mínimos y ausencia de clics o coordenadas.
- `npm run test:e2e:extension`: carga la extensión real en Chromium y recorre el flujo completo con el
  simulador, más los casos de detención.
