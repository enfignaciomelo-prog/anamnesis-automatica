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
import os
import shutil
import sys
import tempfile
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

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
            expect(panel.get_by_text("Listo: se completaron", exact=False)).to_be_visible(timeout=10000)
            expect(panel.get_by_text("La ficha guardó un borrador automático", exact=False)).to_be_visible(timeout=10000)
            panel.bring_to_front()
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
            panel.bring_to_front()

            # La ficha rechaza un valor (largo máximo): se restaura el texto anterior y se detiene.
            ficha.reload()
            ficha.evaluate("document.getElementById('f-quirurgicos').setAttribute('data-max', '10')")
            panel.get_by_role("button", name="Volver a revisar la ficha").first.click()
            expect(panel.get_by_text("DEMO Rosa Ficticia Pérez", exact=True)).to_be_visible(timeout=5000)
            confirmar_y_completar(panel, ficha)
            expect(panel.get_by_text("La ficha no aceptó el valor de «Antecedentes quirúrgicos»", exact=False)).to_be_visible(timeout=10000)
            assert ficha.locator("#f-quirurgicos").input_value() == "", "se restauró el valor anterior"
            assert ficha.locator("#f-alergias").input_value() == "", "se detuvo antes de los campos siguientes"
            panel.bring_to_front()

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
            ctx.close()
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print("E2E OK: extensión real en Chromium con el simulador de ficha (emulación, no Chrome instalado ni Rayen real)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
