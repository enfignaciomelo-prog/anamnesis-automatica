# Estado de Anamnesis Automática

Última actualización · revisión de propuestas, edición simultánea y protección de borradores al finalizar.

Orden vigente (decisión del responsable): 1) cuentas y persistencia ✅, 2) vencimiento diario y limpieza local ✅, 3) modo offline cifrado y sincronización ✅, 4) micrófono y transcripción ✅ código / ⚠️ proveedor, 5) llenado con Claude ✅ código / ⚠️ API real. Voz e IA offline: capacidad posterior por evaluar.

**Leyenda:** ✅ Real (funciona de verdad) · 🧪 Simulado (funciona con datos o
lógica de demostración) · ⏳ Pendiente (no existe aún)

## Entrevista

| Función | Estado | Detalle |
|---|---|---|
| Consentimiento antes de escuchar | ✅ | El servidor rechaza iniciar sin consentimiento registrado (quién y cuándo). |
| Iniciar, pausar, reanudar, detener | ✅ | Controles reales. Con Deepgram, cada reanudación inicia una conexión y etiquetas de hablantes nuevas. |
| Indicadores de escucha y conexión | ✅ | Escuchando/Pausada/Detenida; Conectado/Reconectando/Sin conexión. |
| Micrófono | ✅ código / ⚠️ Safari real | Captura PCM con consentimiento en modo cuentas cuando se habilita Deepgram. |
| Transcripción | ✅ código / ⚠️ proveedor | Nova-3, español latinoamericano. El modo de demostración conserva el guion ficticio. |
| Texto provisional separado del definitivo | ✅ | Eventos `interim` y segmentos definitivos distintos en la interfaz. |
| Asignación de hablantes por el profesional | ✅ | La app no asume quién es el paciente; sin asignar, todo queda en revisión. |
| Propuestas con fragmento de respaldo | 🧪 demo / ✅ código Claude | Demostración: extractor de reglas (no IA). Modo cuentas con `CLAUDE_FILL=true`: Claude a pedido, con validación del respaldo en el servidor (ver abajo). Sin Claude, el llenado con micrófono es manual. |
| Clasificación actual / histórico / negado / familiar | 🧪 demo / ✅ código Claude | Reglas en la demostración; con Claude, el servidor exige negación explícita y familiar mencionado en el campo familiar. |
| No convertir lo no mencionado en negación | ✅ | Solo negaciones explícitas; probado. |
| Contradicciones y autocorrecciones | 🧪 | Reglas (dosis, frecuencia, afirmación/negación, «perdón, mejor dicho»). |
| Revisión obligatoria de medicamentos, dosis y alergias | ✅ | Siempre «Requiere revisión». |
| Estados No referido / Propuesto / Requiere revisión / Confirmado | ✅ | |
| No sobrescribir cambios del profesional | ✅ | Información nueva se muestra aparte y vuelve el campo a revisión. |
| Revisión antes de finalizar | ✅ | «Finalizar» enumera los campos pendientes y permite ir directamente a cada uno. Exige detener la escucha, cerrar las ediciones, resolver borradores y esperar el llenado. Un cambio de versión obliga a repetir la declaración de revisión. |
| Cierre ante fallos de guardado | ✅ | La exportación y el traspaso siguen bloqueados hasta que el servidor guarda la versión final. Se puede reintentar después de un error. |
| Exportar texto, Word, PDF | ✅ | Solo después de finalizar; respaldo opcional. |
| Exportar Excel | ✅ | Para plantillas importadas desde Excel (etapa 2). |
| Pausa al pasar a segundo plano (llamada, bloqueo) | ✅ | Se pausa y se explica; no hay escucha en segundo plano. |
| Pausa por pérdida de conexión | ✅ | El servidor pausa si la interfaz se desconecta (8 s). Reconexión automática. |

## Plantillas (etapa 2)

