"""
E2E del conector a la ficha clínica: carga la extensión REAL (carpeta extension/)
en Chromium y la usa contra el simulador de ficha con datos ficticios.
Es emulación en Chromium de escritorio, no Chrome/Edge instalado ni Rayen real.

Cubre: detección de la extensión en la app, envío de una anamnesis finalizada,
vista previa con paciente/atención/formulario, confirmación obligatoria, campo
con texto previo que no se reemplaza sin marcarlo, escritura verificada,
guardado automático detectado, Guardar/Firmar nunca presionados, descarte tras
completar, y detenciones por cambio de paciente, formulario y estructura.
"""
from datetime import datetime, timedelta
import os
import shutil
import sys
import tempfile
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from ficha_checks import comprobar_ficha

BASE = os.environ.get("BASE_URL", "http://localhost:4176")
SHOTS = os.environ.get("SHOTS_DIR", "/tmp/aa-e2e")
EXT = str(Path(__file__).resolve().parents[2] / "extension")
os.makedirs(SHOTS, exist_ok=True)


def finalize_demo_interview(page) -> str:
    """Entrevista ficticia por la interfaz; revisión y finalización por la API (misma sesión)."""
    page.goto(BASE)
    page.get_by_role("button", name="Entrar como Profesional Demo A").click()
    page.get_by_role("button", name="Nueva entrevista").click()
    expect(page.get_by_text("Conectado")).to_be_visible()
    page.get_by_role("button", name="Iniciar escucha").click()
    page.get_by_label("Informé lo anterior y la persona aceptó.").check()
    page.get_by_role("button", name="Registrar e iniciar").click()
    expect(page.locator(".segment")).to_have_count(20, timeout=30000)
    expect(page.get_by_text("Detenida", exact=True).first).to_be_visible(timeout=15000)
    lst = page.request.get(BASE + "/api/interviews").json()
    iid = lst[0]["id"]
    h = {"Origin": BASE}
    for spk, role in ((1, "profesional"), (2, "paciente"), (3, "acompanante")):
        page.request.post(f"{BASE}/api/interviews/{iid}/speakers", data={"speaker": spk, "role": role}, headers=h)
    snap = page.request.get(f"{BASE}/api/interviews/{iid}").json()
    for fid, f in snap["fields"].items():
        if f["status"] in ("propuesto", "requiere_revision"):
            val = f["professionalValue"] or f["proposedValue"]
            r = page.request.post(f"{BASE}/api/interviews/{iid}/fields/{fid}/confirm", data={"value": val}, headers=h)
            assert r.ok, (fid, r.status)
    r = page.request.post(f"{BASE}/api/interviews/{iid}/finalize", data={"attested": True}, headers=h)
    assert r.ok, r.text()
    return iid


def send_from_app(page, title_hint="Entrevista demo"):
    page.goto(BASE)
    page.get_by_role("button", name=title_hint).first.click() if page.get_by_role("button", name=title_hint).count() else page.get_by_text(title_hint).first.click()
    page.get_by_role("tab", name="Finalizar").click()
    expect(page.get_by_role("heading", name="Completar la ficha clínica (prototipo)")).to_be_visible()
    btn = page.get_by_role("button", name="Enviar a la extensión")
    expect(btn).to_be_enabled(timeout=5000)
    btn.click()
    expect(page.get_by_text("Lista en la extensión", exact=False)).to_be_visible(timeout=5000)


def confirmar_y_completar(panel, ficha, antes=None):
    """En el uso real la ficha es la pestaña visible y el panel va al costado.
    Al activar la ficha el panel vuelve a revisarla y pide confirmar de nuevo."""
    ficha.bring_to_front()
    panel.wait_for_timeout(1000)
    expect(panel.locator("#s-vista")).to_be_visible(timeout=5000)
    if antes:
        antes()
    panel.evaluate(
        "() => { const c = document.getElementById('c-paciente'); c.checked = true;"
        " c.dispatchEvent(new Event('change')); document.getElementById('b-completar').click(); }"
    )


