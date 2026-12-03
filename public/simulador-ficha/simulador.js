/*
 * Simulador de ficha clínica para el conector (datos ficticios).
 * Como muchas fichas web, guarda el modelo interno solo con eventos «input»
 * (no lee .value al guardar), valida largos y hace guardado automático del
 * borrador 1,5 s después del último cambio. Guardar y Firmar solo cuentan clics.
 */
(function () {
  "use strict";
  var modelo = {};
  var form = document.getElementById("ficha");
  var auto = document.querySelector('[data-campo="autoguardado"]');
  var errorEl = document.getElementById("error");
  var timer = null;

  function hora() {
    return new Date().toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }
  function validar(el) {
    var max = Number(el.getAttribute("data-max") || 0);
    var bad = max > 0 && el.value.length > max;
    el.setAttribute("aria-invalid", bad ? "true" : "false");
    if (bad) {
      errorEl.textContent = "«" + el.labels[0].textContent.replace(/\s*\(.*\)$/, "") + "» supera " + max + " caracteres. No se guardó ese campo.";
      errorEl.hidden = false;
    } else if (!form.querySelector('[aria-invalid="true"]')) {
      errorEl.hidden = true;
    }
    return !bad;
  }
  function programarGuardado() {
    if (!document.getElementById("t-autoguardado").checked) return;
    clearTimeout(timer);
    auto.textContent = "Cambios sin guardar…";
    timer = setTimeout(function () {
      var h = hora();
      auto.textContent = "Borrador guardado automáticamente a las " + h;
      auto.setAttribute("data-guardado", String(Date.now()));
    }, 1500);
  }
  form.addEventListener("input", function (e) {
    var el = e.target;
    if (!(el instanceof HTMLTextAreaElement)) return;
    if (validar(el)) modelo[el.name] = el.value;
    el.setAttribute("data-modelo", modelo[el.name] === el.value ? "ok" : "rechazado");
    programarGuardado();
  });
  // Estado inicial del modelo.
  Array.prototype.forEach.call(form.querySelectorAll("textarea"), function (el) {
    modelo[el.name] = el.value;
    el.setAttribute("data-modelo", "ok");
  });

  var nG = 0;
  var nF = 0;
  document.getElementById("btn-guardar").addEventListener("click", function () {
    nG++;
    document.getElementById("n-guardar").textContent = String(nG);
    auto.textContent = "Guardado por el profesional a las " + hora();
  });
  document.getElementById("btn-firmar").addEventListener("click", function () {
    nF++;
    document.getElementById("n-firmar").textContent = String(nF);
  });

  document.getElementById("t-paciente").addEventListener("click", function () {
    document.querySelector('[data-campo="paciente-nombre"]').textContent = "DEMO Juan Inventado Soto";
    document.querySelector('[data-campo="paciente-rut"]').textContent = "22.222.222-2";
    document.querySelector('[data-campo="atencion-id"]').textContent = "DEMO-000456";
  });
  document.getElementById("t-formulario").addEventListener("click", function () {
    document.querySelector('[data-campo="formulario-tipo"]').textContent = "Control crónico";
  });
  document.getElementById("t-estructura").addEventListener("click", function () {
    var el = document.getElementById("f-alergias");
    el.id = "f-alergias-v2";
    el.name = "alergias_v2";
    form.setAttribute("data-estructura", "anamnesis-v2");
  });
  document.getElementById("t-reiniciar").addEventListener("click", function () {
    location.reload();
  });
})();