| Función | Estado | Detalle |
|---|---|---|
| Plantilla genérica predeterminada | ✅ | Solo lectura; se puede duplicar. |
| Crear y editar secciones y campos | ✅ | Nombre, tipo de dato, revisión obligatoria, orden, agregar y quitar. |
| Tipo de dato por campo | ✅ | Indica qué reconoce el extractor. Medicamentos y alergias siempre con revisión obligatoria. |
| Versionado | ✅ | Cada guardado crea una versión; se pueden ver las anteriores; las entrevistas conservan la suya; se rechaza guardar sobre una versión desactualizada. |
| Importar DOCX con vista previa y confirmación | ✅ | Marcadores de Word, líneas «Etiqueta:» o con «____», secciones por títulos. |
| Importar XLSX con hoja y celda | ✅ | Etiquetas y nombres definidos; hoja y celda editables; celdas con fórmula no se pueden mapear. |
| Importar PDF con texto | ✅ | Solo propone campos; la exportación usa el formato estándar. |
| PDF escaneado: OCR y revisión manual | ✅ / ⚠️ | OCR en español con tesseract si el servidor lo tiene (incluido en el `Dockerfile`); los campos quedan marcados «Leído por OCR: revisar». Sin OCR (p. ej., Render con runtime Node), se piden los campos a mano. |
| Exportar en el formato de la plantilla (Word) | ✅ | Llena una copia en marcadores o al final de la línea de la etiqueta. Marca «DATOS FICTICIOS» en modo demo. |
| Exportar Excel de plantillas mapeadas | ✅ | Escribe solo en las celdas confirmadas, como texto; no toca fórmulas. |
| Conservación exacta del diseño | ❌ No se promete | Se avisa al importar y al exportar. |
| Seguridad de archivos | ✅ | Máx. 5 MB; rechaza macros (.docm, .xlsm o `vbaProject.bin` aunque se renombre), formatos antiguos y extensiones que no coinciden; límites de descompresión; nunca se ejecutan macros, fórmulas ni scripts; el texto de los archivos se trata solo como datos. |
| Separación entre profesionales | ✅ | Plantillas y archivos originales accesibles solo por su dueño (probado). |
| Persistencia de plantillas | 🧪 | En memoria, como el resto de la demo (PostgreSQL: etapa 5). |

## Cuentas, persistencia y sesión