def comprobar_sesion(ctx, app, panel, ficha):
    """Verifica el aislamiento con la extensión real. Solo se usan perfiles DEMO."""
    ficha.reload()
    vista = panel.locator("#s-vista")
    casilla = panel.locator("#c-paciente")
    boton = panel.locator("#b-completar")
    motivo = ficha.locator("#f-motivo")

    def confirmar():
        expect(vista).to_be_visible()
        casilla.check()
        expect(boton).to_be_enabled()

    def sin_datos():
        expect(panel.locator("#anamnesis")).to_contain_text("No hay ninguna anamnesis lista")
        expect(vista).to_be_hidden()
        expect(panel.locator("#vista")).to_be_empty()
        expect(panel.locator("#ficha")).to_be_empty()
        expect(panel.locator("#c-paciente-txt")).to_be_empty()
        expect(casilla).not_to_be_checked()
        expect(boton).to_be_disabled()
        expect(motivo).to_have_value("")

    def referencia():
        return panel.evaluate("async () => (await chrome.storage.session.get('envio')).envio")

    confirmar()
    ref = referencia()
    assert set(ref) == {"envioId", "tabId", "windowId", "documentId", "origen", "venceMs"}
    assert panel.evaluate("async () => [await chrome.storage.local.get(), await chrome.storage.sync.get()]") == [{}, {}]

    # Un descarte independiente limpia una confirmación ya otorgada en este panel.
    descartar = """ref => chrome.runtime.sendMessage({
        tipo: 'aa:descartar', envioId: ref.envioId, windowId: ref.windowId
    })"""
    assert panel.evaluate(descartar, ref)["ok"]
    sin_datos()
    send_from_app(app)
    confirmar()
    assert not panel.evaluate(descartar, ref), "un descarte tardío no puede borrar un envío nuevo"
    assert referencia()["envioId"] != ref["envioId"]

    # Dos pestañas envían la misma entrevista. Se retiene la respuesta de la
    # primera hasta que la segunda ya tiene su propia vista previa.
    lenta = ctx.new_page()
    lenta.goto(BASE)
    lenta.get_by_text("Entrevista demo", exact=False).first.click()
    lenta.get_by_role("tab", name="Finalizar").click()
    peticiones = []
    lenta.route("**/traspaso", lambda route: peticiones.append(route))
    with lenta.expect_request("**/traspaso"):
        lenta.get_by_role("button", name="Enviar a la extensión").click()
    expect(panel.locator("#anamnesis")).to_contain_text("No hay ninguna anamnesis lista")
    ficha.bring_to_front()
    send_from_app(app)
    confirmar()
    actual = referencia()
    with lenta.expect_response("**/traspaso"):
        peticiones[0].continue_()
    expect(lenta.get_by_role("button", name="Enviar a la extensión")).to_be_enabled()
    assert referencia() == actual
    expect(casilla).to_be_checked()
    lenta.close()

    # No se elige una ficha que esté en segundo plano.
    app.bring_to_front()
    expect(panel.locator("#ficha")).to_contain_text("Activa la pestaña del simulador")
    expect(vista).to_be_hidden()
    expect(boton).to_be_disabled()
    ficha.bring_to_front()
    expect(vista).to_be_visible()
    expect(casilla).not_to_be_checked()

    # La recarga de la pestaña de origen también retira la referencia.
    app.reload()
    sin_datos()

    # El reloj de la sesión vence con la vista abierta. Solo se acorta la respuesta de prueba.
    def plazo_corto(route):
        r = route.fetch()
        t = r.json()
        inicio = datetime.fromisoformat(t["createdAt"].replace("Z", "+00:00"))
        t["expiresAt"] = (inicio + timedelta(seconds=3)).isoformat()
        route.fulfill(response=r, json=t)

    app.route("**/traspaso", plazo_corto)
    send_from_app(app)
    confirmar()
    sin_datos()
    app.unroute("**/traspaso", plazo_corto)

    # Revocación durante la escritura. La primera modificación puede quedar en
    # el simulador, pero el resto del lote debe detenerse y el panel debe avisar.
    send_from_app(app)
    confirmar()

    def revocar_tras_primer_cambio(route):
        if motivo.input_value():
            route.fulfill(status=401, json={"error": "sin_sesion"})
        else:
            route.continue_()

    app.route("**/api/session", revocar_tras_primer_cambio)
    boton.click()
    expect(panel.locator("#s-resultado")).to_contain_text("Puede haber cambios parciales", timeout=10000)
    app.unroute("**/api/session", revocar_tras_primer_cambio)
    assert "sed" in motivo.input_value()
    expect(ficha.locator("#f-enfermedad")).to_have_value("")
    ficha.reload()
    sin_datos()

    # Si el profesional sale en otra pestaña, se borra el envío de inmediato.
    otra = ctx.new_page()
    otra.goto(BASE)
    salir = otra.get_by_role("button", name="Cerrar sesión")
    expect(salir).to_be_visible()
    ficha.bring_to_front()
    send_from_app(app)
    confirmar()
    salir.click()
    sin_datos()
    expect(app.get_by_role("button", name="Entrar como Profesional Demo A")).to_be_visible()
    otra.close()

    # Cambio de cuenta en el servidor entre la confirmación y el clic, sin evento de cierre.
    app.get_by_role("button", name="Entrar como Profesional Demo A").click()
    expect(app.get_by_role("heading", name="Mis anamnesis")).to_be_visible()
    send_from_app(app)
    confirmar()
    assert app.request.post(BASE + "/api/demo/session", data={"perfil": "demo-b"}, headers={"Origin": BASE}).ok
    boton.click()
    sin_datos()
    expect(panel.locator("#s-resultado")).not_to_contain_text("Se completaron")


