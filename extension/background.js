/*
 * Servicio de la extensión. Guarda la anamnesis recibida SOLO en
 * chrome.storage.session (memoria; se borra al cerrar el navegador), sin acceso
 * para los scripts de página, y la elimina al vencer (60 minutos o corte diario
 * de las 23:59, lo que llegue primero).
 */
"use strict";
var ORIGENES_APP = ["https://anamnesis-automatica.onrender.com", "http://localhost"];

function origenPermitido(origen) {
  return ORIGENES_APP.some(function (o) {
    return origen === o || (o === "http://localhost" && /^http:\/\/localhost(:\d+)?$/.test(origen));
  });
}

function valido(t) {
  return (
    t &&
    t.kind === "anamnesis-automatica/traspaso" &&
    t.version === 1 &&
    typeof t.interviewId === "string" &&
    typeof t.expiresAt === "string" &&
    !isNaN(Date.parse(t.expiresAt)) &&
    Array.isArray(t.fields) &&
    t.fields.length <= 200 &&
    t.fields.every(function (f) {
      return f && typeof f.id === "string" && typeof f.label === "string" && typeof f.value === "string" && f.value.length <= 10000;
    })
  );
}

chrome.storage.session.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
chrome.runtime.onInstalled.addListener(function () {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
});
chrome.runtime.onStartup.addListener(function () {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
});

async function leer() {
  var r = await chrome.storage.session.get("traspaso");
  var t = r.traspaso;
  if (t && Date.now() >= Date.parse(t.expiresAt)) {
    await chrome.storage.session.remove("traspaso");
    return null;
  }
  return t || null;
}

chrome.alarms.onAlarm.addListener(function (a) {
  if (a.name === "aa-vence") chrome.storage.session.remove("traspaso");
});

chrome.runtime.onMessage.addListener(function (msg, sender, responder) {
  if (!msg || typeof msg.tipo !== "string" || sender.id !== chrome.runtime.id) return false;
  if (msg.tipo === "aa:guardar-traspaso") {
    // Solo desde el puente en la app (pestaña con origen permitido).
    if (!sender.tab || !origenPermitido(sender.origin)) return responder({ ok: false, mensaje: "Origen no permitido." }), false;
    if (!valido(msg.traspaso)) return responder({ ok: false, mensaje: "La anamnesis recibida no es válida." }), false;
    if (Date.now() >= Date.parse(msg.traspaso.expiresAt)) return responder({ ok: false, mensaje: "La anamnesis ya venció." }), false;
    chrome.storage.session.set({ traspaso: msg.traspaso }).then(function () {
      chrome.alarms.create("aa-vence", { when: Date.parse(msg.traspaso.expiresAt) });
      responder({ ok: true });
    });
    return true;
  }
  // El resto, solo desde páginas de la propia extensión (panel), nunca desde scripts en sitios web.
  if (!sender.url || sender.url.indexOf(chrome.runtime.getURL("")) !== 0) return false;
  if (msg.tipo === "aa:leer-traspaso") {
    leer().then(function (t) {
      responder({ traspaso: t });
    });
    return true;
  }
  if (msg.tipo === "aa:descartar") {
    chrome.storage.session.remove("traspaso").then(function () {
      chrome.alarms.clear("aa-vence");
      responder({ ok: true });
    });
    return true;
  }
  return false;
});