| Función | Estado | Detalle |
|---|---|---|
| Correo y contraseña con Better Auth | ✅ código / ⚠️ externo | Biblioteca mantenida (sin criptografía propia). Probado en CI con PostgreSQL 16 real; falta probar con Supabase y Resend reales. |
| Verificación de correo obligatoria | ✅ | Sin verificar no se puede entrar (probado). En producción el correo de prueba está prohibido. |
| Recuperación de contraseña | ✅ | Enlace por correo; revoca las sesiones anteriores (probado). |
| Adaptador de correo de pruebas | ✅ | Bandeja en memoria, solo fuera de producción. |
| Persistencia en PostgreSQL | ✅ código / ⚠️ externo | Anamnesis, plantillas, archivos originales y ajustes por propietario. Sobreviven a un reinicio y permiten exportar después (probado en CI). Supabase São Paulo pendiente de conectar. |
| Esquema propio y RLS | ✅ | Esquema `anamnesis` (no expuesto por la API de Supabase), RLS activado en todas las tablas. |
| Separación entre profesionales | ✅ | Identidad tomada de la sesión del servidor; lectura, edición, eliminación, eventos, archivos y exportaciones verificadas (404 para recursos ajenos, probado en memoria y PostgreSQL). |
| Mis anamnesis: búsqueda por fecha y estado | ✅ | Borrador / Revisada; fechas en hora de Chile; última modificación visible. |
| Autoguardado con confirmación del servidor | ✅ | «Guardando», «Guardado» (solo con respuesta del servidor) y «Error al guardar»; el texto en edición se guarda como borrador sin confirmarlo. |
| Ediciones pendientes | ✅ | Al volver a abrir, el borrador se muestra aparte del valor previo, incluso si quedó vacío. Hay que confirmarlo o descartarlo explícitamente. Si falla el envío, conservar la pantalla abierta y reintentar. Un texto que no alcanzó a guardarse puede perderse al cerrar la pestaña o vencer la sesión. |
| Dos pantallas | ✅ | La interfaz envía versiones de la edición, la propuesta y la entrevista. Ante un conflicto conserva el texto local y consulta el del servidor antes de ofrecer una elección. El servidor ordena las revisiones por entrevista dentro del proceso Node. Los clientes antiguos que omitan las versiones carecen de ese control de cambios. |
| Corte diario 23:59 America/Santiago | ✅ | Calculado con zona horaria (probado en 2025–2027 con cambios de horario). Exigido en el servidor; sin bucle al volver a entrar. |
| Vencimiento con la app activa | ✅ | Detiene escucha y canales, limpia y exige nuevo inicio de sesión (E2E con reloj de prueba). |
| App suspendida o cerrada | ✅ / límite | Al reanudar o reabrir se revalida antes de mostrar datos. **No se puede borrar con la app cerrada**; el navegador no garantiza borrado físico puntual. |
| Aviso 5 minutos antes del corte | ✅ | Intenta guardar los borradores e informa si falla; no retrasa el cierre. |
| Bloqueo por inactividad configurable | ✅ | 5, 15, 30 o 60 minutos; exigido en servidor **por sesión**: solo la sesión que escucha queda exenta, no la cuenta (un teléfono inactivo caduca aunque el PC esté escuchando). |
| Escucha ligada a su sesión | ✅ | La escucha pertenece a la sesión que la inició o reanudó. Cerrar una sesión observadora no la detiene; revocar, vencer o cerrar la sesión dueña sí la pausa, aunque no tenga pantalla conectada (probado con dos dispositivos de la misma cuenta). |
| Cierre manual y entre pestañas | ✅ | Propagado a otras pestañas; cancela peticiones; una respuesta tardía no repuebla datos; «Atrás» no muestra contenido clínico (E2E). |
| Canales en vivo ligados a su sesión | ✅ | El servidor cierra cada canal al llegar el corte (temporizador del servidor), si la sesión se revoca por otra vía (p. ej., cambio de contraseña) o por inactividad, sin esperar otra petición. Cerrar sesión en un dispositivo no cierra los de otro (probado en memoria y PostgreSQL). |
| TLS con PostgreSQL | ✅ | En producción: TLS obligatorio con verificación del certificado (`DATABASE_CA_CERT`); se rechazan `DATABASE_SSL=disable`, `sslmode` que no verifica y cualquier `rejectUnauthorized:false`. Sin TLS solo para PostgreSQL local de pruebas. |
| Cookies | ✅ | HttpOnly, SameSite, Secure con HTTPS; verificación de origen en cambios. |
| Sin datos clínicos en el navegador | ✅ (con una excepción) | Sin localStorage ni sessionStorage; caché solo pública; limpieza de versiones anteriores; `Clear-Site-Data: "cache"` al cerrar. **Excepción explícita:** los borradores manuales sin conexión, cifrados en IndexedDB hasta el corte diario (ver abajo). |
| Eliminación del historial en el servidor | ✅ | **Desactivada por defecto**: las anamnesis guardadas, incluidas las finalizadas, no se eliminan automáticamente. Solo se activa si el profesional la configura y la confirma (30, 90 o 365 días sin actividad). Independiente de la limpieza local. Botón para eliminar una anamnesis. |
| Audio no guardado | ✅ | El audio se transmite y la aplicación conserva únicamente el texto transcrito. |
| Sin contenido clínico en registros | ✅ | Probado. |
| Explicación de datos por proveedor | ✅ | Incluye Supabase y Resend. |
| No ejecutar macros ni instrucciones de archivos | ✅ | Ver plantillas. |
| Claves solo en servidor | ✅ | Variables de entorno; ver `docs/DESPLIEGUE.md`. |

## Plataforma

| Función | Estado | Detalle |
|---|---|---|
| PWA instalable (manifiesto, íconos, service worker) | ✅ | Probar «Agregar a inicio» en Safari tras el despliegue. |
| Diseño móvil primero y computador | ✅ | Probado en 390×844 y 1280×900 (Chromium). |
| Backend sirve la interfaz compilada | ✅ | Un solo proceso Node. |
| Compilación con Vite | ✅ | Verificada en la CI de GitHub. En el entorno de Claude Code sin registro npm se usa esbuild. |
| Verificación de tipos (interfaz y servidor) | ✅ | `tsc` en la CI de GitHub. |
| Despliegue HTTPS | ⏳ | `render.yaml` preparado (demo por defecto; cuentas con secretos en el panel). Sin probar. Render no tiene región en Sudamérica: el servidor procesaría datos en EE. UU.; revisar con el CESFAM. |
| Prueba en Safari real de iPhone | ⏳ | Las pruebas automáticas son **emulación en Chromium** con tamaño de iPhone, no Safari real. |

## Pruebas

- La CI usa PostgreSQL 16, Better Auth y correo de prueba.
- `npm test`: pruebas unitarias y de integración (extractor y casos clínicos pedidos, API, autorización,
  exportación, retención, registros, service worker, importación, versionado,
  exportación en formato original, macros, OCR).