def main() -> int:
    tmp = tempfile.mkdtemp(prefix="aa-ext-")
    try:
        with sync_playwright() as p:
            ctx = p.chromium.launch_persistent_context(
                tmp,
                channel="chromium",
                headless=True,
                locale="es-CL",
                viewport={"width": 1280, "height": 900},
                args=[f"--disable-extensions-except={EXT}", f"--load-extension={EXT}"],
            )
            sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker", timeout=15000)
            ext_id = sw.url.split("/")[2]

            app = ctx.pages[0] if ctx.pages else ctx.new_page()
            finalize_demo_interview(app)
            send_from_app(app)
            app.screenshot(path=f"{SHOTS}/60-app-enviar-extension.png")

            ficha = ctx.new_page()
            ficha.goto(BASE + "/simulador-ficha/")
            expect(ficha.get_by_text("Simulador de ficha clínica para probar el conector")).to_be_visible()
            prev_meds = ficha.locator("#f-medicamentos").input_value()

            panel = ctx.new_page()
            panel.set_viewport_size({"width": 420, "height": 1000})
            panel.goto(f"chrome-extension://{ext_id}/panel.html")
            ficha.bring_to_front()
            expect(panel.get_by_text("Entrevista demo", exact=False).first).to_be_visible(timeout=5000)
            expect(panel.get_by_text("DEMO Rosa Ficticia Pérez", exact=True)).to_be_visible(timeout=5000)
            expect(panel.get_by_text("DEMO-000123", exact=True)).to_be_visible()
            completar = panel.get_by_role("button", name="Completar en Rayen")
            expect(completar).to_be_disabled()
            # Campo con texto previo: no se reemplaza sin marcarlo.
            farm = panel.locator("li.fila", has_text="Fármacos en uso")
            expect(farm).to_have_class("fila reemplazar")
            expect(farm.locator("input[type=checkbox]")).not_to_be_checked()
            panel.get_by_label("Confirmo que esta anamnesis corresponde a", exact=False).check()
            expect(completar).to_be_enabled()
            panel.screenshot(path=f"{SHOTS}/61-panel-vista-previa.png", full_page=True)
            confirmar_y_completar(panel, ficha)
            expect(panel.get_by_text("Se completaron 7 de 7 campos marcados.", exact=True)).to_be_visible(timeout=10000)
            expect(panel.get_by_text("La ficha guardó un borrador automático", exact=False)).to_be_visible(timeout=10000)
            panel.screenshot(path=f"{SHOTS}/62-panel-resultado.png", full_page=True)

            motivo = ficha.locator("#f-motivo").input_value()
            assert "sed" in motivo, motivo
            assert ficha.locator("#f-motivo").get_attribute("data-modelo") == "ok", "la ficha registró el valor"
            assert ficha.locator("#f-medicamentos").input_value() == prev_meds, "no se reemplazó sin marcar"
            assert ficha.locator("#n-guardar").inner_text() == "0" and ficha.locator("#n-firmar").inner_text() == "0", "nunca guarda ni firma"
            expect(ficha.get_by_text("Borrador guardado automáticamente", exact=False)).to_be_visible()
            ficha.screenshot(path=f"{SHOTS}/63-simulador-completado.png", full_page=True)
            # Mínima retención: tras completar, la anamnesis se elimina de la extensión.
            expect(panel.get_by_text("No hay ninguna anamnesis lista", exact=False)).to_be_visible()

            # Cambio de paciente entre la vista previa y la escritura: no escribe nada.
            send_from_app(app)
            ficha.reload()
            panel.get_by_role("button", name="Volver a revisar la ficha").first.click()
            expect(panel.get_by_text("DEMO Rosa Ficticia Pérez", exact=True)).to_be_visible(timeout=5000)
            confirmar_y_completar(panel, ficha, lambda: ficha.get_by_role("button", name="Cambiar a otro paciente").click())
            expect(panel.get_by_text("cambió desde la vista previa. No se escribió nada", exact=False)).to_be_visible(timeout=5000)
            assert ficha.locator("#f-motivo").input_value() == "", "no escribió tras el cambio de paciente"

            # El largo máximo de un campo posterior bloquea el lote completo.
            ficha.reload()
            ficha.evaluate("document.getElementById('f-quirurgicos').setAttribute('data-max', '10')")
            panel.get_by_role("button", name="Volver a revisar la ficha").first.click()
            expect(panel.get_by_text("DEMO Rosa Ficticia Pérez", exact=True)).to_be_visible(timeout=5000)
            confirmar_y_completar(panel, ficha)
            expect(panel.get_by_text("La ficha no aceptó el valor de «Antecedentes quirúrgicos»", exact=False)).to_be_visible(timeout=10000)
            assert ficha.locator("#f-quirurgicos").input_value() == "", "no se escribió ningún valor"
            assert ficha.locator("#f-alergias").input_value() == "", "se detuvo antes de los campos siguientes"
            comprobar_ficha(panel, ficha, confirmar_y_completar)

            # Formulario distinto y estructura cambiada: bloqueado antes de la vista previa.
            ficha.reload()
            ficha.get_by_role("button", name="Cambiar a formulario «Control crónico»").click()
            panel.get_by_role("button", name="Volver a revisar la ficha").first.click()
            expect(panel.get_by_text("Este prototipo solo completa «Anamnesis»", exact=False)).to_be_visible(timeout=5000)
            expect(panel.locator("#s-vista")).to_be_hidden()
            ficha.reload()
            ficha.get_by_role("button", name="Cambiar la estructura del formulario").click()
            panel.get_by_role("button", name="Volver a revisar la ficha").first.click()
            expect(panel.get_by_text("La estructura del formulario cambió", exact=False)).to_be_visible(timeout=5000)
            panel.screenshot(path=f"{SHOTS}/64-panel-estructura.png", full_page=True)
            assert ficha.locator("#n-guardar").inner_text() == "0"
            comprobar_sesion(ctx, app, panel, ficha)
            ctx.close()
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print("E2E OK: extensión real en Chromium con el simulador de ficha (emulación, no Chrome instalado ni Rayen real)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
