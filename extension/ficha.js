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

  function texto(sel) {
    var el = document.querySelector(sel);
    var t = el ? el.textContent.trim() : "";
    return t || null;
  }
  function campo(c) {
    return document.querySelector(c.selector);
  }
  function identidad() {
    return {
      rut: texto(perfil.paciente.rut),
      nombre: texto(perfil.paciente.nombre),
      atencion: texto(perfil.atencion),
      formulario: texto(perfil.formulario.selector),
    };
  }
  function faltantes() {
    var f = perfil.estructura.filter(function (s) {
      return !document.querySelector(s);
    });
    perfil.campos.forEach(function (c) {
      if (!campo(c)) f.push(c.selector);
    });
    return f;
  }
  function huella(id) {
    return [perfil.id, id.rut, id.atencion, id.formulario, perfil.campos.length, faltantes().length].join("|");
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
    if (faltantes().length)
      return {
        ok: false,
        identidad: id,
        motivo: "La estructura del formulario cambió o no se reconoce. El conector se detiene para no escribir en el lugar equivocado.",
      };
    return {
      ok: true,
      perfil: { id: perfil.id, nombre: perfil.nombre },
      identidad: id,
      huella: huella(id),
      campos: perfil.campos.map(function (c) {
        return { clave: c.clave, etiqueta: c.etiqueta, valorActual: campo(c).value };
      }),
    };
  }

  function escribir(el, valor) {
    // Setter nativo + eventos, para que fichas hechas con frameworks registren el cambio.
    var desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value");
    el.focus();
    desc.set.call(el, valor);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.blur();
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

  async function completar(req) {
    var d = detectar();
    if (!d.ok) return { ok: false, motivo: d.motivo, resultados: [] };
    if (!mismaIdentidad(req.esperado) || d.huella !== req.huella)
      return {
        ok: false,
        motivo: "El paciente, la atención o el formulario cambió desde la vista previa. No se escribió nada.",
        resultados: [],
      };
    var porClave = {};
    perfil.campos.forEach(function (c) {
      porClave[c.clave] = c;
    });
    var auto = document.querySelector(perfil.autoguardado.selector);
    var antes = auto ? auto.getAttribute(perfil.autoguardado.atributo) : null;
    var resultados = [];
    var escritos = 0;
    for (var i = 0; i < req.cambios.length; i++) {
      var cam = req.cambios[i];
      var c = porClave[cam.clave];
      if (!mismaIdentidad(req.esperado) || faltantes().length) {
        return { ok: false, motivo: "El paciente, el formulario o su estructura cambió durante el llenado. Se detuvo.", resultados: resultados };
      }
      var el = c && campo(c);
      if (!el) return { ok: false, motivo: "No se encontró el campo «" + (c ? c.etiqueta : cam.clave) + "». Se detuvo.", resultados: resultados };
      if (el.value !== cam.valorAnterior) {
        resultados.push({ clave: cam.clave, estado: "cambiado" });
        return {
          ok: false,
          motivo: "«" + c.etiqueta + "» cambió desde la vista previa. No se sobrescribió; vuelve a revisar.",
          resultados: resultados,
        };
      }
      escribir(el, cam.valorNuevo);
      await espera(200);
      if (!aceptado(el, cam.valorNuevo)) {
        // Se devuelve el valor anterior para no dejar un dato a medias.
        escribir(el, cam.valorAnterior);
        resultados.push({ clave: cam.clave, estado: "rechazado" });
        return {
          ok: false,
          motivo: "La ficha no aceptó el valor de «" + c.etiqueta + "» (por ejemplo, por su largo). Se restauró el texto anterior y se detuvo.",
          resultados: resultados,
        };
      }
      resultados.push({ clave: cam.clave, estado: "escrito" });
      escritos++;
    }
    // ¿La ficha guardó un borrador automático? Se espera hasta 6 segundos.
    var autoguardado = { detectado: false, texto: null };
    if (escritos && auto) {
      var limite = Date.now() + 6000;
      while (Date.now() < limite) {
        await espera(200);
        if (auto.getAttribute(perfil.autoguardado.atributo) !== antes && auto.getAttribute(perfil.autoguardado.atributo)) {
          autoguardado = { detectado: true, texto: auto.textContent.trim() };
          break;
        }
      }
    }
    return { ok: true, resultados: resultados, autoguardado: autoguardado };
  }

  chrome.runtime.onMessage.addListener(function (msg, sender, responder) {
    if (sender.id !== chrome.runtime.id || sender.tab) return false;
    if (msg && msg.tipo === "aa:detectar") {
      responder(detectar());
      return false;
    }
    if (msg && msg.tipo === "aa:completar") {
      completar(msg).then(responder, function () {
        responder({ ok: false, motivo: "Error inesperado al completar. Se detuvo.", resultados: [] });
      });
      return true;
    }
    return false;
  });
})();
