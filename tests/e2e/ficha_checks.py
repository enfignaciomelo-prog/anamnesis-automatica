"""Comprobaciones de integridad del llenado en el simulador de escritorio."""
from playwright.sync_api import expect


def comprobar_ficha(panel, ficha, confirmar_y_completar):
    """Continúa tras el rechazo de un campo por largo, con el mismo envío DEMO."""
    motivo = ficha.locator("#f-motivo")
    quirurgicos = ficha.locator("#f-quirurgicos")
    resultado = panel.locator("#s-resultado")

    # El límite de un campo posterior se detectó antes de tocar siquiera el primero.
    expect(motivo).to_have_value("")
    expect(ficha.locator('[data-campo="autoguardado"]')).to_have_text("Sin cambios")

    def intentar(antes, mensaje, parcial=False):
        ficha.reload()
        confirmar_y_completar(panel, ficha, antes)
        expect(resultado).to_contain_text(mensaje, timeout=10000)
        expect(resultado).not_to_contain_text("Se completaron")
        if parcial:
            expect(resultado).to_contain_text("Puede haber cambios parciales")
        expect(ficha.locator("#n-guardar")).to_have_text("0")
        expect(ficha.locator("#n-firmar")).to_have_text("0")

    intentar(lambda: quirurgicos.fill("DEMO edición posterior"), "Se conservó la edición")
    expect(motivo).to_have_value("")
    expect(quirurgicos).to_have_value("DEMO edición posterior")

    intentar(lambda: quirurgicos.evaluate("el => el.readOnly = true"), "No se puede editar")
    expect(motivo).to_have_value("")
    intentar(lambda: quirurgicos.evaluate("el => el.after(el.cloneNode())"), "La estructura del formulario cambió")
    expect(motivo).to_have_value("")

    # Una edición mientras se comprueba la aceptación del primer valor impide restaurarlo.
    def editar_durante_validacion():
        motivo.evaluate("""el => el.addEventListener("input", () => {
            setTimeout(() => {
                el.value = "DEMO corrección manual";
                el.dispatchEvent(new Event("input", { bubbles: true }));
            }, 0);
        }, { once: true })""")

    intentar(editar_durante_validacion, "Se conservó la edición", parcial=True)
    expect(motivo).to_have_value("DEMO corrección manual")
    expect(quirurgicos).to_have_value("")

    # Rechazo dinámico. Solo aquí sigue intacto el valor de la extensión y se restaura.
    def rechazar_en_modelo():
        ficha.evaluate("""() => document.addEventListener("input", e => {
            e.target.setAttribute("data-modelo", "rechazado");
        }, { once: true })""")

    intentar(rechazar_en_modelo, "Se restauró el texto anterior")
    expect(motivo).to_have_value("")
    expect(motivo).to_have_attribute("data-modelo", "ok")

    # Mismo paciente, otra atención al aparecer el indicador de guardado automático.
    def cambiar_atencion_al_guardar():
        ficha.evaluate("""() => {
            const auto = document.querySelector('[data-campo="autoguardado"]');
            new MutationObserver(() => {
                document.querySelector('[data-campo="atencion-id"]').textContent = "DEMO-OTRA";
            }).observe(auto, { attributeFilter: ["data-guardado"] });
        }""")

    intentar(cambiar_atencion_al_guardar, "Cambió el paciente, la atención o la estructura", parcial=True)
    expect(ficha.locator('[data-campo="atencion-id"]')).to_have_text("DEMO-OTRA")
