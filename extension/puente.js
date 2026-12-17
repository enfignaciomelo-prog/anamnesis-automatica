/*
 * Solo la pestaña de origen conserva el contenido, en la memoria aislada del
 * puente. La página solicita una entrevista por id, nunca propone valores.
 */
(function () {
  "use strict";
  let actual = null;
  let pendiente = null;
  let temporizador;
  let cerrada = false;

  function avisar(tipo, solicitud, mensaje) {
    window.postMessage({ fuente: "aa-extension", tipo, protocolo: 2, solicitud, mensaje }, location.origin);
  }

  function retirar(notificar = true) {
    const anterior = actual;
    actual = null;
    clearTimeout(temporizador);
    if (!anterior) return;
    avisar("aa:traspaso-retirado", anterior.solicitud);
    if (notificar) {
      chrome.runtime.sendMessage({ tipo: "aa:retirar", envioId: anterior.envioId }).catch(() => {});
    }
  }

  function cerrar() {
    cerrada = true;
    pendiente?.abort();
    retirar();
  }
  window.addEventListener("aa:fin-sesion", cerrar);
  window.addEventListener("pagehide", cerrar);
  window.addEventListener("pageshow", (e) => { if (e.persisted) cerrada = false; });

  async function consultar(ruta, signal) {
    const r = await fetch(ruta, { credentials: "same-origin", cache: "no-store", redirect: "error", signal });
    if (!r.ok) throw new Error();
    return r.json();
  }

  async function preparar({ id, sessionMark, solicitud }) {
    if (cerrada || typeof solicitud !== "string" || !sessionMark || !/^[a-f0-9-]{36}$/i.test(id)) return;
    pendiente?.abort();
    retirar();
    const peticion = new AbortController();
    pendiente = peticion;
    const envioId = crypto.randomUUID();
    actual = { envioId, solicitud };
    const inicio = Date.now();
    const limite = setTimeout(() => peticion.abort(), 10000);
    try {
      const reserva = await chrome.runtime.sendMessage({ tipo: "aa:reservar", envioId });
      if (actual?.envioId !== envioId || cerrada) return;
      if (!reserva?.ok) throw new Error();
      const t = await consultar("/api/interviews/" + id + "/traspaso", peticion.signal);
      if (actual?.envioId !== envioId || cerrada) return;
      // Usar el tiempo restante del servidor aunque el reloj del PC esté atrasado.
      const duracion = Date.parse(t.expiresAt) - Date.parse(t.createdAt);
      const venceMs = inicio + duracion;
      if (t.kind !== "anamnesis-automatica/traspaso" || t.version !== 1 || t.interviewId !== id ||
          t.sessionMark !== sessionMark || !(duracion <= 3600000 && venceMs > Date.now()) ||
          !Array.isArray(t.fields) || t.fields.length > 200 ||
          !t.fields.every(f => typeof f.value === "string" && f.value.length <= 10000)) throw new Error();

      actual = { envioId, solicitud, venceMs, traspaso: t };
      temporizador = setTimeout(retirar, venceMs - Date.now());
      const r = await chrome.runtime.sendMessage({ tipo: "aa:guardar-traspaso", envioId, venceMs });
      if (actual?.envioId !== envioId || cerrada) return;
      if (!r?.ok) throw new Error();
      avisar("aa:traspaso-recibido", solicitud);
    } catch {
      if (actual?.envioId !== envioId || cerrada) return;
      retirar();
      avisar("aa:traspaso-error", solicitud, "No se pudo verificar el envío. Revisa tu sesión y vuelve a intentarlo.");
    } finally {
      clearTimeout(limite);
      if (pendiente === peticion) pendiente = null;
    }
  }

  window.addEventListener("message", (e) => {
    if (e.source !== window || e.origin !== location.origin || e.data?.fuente !== "aa-app") return;
    if (e.data.tipo === "aa:hay-extension") avisar("aa:extension-presente");
    if (e.data.tipo === "aa:traspaso") void preparar(e.data);
  });

  // Consultar la sesión no prolonga la inactividad. La comprobación se repite
  // antes de mostrar una vista previa y antes de cada cambio en el simulador.
  async function comprobar(envio, incluirDatos) {
    try {
      const s = await consultar("/api/session", AbortSignal.timeout(5000));
      if (actual !== envio || cerrada) return null;
      const ahora = Date.parse(s.serverTime);
      if (s.sessionMark === envio.traspaso.sessionMark && Date.now() < envio.venceMs &&
          ahora < Math.min(Date.parse(s.expiresAt), Date.parse(envio.traspaso.expiresAt))) {
        return incluirDatos ? { ok: true, traspaso: envio.traspaso } : { ok: true };
      }
    } catch { /* Ante la duda se retira el envío. */ }
    if (actual === envio) retirar();
    return null;
  }

  chrome.runtime.onMessage.addListener((msg, sender, responder) => {
    if (sender.id !== chrome.runtime.id || sender.tab || !actual || msg.envioId !== actual.envioId) return false;
    if (msg.tipo === "aa:olvidar") {
      retirar(false);
      responder({ ok: true });
    }
    if (msg.tipo !== "aa:consultar" || !actual.traspaso) return false;
    comprobar(actual, msg.incluirDatos).then(responder);
    return true;
  });
})();
