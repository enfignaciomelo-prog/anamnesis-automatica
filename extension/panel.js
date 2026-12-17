/*
 * Panel lateral: muestra la anamnesis recibida, reconoce la ficha abierta,
 * exige confirmar paciente/atención/formulario y muestra campo por campo el
 * valor actual y el propuesto. Un campo con contenido distinto nunca se
 * reemplaza sin marcarlo. No registra contenido clínico en la consola.
 */
(function () {
  "use strict";
  var $ = function (id) {
    return document.getElementById(id);
  };
  const clave = chrome.extension.inIncognitoContext ? "envio-privado" : "envio";
  let ventana, revision = 0, vence, comprobacion;
  var estado = { envioId: null, traspaso: null, tabId: null, deteccion: null, perfil: null, filas: [], ocupado: false };

  function el(tag, attrs, hijos) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "texto") e.textContent = attrs[k];
      else if (k === "clase") e.className = attrs[k];
      else e.setAttribute(k, attrs[k]);
    });
    (hijos || []).forEach(function (h) {
      if (h) e.appendChild(h);
    });
    return e;
  }
  function limpiar(n) {
    while (n.firstChild) n.removeChild(n.firstChild);
  }
  function aviso(n, clase, texto) {
    limpiar(n);
    n.appendChild(el("p", { clase: "aviso " + clase, texto: texto, role: clase === "alto" ? "alert" : "status" }));
  }
  function hora(iso) {
    return new Date(iso).toLocaleString("es-CL", { timeZone: "America/Santiago", dateStyle: "short", timeStyle: "short" });
  }
  function enviar(msg) {
    return new Promise(function (ok) {
      chrome.runtime.sendMessage({ ...msg, windowId: ventana }, function (r) {
        ok(chrome.runtime.lastError ? null : r);
      });
    });
  }
  function aPestana(tabId, msg) {
    return new Promise(function (ok) {
      chrome.tabs.sendMessage(tabId, msg, function (r) {
        ok(chrome.runtime.lastError ? null : r);
      });
    });
  }

  // Borrar también los valores ocultos y las referencias de los manejadores.
  function limpiarVista() {
    revision++;
    clearTimeout(vence);
    clearInterval(comprobacion);
    estado.envioId = estado.traspaso = estado.deteccion = estado.tabId = null;
    estado.filas = [];
    $("s-vista").hidden = true;
    $("s-ficha").hidden = true;
    $("c-paciente").checked = $("c-noref").checked = false;
    $("b-completar").disabled = true;
    for (const id of ["anamnesis", "ficha", "vista", "sin-destino", "c-paciente-txt"]) limpiar($(id));
  }

  async function iniciar(manual) {
    if (estado.ocupado || ventana === undefined) return;
    limpiarVista();
    const turno = revision;
    if (manual === true) limpiar($("s-resultado"));
    const r = await enviar({ tipo: "aa:leer-traspaso" });
    if (turno !== revision) return;
    var n = $("anamnesis");
    if (!r?.traspaso || r.venceMs <= Date.now()) {
      aviso(n, "info", "No hay ninguna anamnesis lista. Abre una anamnesis finalizada en esta ventana y toca «Enviar a la extensión».");
      return;
    }
    const { envioId, traspaso: t, venceMs } = r;
    estado.traspaso = t;
    estado.envioId = envioId;
    vence = setTimeout(() => iniciar(true), venceMs - Date.now());
    comprobacion = setInterval(async () => {
      const sesion = await enviar({ tipo: "aa:revalidar", envioId });
      if (revision === turno && !sesion?.ok) iniciar(true);
    }, 15000);
    var conDatos = t.fields.filter(function (f) {
      return !f.notReported;
    }).length;
    n.appendChild(
      el("dl", { clase: "datos" }, [
        el("dt", { texto: "Anamnesis" }),
        el("dd", { texto: t.title + (t.demo ? " (demostración, datos ficticios)" : "") }),
        el("dt", { texto: "Finalizada" }),
        el("dd", { texto: hora(t.finalizedAt) + " por " + t.professionalName }),
        el("dt", { texto: "Campos con datos" }),
        el("dd", { texto: conDatos + " de " + t.fields.length }),
        el("dt", { texto: "Disponible hasta" }),
        el("dd", { texto: hora(t.expiresAt) }),
      ]),
    );
    var b = el("button", { type: "button", clase: "sec", texto: "Descartar esta anamnesis de la extensión" });
    b.addEventListener("click", async function () {
      limpiarVista();
      await enviar({ tipo: "aa:descartar", envioId });
      await iniciar(true);
    });
    n.appendChild(b);
    $("s-ficha").hidden = false;
    const [tab] = await chrome.tabs.query({ windowId: ventana, active: true, url: AA_PERFILES.flatMap(p => p.urls) });
    if (turno !== revision) return;
    n = $("ficha");
    if (!tab?.url || new URL(tab.url).origin !== r.origen || tab.incognito !== chrome.extension.inIncognitoContext) {
      aviso(n, "info", "Activa la pestaña del simulador de ficha en esta misma ventana.");
      return;
    }
    estado.tabId = tab.id;
    var d = await aPestana(tab.id, { tipo: "aa:detectar" });
    if (turno !== revision) return;
    estado.deteccion = d;
    if (!d) return aviso(n, "alto", "No se pudo leer la ficha. Recarga la pestaña de la ficha y vuelve a revisar.");
    limpiar(n);
    if (d.identidad) {
      n.appendChild(
        el("dl", { clase: "datos" }, [
          el("dt", { texto: "Paciente" }),
          el("dd", { texto: d.identidad.nombre || "—" }),
          el("dt", { texto: "RUT" }),
          el("dd", { texto: d.identidad.rut || "—" }),
          el("dt", { texto: "Atención" }),
          el("dd", { texto: d.identidad.atencion || "—" }),
          el("dt", { texto: "Formulario" }),
          el("dd", { texto: d.identidad.formulario || "—" }),
        ]),
      );
    }
    if (!d.ok) {
      n.appendChild(el("p", { clase: "aviso alto", role: "alert", texto: d.motivo }));
      return;
    }
    if (estado.traspaso) vistaPrevia();
  }

  function vistaPrevia() {
    var d = estado.deteccion;
    estado.perfil = AA_PERFILES.find(function (p) {
      return p.id === d.perfil.id;
    });
    var prop = aaPropuestas(estado.perfil, estado.traspaso, $("c-noref").checked);
    var actuales = {};
    d.campos.forEach(function (c) {
      actuales[c.clave] = c.valorActual;
    });
    $("c-paciente-txt").textContent =
      "Confirmo que esta anamnesis corresponde a " +
      d.identidad.nombre +
      " (RUT " +
      d.identidad.rut +
      "), atención " +
      d.identidad.atencion +
      ", formulario «" +
      d.identidad.formulario +
      "».";
    var lista = $("vista");
    limpiar(lista);
    estado.filas = prop.filas.map(function (f) {
      var actual = actuales[f.clave] || "";
      var accion =
        f.valor === null
          ? "sin-datos"
          : actual.trim() === f.valor.trim()
            ? "igual"
            : actual.trim() === ""
              ? "completar"
              : "reemplazar";
      var fila = { clave: f.clave, etiqueta: f.etiqueta, actual: actual, propuesto: f.valor, accion: accion, marcado: accion === "completar" };
      var check = el("input", { type: "checkbox", id: "f-" + f.clave });
      check.checked = fila.marcado;
      check.disabled = accion === "sin-datos" || accion === "igual";
      check.addEventListener("change", function () {
        fila.marcado = check.checked;
      });
      var titulo = {
        completar: "Se completará",
        reemplazar: "Ya tiene texto: marca para reemplazarlo",
        igual: "Sin cambios",
        "sin-datos": "Sin datos en la anamnesis: no se escribe",
      }[accion];
      lista.appendChild(
        el("li", { clase: "fila " + accion }, [
          el("label", { for: "f-" + f.clave, clase: "cab" }, [check, el("strong", { texto: f.etiqueta }), el("span", { clase: "accion", texto: titulo })]),
          accion === "sin-datos"
            ? null
            : el("div", { clase: "valores" }, [
                el("div", { clase: "actual" }, [el("span", { clase: "rot", texto: "En la ficha" }), el("p", { texto: actual || "(vacío)" })]),
                el("div", { clase: "nuevo" }, [el("span", { clase: "rot", texto: "Anamnesis" }), el("p", { texto: f.valor })]),
              ]),
        ]),
      );
      return fila;
    });
    var sd = $("sin-destino");
    limpiar(sd);
    if (prop.sinDestino.length)
      sd.appendChild(
        el("p", {
          clase: "aviso info",
          texto:
            "Sin campo equivalente en este formulario (no se escriben): " +
            prop.sinDestino
              .map(function (f) {
                return f.label;
              })
              .join(", ") +
            ".",
        }),
      );
    $("c-paciente").checked = false;
    $("b-completar").disabled = true;
    $("s-vista").hidden = false;
  }

  async function completar() {
    if (estado.ocupado || !estado.envioId || !estado.deteccion?.ok || !$("c-paciente").checked) return;
    var d = estado.deteccion;
    var cambios = estado.filas
      .filter(function (f) {
        return f.marcado && f.propuesto !== null && (f.accion === "completar" || f.accion === "reemplazar");
      })
      .map(function (f) {
        return { clave: f.clave, valorAnterior: f.actual, valorNuevo: f.propuesto };
      });
    var res = $("s-resultado");
    if (!cambios.length) return aviso(res, "info", "No hay campos marcados para completar.");
    const { tabId, envioId, filas } = estado;
    estado.ocupado = true;
    limpiarVista();
    aviso(res, "info", "Completando…");
    const r = await enviar({
      tipo: "aa:completar", envioId, tabId, esperado: d.identidad, huella: d.huella, cambios,
    });
    estado.ocupado = false;
    await iniciar();
    limpiar(res);
    if (!r || (estado.envioId && estado.envioId !== envioId) || (!r.ok && !estado.envioId))
      return aviso(res, "alto", "El envío o la ficha cambió. Puede haber cambios parciales. Revisa la ficha antes de continuar.");
    var etiquetas = {};
    filas.forEach(function (f) {
      etiquetas[f.clave] = f.etiqueta;
    });
    var escritos = r.resultados.filter(function (x) {
      return x.estado === "escrito";
    });
    res.appendChild(
      el("p", {
        clase: "aviso " + (r.ok ? "ok" : "alto"),
        role: r.ok ? "status" : "alert",
        texto: r.ok ? "Se completaron " + escritos.length + " de " + cambios.length + " campos marcados." : r.motivo,
      }),
    );
    if (escritos.length)
      res.appendChild(
        el(
          "ul",
          { clase: "escritos" },
          escritos.map(function (x) {
            return el("li", { texto: "Escrito: " + etiquetas[x.clave] });
          }),
        ),
      );
    if (r.ok)
      res.appendChild(
        el("p", {
          clase: "aviso " + (r.autoguardado && r.autoguardado.detectado ? "ok" : "precaucion"),
          texto:
            r.autoguardado && r.autoguardado.detectado
              ? "La ficha guardó un borrador automático. Revisa los cambios antes de guardar o firmar."
              : "No se detectó guardado automático. Revisa el formulario y guárdalo tú en la ficha.",
        }),
      );
  }

  $("b-detectar").addEventListener("click", () => iniciar(true));
  $("c-paciente").addEventListener("change", () => {
    $("b-completar").disabled = !estado.envioId || !$("c-paciente").checked || estado.ocupado;
  });
  $("c-noref").addEventListener("change", function () {
    if (estado.deteccion?.ok && estado.traspaso) vistaPrevia();
  });
  $("b-completar").addEventListener("click", completar);
  chrome.storage.session.onChanged.addListener((cambios) => {
    if (cambios[clave]) iniciar(true);
  });
  chrome.tabs.onUpdated.addListener((id, info, tab) => {
    if (tab.windowId === ventana && tab.active && info.status) iniciar();
  });
  chrome.tabs.onActivated.addListener(({ windowId }) => {
    if (windowId === ventana) iniciar();
  });
  chrome.windows.getCurrent().then(w => {
    ventana = w.id;
    iniciar();
  });
})();