- `npm run test:e2e:voz`: captura PCM en Chromium con micrófono simulado y proveedor WebSocket local.
- `npm run test:e2e:claude` verifica el llenado simulado y la revisión en PC. Incluye dos pestañas, un fallo al confirmar, la comparación de versiones, cambios de hablante, autoguardado lento y exportación del valor definitivo. En el artefacto `capturas-e2e`, ver `51-campos-pendientes.png` y `52-revision-conflicto.png`.
- `npm run test:e2e`: flujos de demostración, plantillas y sesión con Playwright.
  **Emulación en Chromium** con tamaño de iPhone y computador; no son pruebas en Safari real.
- Archivos de prueba ficticios en `tests/fixtures` (`npm run fixtures` los regenera).
- La CI de GitHub ejecuta tipos, pruebas, compilación con Vite y E2E en cada push y PR.

## Modo sin conexión manual (etapa 3 del orden vigente)

| Función | Estado | Detalle |
|---|---|---|
| Preparar el dispositivo | ✅ | Con conexión y sesión: descarga las plantillas y el corte de la sesión; el profesional elige una frase de desbloqueo (mín. 10 caracteres, distinta de la contraseña). |
| Escribir anamnesis a mano sin conexión | ✅ | Sin micrófono ni propuestas. Lo escrito queda como edición del profesional; lo vacío, «No referido». |
| Cifrado en el dispositivo | ✅ | Web Crypto: PBKDF2-SHA-256 (600.000 iteraciones) envuelve una clave AES-GCM de 256 bits no exportable; cada registro con IV propio y datos asociados. En claro solo: huella del profesional, corte, sal e IV (E2E verifica que no aparecen textos, nombres ni plantillas). |
| Espacios por profesional | ✅ | Cada profesional tiene su espacio y su frase; otro profesional del mismo dispositivo no lo ve ni lo abre (probado). |
| Desbloqueo local | ✅ | No contacta al servidor ni prolonga la sesión (probado). Se bloquea al ocultar la página, por inactividad, con «Bloquear» y al cerrar sesión. |
| Estados | ✅ | «Guardado en este dispositivo», «Pendiente de sincronizar», «Sincronizado con tu cuenta», «Error de sincronización». |
| Sincronización idempotente | ✅ | Identificador del borrador + revisión; reenviar (respuesta perdida, dos pestañas, reinicio del servidor) no crea copias. PostgreSQL guarda la anamnesis y el vínculo en una transacción. Una revisión con otro contenido devuelve 409. |
| Sincronización durante la revisión | ✅ | Para una entrevista ya vinculada, las ediciones y el cierre esperan a que termine la sincronización en curso. Si entró una versión nueva, el servidor pide volver a revisarla antes de finalizar. Verificado con PostgreSQL en un proceso Node. |
| Conflictos sin sobrescritura | ✅ | Si la anamnesis se editó, finalizó o eliminó en la cuenta, el servidor responde 409; el dispositivo conserva su copia y el profesional elige: ver, guardar como anamnesis nueva o descartar. |
| Tras sincronizar | ✅ | Se elimina el contenido del dispositivo; queda solo la referencia. Revisión y finalización en Mis anamnesis. |
| Corte diario | ✅ / límite | «Los borradores guardados solo en este dispositivo se eliminan en el corte diario, aunque no se hayan sincronizado.» Aviso 5 minutos antes (intenta sincronizar), eliminación al llegar el corte con la app abierta, y al reabrir antes de mostrar nada. También si el reloj del equipo retrocede. Con la app cerrada no se puede borrar en el momento exacto. |
| Cerrar sesión | ✅ | Conserva los borradores cifrados hasta el corte (para no perder trabajo hecho sin conexión); se pueden eliminar a mano. |
| Abrir la app sin conexión | ✅ | El service worker precarga la app; sin servidor se ofrece desbloquear los borradores del dispositivo. |
| Guardado en varias pestañas | ✅ | IndexedDB confirma la revisión que se está editando y rechaza la segunda escritura concurrente. El editor conserva el texto y permite guardarlo como copia. Los guardados tardíos no recrean espacios eliminados. |
| Voz e IA sin conexión | ⏳ Evaluación | Ver `docs/VOZ_IA_OFFLINE.md`. No implementado. |

## Llenado asistido con Claude (etapa 5 del orden vigente)

