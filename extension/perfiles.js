/*
 * Perfiles de formulario: cómo reconocer y completar cada ficha clínica.
 * Solo selectores verificables (id, name, atributos data-*), nunca coordenadas.
 *
 * Hoy existe solo el perfil del SIMULADOR (datos ficticios). El perfil de la ficha
 * real de Rayen queda pendiente: requiere autorización de TI y de Rayen, y revisar
 * el formulario real en un ambiente de pruebas (ver docs/CONECTOR_RAYEN.md).
 */
var AA_PERFILES = [
  {
    id: "simulador-ficha-v1",
    nombre: "Simulador de ficha (datos ficticios)",
    urls: ["https://anamnesis-automatica.onrender.com/simulador-ficha/*", "http://localhost/simulador-ficha/*"],
    ruta: /^\/simulador-ficha\//,
    paciente: { nombre: '[data-campo="paciente-nombre"]', rut: '[data-campo="paciente-rut"]' },
    atencion: '[data-campo="atencion-id"]',
    formulario: { selector: '[data-campo="formulario-tipo"]', esperado: "Anamnesis" },
    // Si falta cualquiera de estos elementos, la estructura cambió y el conector se detiene.
    estructura: ['form#ficha[data-estructura="anamnesis-v1"]', '[data-campo="autoguardado"]'],
    autoguardado: { selector: '[data-campo="autoguardado"]', atributo: "data-guardado" },
    // El valor se considera aceptado si la página lo validó y lo registró en su modelo.
    aceptado: { invalido: '[aria-invalid="true"]', modelo: { atributo: "data-modelo", valor: "ok" } },
    campos: [
      { clave: "motivo", etiqueta: "Motivo de consulta", selector: 'textarea#f-motivo[name="motivo_consulta"]', conceptos: ["motivo"] },
      { clave: "proxima", etiqueta: "Anamnesis próxima", selector: 'textarea#f-enfermedad[name="anamnesis_proxima"]', conceptos: ["enfermedad_actual"] },
      { clave: "morbidos", etiqueta: "Antecedentes mórbidos", selector: 'textarea#f-morbidos[name="ant_morbidos"]', conceptos: ["morbidos"] },
      { clave: "quirurgicos", etiqueta: "Antecedentes quirúrgicos", selector: 'textarea#f-quirurgicos[name="ant_quirurgicos"]', conceptos: ["quirurgicos"] },
      { clave: "farmacos", etiqueta: "Fármacos en uso", selector: 'textarea#f-medicamentos[name="farmacos"]', conceptos: ["medicamentos"] },
      { clave: "alergias", etiqueta: "Alergias", selector: 'textarea#f-alergias[name="alergias"]', conceptos: ["alergias"] },
      { clave: "familiares", etiqueta: "Antecedentes familiares", selector: 'textarea#f-familiares[name="ant_familiares"]', conceptos: ["familiares"] },
      { clave: "habitos", etiqueta: "Hábitos", selector: 'textarea#f-habitos[name="habitos"]', conceptos: ["tabaco", "alcohol", "actividad_fisica"] }
    ]
  }
];

/**
 * Propuesta para cada campo de la ficha a partir del traspaso (solo valores
 * finalizados). Varios campos de la anamnesis hacia uno de la ficha se unen con
 * su etiqueta; nunca se agrega texto que no esté en la anamnesis.
 */
function aaPropuestas(perfil, traspaso, incluirNoReferido) {
  var usados = {};
  var filas = perfil.campos.map(function (c) {
    var fuentes = traspaso.fields.filter(function (f) {
      return c.conceptos.indexOf(f.concept) >= 0;
    });
    fuentes.forEach(function (f) {
      usados[f.id] = true;
    });
    var conValor = fuentes.filter(function (f) {
      return incluirNoReferido || !f.notReported;
    });
    var valor =
      conValor.length === 0
        ? null
        : conValor.length === 1
          ? conValor[0].value
          : conValor
              .map(function (f) {
                return f.label + ": " + f.value;
              })
              .join("\n");
    return { clave: c.clave, etiqueta: c.etiqueta, valor: valor, fuentes: fuentes.map(function (f) { return f.label; }) };
  });
  var sinDestino = traspaso.fields.filter(function (f) {
    return !usados[f.id] && !f.notReported;
  });
  return { filas: filas, sinDestino: sinDestino };
}
