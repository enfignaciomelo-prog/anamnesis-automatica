"""Prueba en PC de la revisión clínica, con dos pestañas y datos de demostración."""
from playwright.sync_api import expect


def review_flow(browser, base, shots):
    ctx = browser.new_context(viewport={"width": 1280, "height": 960}, locale="es-CL")
    page = ctx.new_page()
    page.goto(base)
    page.get_by_role("button", name="Entrar como Profesional Demo B").click()
    page.get_by_role("button", name="Nueva entrevista").click()
    page.get_by_role("button", name="Iniciar escucha").click()
    page.get_by_label("Informé lo anterior y la persona aceptó.").check()
    page.get_by_role("button", name="Registrar e iniciar").click()
    expect(page.locator(".segment")).to_have_count(20, timeout=20000)
    expect(page.locator(".listen-detenida")).to_be_visible()

    def tab(name):
        page.get_by_role("tab", name=name).click()

    def show_review():
        tab("Finalizar")
        page.locator(".pane-finalizar").scroll_into_view_if_needed()

    def reopen(p):
        p.goto(base)
        p.get_by_text("Entrevista demo", exact=False).first.click()
        p.get_by_role("tab", name="Anamnesis").click()

    for speaker, role in ((1, "profesional"), (2, "paciente"), (3, "acompanante")):
        page.locator(f"#sp-{speaker}").select_option(role)
        expect(page.locator(f".role-{role}").first).to_be_visible()

    motivo = page.locator("#field-motivo")
    text = motivo.locator("textarea")
    save = motivo.get_by_role("button", name="Guardar y confirmar")
    final = page.get_by_role("button", name="Finalizar anamnesis")
    accept = page.get_by_label("Revisé el borrador completo.", exact=False)
    show_review()
    accept.check()
    expect(final).to_be_enabled()
    tab("Anamnesis")

    # Un borrador local bloquea el cierre incluso antes de que termine el autoguardado.
    motivo.get_by_role("button", name="Editar").click()
    text.fill("DEMO corrección en curso")
    show_review()
    expect(accept).not_to_be_checked()
    expect(final).to_be_disabled()
    page.get_by_role("button", name="Motivo de consulta Edición abierta").click()
    expect(text).to_be_focused()
    expect(text).to_have_value("DEMO corrección en curso")

    # Simular error al confirmar. Se mantiene exactamente el texto, listo para reintentar.
    interrupted = []
    page.route("**/fields/motivo/confirm", lambda route: interrupted.append(route), times=1)
    save.click()
    expect(save).to_be_disabled()
    page.get_by_role("button", name="Entrevistas", exact=True).click()
    interrupted[0].fulfill(status=503, json={"error": "error_guardado", "message": "Error de prueba"})
    expect(page.get_by_text("No se guardaron todas las ediciones.", exact=False)).to_be_visible()
    expect(motivo.get_by_role("alert")).to_contain_text("No se pudo confirmar")
    expect(text).to_have_value("DEMO corrección en curso")
    save.click()
    expect(motivo.locator(".chip")).to_have_text("✓ Confirmado")

    # El segundo editor ya estaba abierto cuando la primera pestaña guardó.
    other = ctx.new_page()
    reopen(other)
    other_row = other.locator("#field-motivo")
    other_row.get_by_role("button", name="Editar").click()
    motivo.get_by_role("button", name="Editar").click()
    text.fill("DEMO versión del servidor")
    motivo.get_by_role("button", name="Guardar como borrador").click()
    expect(motivo.locator(".saved-edit")).to_contain_text("DEMO versión del servidor")
    other_row.locator("textarea").fill("DEMO versión local")
    # Si no se puede obtener la versión reciente, nunca ofrecer descartar
    # el texto local comparándolo con una copia anterior.
    other.route("**/api/interviews/*", lambda route: route.abort(), times=1)
    other_row.get_by_role("button", name="Guardar y confirmar").click()
    expect(other_row.get_by_role("button", name="Conservar la del servidor")).to_have_count(0)
    other_row.get_by_role("button", name="Volver a comparar").click()
    expect(other_row.locator(".conflict")).to_contain_text("DEMO versión del servidor")
    expect(other_row.locator("textarea")).to_have_value("DEMO versión local")
    other_row.scroll_into_view_if_needed()
    other.screenshot(path=f"{shots}/52-revision-conflicto.png")
    other.once("dialog", lambda d: d.accept())
    other_row.get_by_role("button", name="Conservar la del servidor").click()
    expect(other_row.locator(".saved-edit")).to_contain_text("DEMO versión del servidor")
    other.close()

    # Tras recargar se puede descartar solo la corrección y conservar el valor anterior.
    reopen(page)
    page.get_by_role("button", name="Completar con Claude").click()
    expect(page.get_by_text("Propuestas listas: 4", exact=False)).to_be_visible(timeout=10000)
    show_review()
    expect(final).to_be_disabled()
    expect(page.locator(".pending-review")).to_contain_text("Borrador sin confirmar")
    expect(page.locator(".pending-review")).to_contain_text("Hay versiones distintas")
    page.screenshot(path=f"{shots}/51-campos-pendientes.png")
    page.get_by_role("button", name="Motivo de consulta Borrador sin confirmar").click()
    expect(motivo).to_be_focused()
    page.once("dialog", lambda d: d.accept())
    motivo.get_by_role("button", name="Descartar borrador").click()
    expect(motivo.locator(".saved-edit")).to_have_count(0)
    expect(motivo.locator(".value")).to_contain_text("DEMO corrección en curso")
    motivo.get_by_role("button", name="Mantener mi texto").click()
    expect(motivo.locator(".chip")).to_have_text("✓ Confirmado")

    # Cambiar el hablante retira las propuestas. Lo confirmado se vuelve a revisar.
    page.locator("#sp-2").select_option("acompanante")
    expect(motivo.get_by_text("Cambió quién dijo este dato", exact=False)).to_be_visible()
    expect(motivo.locator(".value")).to_contain_text("DEMO corrección en curso")
    expect(page.locator("#field-medicamentos .item")).to_have_count(0)
    motivo.get_by_role("button", name="Volver a confirmar").click()
    expect(motivo.locator(".chip")).to_have_text("✓ Confirmado")

    # Retener el autoguardado y confirmar otra versión sin que el envío anterior reaparezca.
    held = []
    page.route("**/fields/motivo/draft", lambda route: held.append(route), times=1)
    motivo.get_by_role("button", name="Editar").click()
    with page.expect_request("**/fields/motivo/draft"):
        text.fill("DEMO versión transitoria")
    text.fill("DEMO valor definitivo")
    save.click()
    expect(save).to_be_disabled()
    held[0].continue_()
    expect(motivo.locator(".chip")).to_have_text("✓ Confirmado")
    show_review()
    accept.check()
    final.click()
    expect(page.get_by_text("Finalizada y confirmada", exact=False)).to_be_visible()
    href = page.get_by_role("link", name="Texto (.txt)").get_attribute("href")
    exported = page.request.get(base + href).text()
    assert "DEMO valor definitivo" in exported
    assert "DEMO versión" not in exported
    ctx.close()
    print("E2E OK: PC, revisión clínica, conflictos, fallo al confirmar, roles y texto final")