| Función | Estado | Detalle |
|---|---|---|
| Activación explícita | ✅ | `CLAUDE_FILL=true` + `ANTHROPIC_API_KEY`, solo modo cuentas. La clave sola no activa nada. La demostración no llama a servicios externos. |
| Clave solo en el servidor | ✅ | Variables del panel de despliegue; nunca en el navegador ni en registros. |
| Integración con la API | ⚠️ código sin verificar contra la API real | SDK oficial `@anthropic-ai/sdk` 0.137.0, `claude-opus-5-5`, salida estructurada `json_schema`, streaming, `fallbacks: "default"` desactivable. Ver `docs/DESPLIEGUE.md`. |
| Entrada | ✅ | Segmentos definitivos, roles asignados y versión de plantilla guardada en la entrevista; la transcripción va como datos. |
| Validación del respaldo en el servidor | ✅ | Se cotejan palabras, números, fracciones y unidades con la cita literal y su contexto. Se comprueban negaciones, antecedentes y referencias familiares en la frase. Una pregunta del profesional solo aporta contexto en respuestas breves directas y sin cantidades en la pregunta. Se informa cuántas propuestas se descartan. |
| Límites del cotejo | ⚠️ | Son controles de texto. Pueden rechazar paráfrasis válidas o datos repartidos en varios turnos y pasar por alto ambigüedades. Se debe comprobar el sentido clínico, las dosis y quién habla antes de confirmar. |
| «No referido» | ✅ | Lo no propuesto queda «No referido»; no se deducen negaciones. |
| Revisión obligatoria | ✅ | Medicamentos, dosis, alergias, contradicciones, duda, acompañante y hablante sin asignar los decide el servidor, no el modelo. |
| Contradicciones | ✅ | Ambas versiones visibles con su respaldo (misma clave o afirmación frente a negación). |
| Correcciones manuales | ✅ | Una respuesta que llega después de una edición no la sobrescribe; la propuesta nueva queda a la vista para revisar. |
| Fallos | ✅ | Error del proveedor, rechazo, respuesta incompleta o inválida: se informa y se puede continuar manualmente. |
| Respuestas tardías | ✅ | Se vuelve a comprobar la sesión al llegar la respuesta. Se descarta tras cierre de sesión, inactividad, corte diario, revocación, cambio de transcripción o de hablantes y sustitución de la solicitud. |
| Corrección de hablantes | ✅ | Reasignar una voz cancela el llenado en curso y retira las propuestas de Claude. El texto profesional se conserva. Los campos confirmados vinculados a esa voz, incluida la pregunta de contexto, vuelven a revisión. |
| Persistencia | ✅ | Migración `005_ai_fill.sql` (columna `ai` en la fila de la entrevista, mismo dueño y RLS). |
| Calidad en español de Chile | ⏳ | Requiere prueba con la API real y transcripciones ficticias. |

## Conector a la ficha clínica (Rayen): prototipo

| Función | Estado | Detalle |
|---|---|---|
| Extensión Chrome/Edge (Manifest V3) | ✅ prototipo | `extension/`; instalación desde `/extension/` de la app. |
| Envío desde la app | ✅ | Solo anamnesis finalizadas. El puente consulta al servidor y mantiene los valores en memoria mientras el documento de origen siga abierto. |
| Sesión y ventana | ✅ en Chromium | La referencia caduca como máximo a los 60 minutos, al corte diario o al vencer la sesión. Acceso privado separado. El panel solo admite la ficha activa en la misma ventana y origen. |
| Vista previa y confirmación de paciente | ✅ | Paciente, RUT, atención y formulario; campo por campo, actual y propuesto. |
| Validación previa y durante la escritura | ✅ en el simulador | Se comprueban todos los destinos marcados antes de escribir. Ante un cambio inesperado se detiene el llenado. Los campos ya aceptados pueden quedar autoguardados y deben revisarse. |
| Nunca guardar ni firmar | ✅ | Sin clics ni envío de formularios. |
| Simulador de ficha | ✅ | `/simulador-ficha/`, datos ficticios, sin marca de Rayen. |
| Perfil de la ficha real de Rayen | ⏳ | Requiere autorización y ambiente de pruebas. Ver `docs/CONECTOR_RAYEN.md`. |
| Integración oficial de escritura | ⏳ | No hay documentación pública; consultar con Saydex/Rayen vía TI. |
