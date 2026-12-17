/*
 * Script dentro de la ficha clínica (hoy solo el simulador). Reconoce paciente,
 * atención, tipo de formulario y estructura; escribe SOLO los campos que el
 * profesional confirmó en el panel; verifica que la página aceptó cada valor y
 * detecta el guardado automático. Nunca presiona Guardar, Firmar ni Finalizar,
 * no envía el formulario y no lee contraseñas, cookies ni tokens.
 * No registra contenido clínico en la consola.
 */
(function () {
  "use strict";
  var perfil = null;
  for (var i = 0; i < AA_PERFILES.length; i++) if (AA_PERFILES[i].ruta.test(location.pathname)) perfil = AA_PERFILES[i];

  function unico(sel) {
    var nodos = document.querySelectorAll(sel);
    return nodos.length === 1 ? nodos[0] : null;
  }
  function texto(sel) {
    var el = unico(sel);
    var t = el ? el.textContent.trim() : "";
    return t || null;
  }
  function campo(c) {
    return unico(c.selector);
  }
  function identidad() {
    return {
      rut: texto(perfil.paciente.rut),
      nombre: texto(perfil.paciente.nombre),
      atencion: texto(perfil.atencion),
      formulario: texto(perfil.formulario.selector),
    };
  }
  // Distingue incluso dos formularios con iguales selectores tras un recambio del DOM.
  // El identificador no contiene datos de la ficha y se pierde al abandonar la página.
  var tokens = new WeakMap();
  function token(el) {
    if (!tokens.has(el)) tokens.set(el, crypto.randomUUID());
    return tokens.get(el);
  }
  function huella() {
    if (!perfil.ruta.test(location.pathname)) return null;
    var form = unico(perfil.formulario.raiz);
    var auto = unico(perfil.autoguardado.selector);
    if (!form || !auto || !form.contains(auto)) return null;
    var nodos = [form, auto];
    for (var c of perfil.campos) {
      var el = campo(c);
      if (!el || el.form !== form || !form.contains(el)) return null;
      nodos.push(el);
    }
    return nodos.map(token).join("|");
  }

  function detectar() {
    if (!perfil) return { ok: false, motivo: "Esta página no corresponde a un formulario conocido." };
    var id = identidad();
    if (!id.rut || !id.nombre || !id.atencion || !id.formulario)
      return { ok: false, motivo: "No se pudo identificar al paciente, la atención o el formulario. El conector no escribe sin verificarlos." };
    if (id.formulario !== perfil.formulario.esperado)
      return {
        ok: false,
        identidad: id,
        motivo: "El formulario abierto es «" + id.formulario + "». Este prototipo solo completa «" + perfil.formulario.esperado + "».",
      };
    var firma = huella();
    if (!firma)
      return {
        ok: false,
        identidad: id,
        motivo: "La estructura del formulario cambió o no se reconoce. El conector se detiene para no escribir en el lugar equivocado.",
      };
    return {
      ok: true,
      perfil: { id: perfil.id, nombre: perfil.nombre },
      identidad: id,
      huella: firma,
      campos: perfil.campos.map(function (c) {
        return { clave: c.clave, etiqueta: c.etiqueta, valorActual: campo(c).value };
      }),
    };
  }

  function escribir(el, valor) {
    // Setter nativo + eventos, para que fichas hechas con frameworks registren el cambio.
    var desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value");
    desc.set.call(el, valor);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }
  function espera(ms) {
    return new Promise(function (r) {
      setTimeout(r, ms);
    });
  }
  function aceptado(el, valor) {
    if (el.value !== valor) return false;
    var a = perfil.aceptado;
    if (a.invalido && el.matches(a.invalido)) return false;
    if (a.modelo && el.getAttribute(a.modelo.atributo) !== a.modelo.valor) return false;
    return true;
  }
  function mismaIdentidad(esperado) {
    var id = identidad();
    return (
      id.rut === esperado.rut && id.nombre === esperado.nombre && id.atencion === esperado.atencion && id.formulario === esperado.formulario
    );
  }

  async function vigente(req) {
    try {
      var respuesta = await chrome.runtime.sendMessage({ tipo: "aa:vigente", envioId: req.envioId });
      return respuesta?.ok === true;
    } catch {
      return false;
    }
  }

  async function completar(req) {
    var d = detectar();
    if (!d.ok) return { ok: false, motivo: d.motivo, resultados: [] };
    if (!mismaIdentidad(req.esperado) || d.huella !== req.huella)
      return {
        ok: false,
        motivo: "El paciente, la atención o el formulario cambió desde la vista previa. No se escribió nada.",
        resultados: [],
      };
    var auto = unico(perfil.autoguardado.selector);
    var resultados = [];
    var iniciado = false;
    function detener(motivo) {
      var aviso = iniciado ? " Puede haber cambios parciales o autoguardados. Revisa la ficha." : " No se escribió nada.";
      return { ok: false, motivo: motivo + aviso, resultados: resultados };
    }

    var plan = [];
    for (var cam of req.cambios) {
      var campoPerfil = perfil.campos.find((c) => c.clave === cam.clave);
      if (!campoPerfil || plan.some((p) => p.campo === campoPerfil)) return detener("La selección de campos cambió.");
      plan.push({ campo: campoPerfil, el: campo(campoPerfil), cambio: cam, escrito: false, confirmado: false });
    }
    if (!plan.length) return detener("No hay campos seleccionados.");

    // Comprobar todo el lote antes del primer cambio y después de cada espera.
    // Una edición ajena, incluso en un campo ya escrito, impide seguir o restaurar.
    function revisar(activo = true) {
      if (!activo || !Number.isFinite(req.venceMs) || Date.now() >= req.venceMs) return "El envío dejó de estar disponible.";
      if (!mismaIdentidad(req.esperado) || huella() !== req.huella)
        return "Cambió el paciente, la atención o la estructura de la ficha durante el llenado.";
      for (var p of plan) {
        var el = p.el;
        var titulo = "«" + p.campo.etiqueta + "»";
        if (el.matches(":disabled") || el.readOnly || el.closest("[hidden], [inert]"))
          return "No se puede editar " + titulo + ".";
        if (el.value !== (p.escrito ? p.cambio.valorNuevo : p.cambio.valorAnterior))
          return "El texto de " + titulo + " cambió. Se conservó la edición.";
        if (p.confirmado && !aceptado(el, p.cambio.valorNuevo)) return "La ficha dejó de aceptar " + titulo + ".";
        var limite = Number(el.getAttribute(perfil.formulario.limite));
        var largo = p.cambio.valorNuevo.length;
        if (!p.escrito && ((limite > 0 && largo > limite) || (el.maxLength >= 0 && largo > el.maxLength)))
          return "La ficha no aceptó el valor de " + titulo + " porque supera el largo permitido.";
      }
      return null;
    }

    var antes;
    for (var paso of plan) {
      var error = revisar(await vigente(req));
      if (error) return detener(error);
      // Solo un guardado posterior al último cambio puede respaldar el lote.
      antes = auto.getAttribute(perfil.autoguardado.atributo);
      iniciado = true;
      paso.escrito = true;
      escribir(paso.el, paso.cambio.valorNuevo);
      await espera(200);
      error = revisar();
      if (error) return detener(error);
      if (!aceptado(paso.el, paso.cambio.valorNuevo)) {
        error = revisar(await vigente(req));
        if (error) return detener(error);
        // Restaurar solo el valor rechazado si sigue intacto en la misma atención.
        if (!aceptado(paso.el, paso.cambio.valorNuevo)) {
          paso.escrito = false;
          escribir(paso.el, paso.cambio.valorAnterior);
          resultados.push({ clave: paso.cambio.clave, estado: "rechazado" });
          await espera(200);
          error = revisar();
          if (error) return detener(error);
          var aviso = aceptado(paso.el, paso.cambio.valorAnterior)
            ? "Se restauró el texto anterior."
            : "No se pudo confirmar la restauración del texto anterior.";
          return detener("La ficha no aceptó el valor de «" + paso.campo.etiqueta + "». " + aviso);
        }
      }
      paso.confirmado = true;
      resultados.push({ clave: paso.cambio.clave, estado: "escrito" });
    }

    // Esperar hasta 6 s, sin atribuir el guardado a otra atención o a otros valores.
    var limite = Date.now() + 6000;
    while (Date.now() < limite) {
      await espera(200);
      error = revisar();
      if (error) return detener(error);
      var marca = auto.getAttribute(perfil.autoguardado.atributo);
      if (marca && marca !== antes) break;
    }
    error = revisar(await vigente(req));
    if (error) return detener(error);
    var final = auto.getAttribute(perfil.autoguardado.atributo);
    var guardado = Boolean(final && final !== antes);
    return {
      ok: true,
      resultados: resultados,
      autoguardado: { detectado: guardado },
    };
  }

  var completando = false;
  chrome.runtime.onMessage.addListener(function (msg, sender, responder) {
    if (sender.id !== chrome.runtime.id || sender.tab) return false;
    if (msg && msg.tipo === "aa:detectar") {
      responder(detectar());
      return false;
    }
    if (msg && msg.tipo === "aa:completar") {
      if (completando) {
        responder({ ok: false, motivo: "Ya se está completando esta ficha. Espera y vuelve a revisarla.", resultados: [] });
        return false;
      }
      completando = true;
      completar(msg).finally(() => { completando = false; }).then(responder, function () {
        responder({ ok: false, motivo: "Se detuvo el llenado. Puede haber cambios parciales. Revisa la ficha.", resultados: [] });
      });
      return true;
    }
    return false;
  });
})();
