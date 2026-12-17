/*
 * La memoria de sesión contiene solo la referencia al documento de origen.
 * Ni los campos ni los datos del profesional pasan a chrome.storage.
 */
"use strict";

const privado = chrome.extension.inIncognitoContext;
const clave = privado ? "envio-privado" : "envio";
const alarma = "vence-" + clave;
const app = "https://anamnesis-automatica.onrender.com";

function origenPermitido(origen) {
  return origen === app || /^http:\/\/localhost(:\d+)?$/.test(origen);
}

chrome.storage.session.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
function habilitarPanel() {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
}
chrome.runtime.onInstalled.addListener(habilitarPanel);
chrome.runtime.onStartup.addListener(habilitarPanel);

// Serializar solo los cambios en storage. Una alarma, una respuesta o un
// descarte atrasados nunca deben eliminar el envío que los reemplazó.
let cola = Promise.resolve();
function cambiar(fn) {
  const resultado = cola.then(fn);
  cola = resultado.catch(() => {});
  return resultado;
}
async function leer() {
  return (await chrome.storage.session.get(clave))[clave];
}
function alOrigen(ref, tipo, incluirDatos = false) {
  return chrome.tabs.sendMessage(ref.tabId, { tipo, envioId: ref.envioId, incluirDatos }, {
    documentId: ref.documentId,
  }).catch(() => null);
}
function retirar(envioId) {
  return cambiar(async () => {
    const ref = await leer();
    if (!ref || ref.envioId !== envioId) return false;
    await chrome.storage.session.remove(clave);
    await chrome.alarms.clear(alarma);
    return true;
  });
}
chrome.storage.session.onChanged.addListener((cambios) => {
  const anterior = cambios[clave]?.oldValue;
  if (anterior && anterior.envioId !== cambios[clave].newValue?.envioId)
    void alOrigen(anterior, "aa:olvidar");
});
chrome.alarms.onAlarm.addListener(async ({ name }) => {
  if (name !== alarma) return;
  const ref = await leer();
  if (ref && ref.venceMs <= Date.now()) await retirar(ref.envioId);
});
async function cerrarOrigen(id, info) {
  const ref = await leer();
  if (ref?.tabId === id && ref.windowId === (info.oldWindowId ?? info.windowId)) await retirar(ref.envioId);
}
chrome.tabs.onRemoved.addListener(cerrarOrigen);
chrome.tabs.onDetached.addListener(cerrarOrigen);

async function consultar(ref, incluirDatos) {
  if (!ref || ref.pendiente) return null;
  const origen = await chrome.tabs.get(ref.tabId).catch(() => null);
  if (origen?.windowId !== ref.windowId || origen.incognito !== privado) {
    await retirar(ref.envioId);
    return null;
  }
  const r = Date.now() < ref.venceMs && await alOrigen(ref, "aa:consultar", incluirDatos);
  if (!r?.ok || Date.now() >= ref.venceMs) {
    await retirar(ref.envioId);
    return null;
  }
  return (await leer())?.envioId === ref.envioId ? r : null;
}

async function fichaActiva(ref, tabId) {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab?.active || !tab.url || tab.incognito !== privado || tab.windowId !== ref.windowId) return false;
  const url = new URL(tab.url);
  return url.origin === ref.origen && url.pathname.startsWith("/simulador-ficha/");
}

// El servicio dirige la escritura a una sola ficha. El script de esa ficha
// comprueba la vigencia antes de cada cambio, incluso si el panel se cerró.
let destino = null;
async function completar(ref, msg) {
  if (destino) return null;
  destino = { tabId: msg.tabId, envioId: ref.envioId };
  try {
    if (!await consultar(ref, false) || !await fichaActiva(ref, msg.tabId)) return null;
    const r = await chrome.tabs.sendMessage(msg.tabId, {
      tipo: "aa:completar", envioId: ref.envioId, venceMs: ref.venceMs,
      esperado: msg.esperado, huella: msg.huella, cambios: msg.cambios,
    }, { frameId: 0 });
    if (r?.ok && !await retirar(ref.envioId)) return null;
    return r;
  } finally {
    destino = null;
  }
}

async function atender(msg, sender) {
  const tab = sender.tab;
  if (tab && tab.incognito !== privado) return null;
  if (tab && sender.frameId === 0 && sender.documentId && origenPermitido(sender.origin)) {
    if (msg.tipo === "aa:reservar" || msg.tipo === "aa:guardar-traspaso") {
      return cambiar(async () => {
        // Reservar ANTES del GET. Si otra pestaña inició un envío durante
        // la descarga, la respuesta anterior ya no puede sustituirlo.
        const reserva = msg.tipo === "aa:reservar";
        const venceMs = reserva ? Date.now() + 12000 : msg.venceMs;
        if (!msg.envioId || !(venceMs > Date.now() && venceMs <= Date.now() + 3600000)) return null;
        if (!reserva) {
          const actual = await leer();
          if (!actual?.pendiente || actual.envioId !== msg.envioId || actual.documentId !== sender.documentId ||
              actual.windowId !== tab.windowId || Date.now() >= actual.venceMs) return null;
        }
        const ref = {
          envioId: msg.envioId, venceMs, origen: sender.origin,
          tabId: tab.id, windowId: tab.windowId, documentId: sender.documentId,
        };
        if (reserva) ref.pendiente = true;
        await chrome.alarms.create(alarma, { when: ref.venceMs });
        await chrome.storage.session.set({ [clave]: ref });
        return { ok: true };
      });
    }
    const ref = await leer();
    if (!ref || ref.envioId !== msg.envioId || ref.origen !== sender.origin) return null;
    if (msg.tipo === "aa:retirar" && ref.documentId === sender.documentId)
      return { ok: await retirar(ref.envioId) };
    if (msg.tipo === "aa:vigente" && destino?.envioId === ref.envioId && destino.tabId === tab.id)
      return { ok: Boolean(await consultar(ref, false)) && await fichaActiva(ref, tab.id) };
    return null;
  }
  if (sender.url !== chrome.runtime.getURL("panel.html")) return null;
  const ref = await leer();
  if (!ref || ref.pendiente || ref.windowId !== msg.windowId) return null;
  if (msg.tipo === "aa:leer-traspaso") {
    const datos = await consultar(ref, true);
    return datos && { ...datos, envioId: ref.envioId, origen: ref.origen, venceMs: ref.venceMs };
  }
  if (ref.envioId !== msg.envioId) return null;
  if (msg.tipo === "aa:descartar") return { ok: await retirar(ref.envioId) };
  if (msg.tipo === "aa:completar") return completar(ref, msg);
  if (msg.tipo === "aa:revalidar") return consultar(ref, false);
  return null;
}

chrome.runtime.onMessage.addListener((msg, sender, responder) => {
  if (!msg || sender.id !== chrome.runtime.id) return false;
  atender(msg, sender).then(responder, () => responder(null));
  return true;
});
