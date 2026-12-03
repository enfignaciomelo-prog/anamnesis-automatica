/*
 * Puente en la app Anamnesis Automática: recibe de la propia página (mismo
 * origen) una anamnesis finalizada y la entrega a la extensión. No lee cookies,
 * contraseñas ni otros datos de la página.
 */
(function () {
  "use strict";
  var VERSION = chrome.runtime.getManifest().version;
  function avisar(tipo, extra) {
    window.postMessage(Object.assign({ fuente: "aa-extension", tipo: tipo, version: VERSION }, extra || {}), location.origin);
  }
  window.addEventListener("message", function (e) {
    if (e.source !== window || e.origin !== location.origin) return;
    var d = e.data;
    if (!d || d.fuente !== "aa-app") return;
    if (d.tipo === "aa:hay-extension") return avisar("aa:extension-presente");
    if (d.tipo === "aa:traspaso") {
      chrome.runtime.sendMessage({ tipo: "aa:guardar-traspaso", traspaso: d.traspaso }, function (r) {
        if (chrome.runtime.lastError || !r || !r.ok)
          return avisar("aa:traspaso-error", { mensaje: (r && r.mensaje) || "La extensión no pudo recibir la anamnesis." });
        avisar("aa:traspaso-recibido");
      });
    }
  });
  avisar("aa:extension-presente");
})();
