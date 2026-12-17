import { useCallback, useEffect, useRef, useState } from "react";
import {
  CLASSIFICATION_LABEL,
  REASON_LABEL,
  ROLE_LABEL,
  STATUS_LABEL,
  type FieldState,
  type InterviewSnapshot,
  type ProposalItem,
  type SessionInfo,
  type SpeakerRole,
  type TemplateField,
} from "../shared/types";
import { api, ApiError, pauseInBackground } from "./api";
import { DemoNotice, SaveIndicator, STATUS_TEXT } from "./App";
import { Microphone } from "./microphone";
import { onEnd } from "./session";
import { FieldEditor, type RegisterEditor } from "./FieldEditor";
import { type Connection, useInterview } from "./useInterview";

type Tab = "entrevista" | "anamnesis" | "finalizar";

export function InterviewScreen({
  id,
  session,
  onExit,
}: {
  id: string;
  session: SessionInfo;
  onExit: () => void;
}) {
  const { snap, interim, conn, apply } = useInterview(id, onExit);
  const [tab, setTab] = useState<Tab>("entrevista");
  const [error, setError] = useState<string | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const microphone = useRef<Microphone | null>(null);

  useEffect(() => {
    const stop = () => {
      const current = microphone.current;
      microphone.current = null;
      current?.stop();
      return current;
    };
    const hide = () => {
      if (document.visibilityState === "hidden") suspend();
    };
    const suspend = () => {
      const capture = stop();
      if (capture) pauseInBackground(id, capture.id);
    };
    const unregister = onEnd(stop);
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", suspend);
    window.addEventListener("offline", suspend);
    return () => {
      unregister();
      suspend();
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", suspend);
      window.removeEventListener("offline", suspend);
    };
  }, [id]);

  useEffect(() => {
    if (snap?.status === "detenida" || snap?.status === "finalizada" ||
        (snap?.status === "pausada" && !voiceBusy)) {
      microphone.current?.stop();
      microphone.current = null;
    }
  }, [snap?.status, voiceBusy]);
  const [highlight, setHighlight] = useState<string | null>(null);
  // Anamnesis escrita a mano (sin conexión): no hay transcripción; se abre en el borrador.
  const manualOpened = useRef(false);
  useEffect(() => {
    if (snap && !manualOpened.current) {
      manualOpened.current = true;
      if (!snap.segments.length && !snap.consent && snap.status !== "preparada") setTab("anamnesis");
    }
  }, [snap]);

  const run = (p: Promise<InterviewSnapshot>) =>
    p.then(
      (s) => {
        setError(null);
        apply(s);
      },
      (e: ApiError) => {
        setError(e.message);
        if (e.code === "revision_cambiada") void api.interview(id).then(apply, () => undefined);
      },
    );

  const [editors, setEditors] = useState(new Map<string, () => Promise<void>>());
  const [exitFailed, setExitFailed] = useState(false);
  useEffect(() => {
    if (!editors.size) setExitFailed(false);
  }, [editors]);
  const register = useCallback<RegisterEditor>((fieldId, flush) => {
    setEditors((prev) => new Map(prev).set(fieldId, flush));
    return () => setEditors((prev) => {
      const next = new Map(prev);
      next.delete(fieldId);
      return next;
    });
  }, []);
  const exit = async () => {
    const saves = await Promise.allSettled([...editors.values()].map((flush) => flush()));
    if (saves.some((r) => r.status === "rejected")) {
      setExitFailed(true);
      setTab("anamnesis");
      return;
    }
    onExit();
  };

  if (!snap)
    return (
      <main className="center muted">
        {conn === "sin_conexion" ? "Sin conexión. Se reintentará automáticamente." : "Conectando…"}
      </main>
    );

  const pending = snap.template.sections.flatMap((section) => section.fields.filter((field) =>
    editors.has(field.id) || snap.fields[field.id].status === "requiere_revision",
  ));
  const jumpToField = (fieldId: string) => {
    setTab("anamnesis");
    requestAnimationFrame(() => {
      const row = document.getElementById("field-" + fieldId);
      (row?.querySelector("textarea") ?? row)?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: "center" });
    });
  };
  const jumpTo = (segmentId: string) => {
    setHighlight(segmentId);
    setTab("entrevista");
  };

  const realVoice = snap.transcription === "deepgram";
  const listen = async (cmd: "iniciar" | "reanudar", givenBy?: "paciente" | "representante") => {
    setConsentOpen(false);
    if (!realVoice) {
      if (givenBy) {
        try { await api.consent(id, givenBy); }
        catch (e) { setError((e as Error).message); return; }
      }
      await run(api.command(id, cmd));
      return;
    }
    if (microphone.current) return;
    let capture: Microphone | undefined;
    try {
      setVoiceBusy(true);
      setError(null);
      capture = new Microphone(id, (message) => {
        if (microphone.current !== capture) return;
        microphone.current = null;
        setError(message);
        void api.command(id, "pausar", "microfono").then(apply, () => undefined);
      });
      microphone.current = capture;
      await capture.prepare(givenBy ? () => api.consent(id, givenBy) : undefined);
      if (microphone.current !== capture) return;
      const next = await api.command(id, cmd, undefined, { captureId: capture.id, sampleRate: capture.rate });
      if (microphone.current !== capture) {
        pauseInBackground(id, capture.id);
        return;
      }
      apply(next);
      if (next.status === "escuchando") capture.start();
    } catch (e) {
      capture?.stop();
      if (microphone.current === capture) microphone.current = null;
      const err = e as Error;
      if (err.name === "NotAllowedError") setError("Permite el micrófono en el navegador para comenzar.");
      else if (err.name === "NotFoundError" || err.name === "NotReadableError") setError("El micrófono no está disponible.");
      else if (err.name !== "CancelledError") setError(err.message || "No se pudo activar el micrófono.");
    } finally {
      setVoiceBusy(false);
    }
  };

  const endListen = async (cmd: "pausar" | "detener") => {
    if (!realVoice) return run(api.command(id, cmd));
    setVoiceBusy(true);
    const capture = microphone.current;
    try {
      const complete = await capture?.finish();
      if (capture && microphone.current !== capture) return;
      microphone.current = null;
      await run(api.command(id, cmd, complete === false ? "audio_incompleto" : undefined));
    } finally {
      setVoiceBusy(false);
    }
  };

  const start = () => {
    if (snap.consent && (!realVoice || snap.consent.transcription === "deepgram")) void listen("iniciar");
    else setConsentOpen(true);
  };

  return (
    <div className="interview">
      <header className="topbar">
        <button className="link back" onClick={() => void exit()}>
          Entrevistas
        </button>
        <div className="indicators" aria-live="polite">
          <SaveIndicator />
          <ListeningIndicator status={snap.status} />
          <ConnectionIndicator conn={conn} />
        </div>
      </header>
      <h1 className="interview-title">{snap.title}</h1>
      {snap.demo && <DemoNotice />}
      {!snap.demo && !realVoice && (snap.status === "preparada" || snap.consent) && <p className="muted small">Transcripción de demostración con un guion ficticio.</p>}
      {realVoice && <p className="muted small">Transcripción en español con Deepgram. Completa y revisa la anamnesis manualmente.</p>}
      {snap.status === "pausada" && snap.pauseReason && <PauseBanner reason={snap.pauseReason} />}
      {snap.status === "detenida" && snap.pauseReason === "audio_incompleto" && (
        <p className="banner warn" role="status">Revisa la transcripción. El servicio pudo dejar sin procesar el último audio enviado.</p>
      )}
      {exitFailed && (
        <p className="error" role="alert">No se guardaron todas las ediciones. Revisa los campos pendientes antes de salir.</p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <nav className="tabs" role="tablist" aria-label="Secciones de la entrevista">
        {(["entrevista", "anamnesis", "finalizar"] as Tab[]).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            className={tab === t ? "tab active" : "tab"}
            onClick={() => setTab(t)}
          >
            {t === "entrevista" ? "Entrevista" : t === "anamnesis" ? "Anamnesis" : "Finalizar"}
            {t === "anamnesis" && pending.length > 0 && (
              <span className="count" aria-label={`${pending.length} por revisar`}>
                {pending.length}
              </span>
            )}
          </button>
        ))}
      </nav>

      <div className="panes" data-tab={tab}>
        <section className="pane pane-entrevista" aria-label="Transcripción">
          <Speakers snap={snap} onRole={(sp, r) => run(api.setRole(id, sp, r))} />
          <Transcript snap={snap} interim={interim} highlight={highlight} />
        </section>
        <section className="pane pane-anamnesis" aria-label="Borrador de anamnesis">
          <Draft
            snap={snap}
            apply={apply}
            register={register}
            onEvidence={jumpTo}
            onFill={() => run(api.requestFill(id))}
          />
        </section>
        <section className="pane pane-finalizar" aria-label="Revisión y exportación">
          <Review
            key={tab === "finalizar" ? snap.updatedAt : "fuera"}
            snap={snap}
            session={session}
            pending={pending}
            editors={editors}
            onGoTo={jumpToField}
            onFinalize={(a) => run(api.finalize(id, a, snap.updatedAt))}
            onDelete={() => {
              if (window.confirm("¿Eliminar esta entrevista del servidor? No se puede deshacer."))
                api.remove(id).then(onExit, (e: ApiError) => setError(e.message));
            }}
          />
        </section>
      </div>

      <ControlBar
        status={snap.status}
        onStart={start}
        busy={voiceBusy}
        onPause={() => void endListen("pausar")}
        onResume={() => void listen("reanudar")}
        onStop={() => void endListen("detener")}
      />

      {consentOpen && (
        <ConsentSheet
          onCancel={() => setConsentOpen(false)}
          realVoice={realVoice}
          onAccept={(by) => void listen("iniciar", by)}
        />
      )}
    </div>
  );
}

function ListeningIndicator({ status }: { status: InterviewSnapshot["status"] }) {
  return (
    <span className={`listen listen-${status}`}>
      <span className="dot" aria-hidden="true" />
      {status === "escuchando" ? "Escuchando" : STATUS_TEXT[status]}
    </span>
  );
}

function ConnectionIndicator({ conn }: { conn: Connection }) {
  const text = {
    conectando: "Conectando…",
    conectado: "Conectado",
    reconectando: "Reconectando…",
    sin_conexion: "Sin conexión",
  }[conn];
  return <span className={`conn conn-${conn}`}>{text}</span>;
}

function PauseBanner({ reason }: { reason: string }) {
  const text =
    reason === "segundo_plano"
      ? "La escucha se pausó porque la app dejó de estar en pantalla (por ejemplo, una llamada o el bloqueo del teléfono). Toca Reanudar para continuar."
      : reason === "conexion"
        ? "La escucha se pausó porque se perdió la conexión. Toca Reanudar cuando vuelva."
        : reason === "transcripcion" || reason === "microfono"
          ? "Se interrumpió la captura o el servicio de transcripción. Toca Reanudar para continuar."
          : reason === "audio_incompleto"
            ? "La escucha está pausada. Revisa el último fragmento antes de reanudar."
            : "La escucha está pausada.";
  return (
    <p className="banner" role="status">
      {text}
    </p>
  );
}

function ConsentSheet({
  realVoice,
  onAccept,
  onCancel,
}: {
  realVoice: boolean;
  onAccept: (by: "paciente" | "representante") => void;
  onCancel: () => void;
}) {
  const [ok, setOk] = useState(false);
  const [by, setBy] = useState<"paciente" | "representante">("paciente");
  return (
    <div className="sheet-backdrop" role="presentation">
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="consent-title">
        <h2 id="consent-title">Consentimiento antes de escuchar</h2>
        <p>Antes de activar la escucha, informa a la persona:</p>
        <ul className="plain">
          <li>La conversación se transcribirá para preparar un borrador de anamnesis.</li>
          {realVoice ? (
            <li>Enviaremos el audio a Deepgram para transcribirlo. La aplicación guarda el texto en tu cuenta y descarta el audio tras enviarlo.</li>
          ) : <li>El audio no se guarda.</li>}
          <li>Tú revisarás y confirmarás todo antes de finalizar.</li>
          <li>Puede pedir que se pause o detenga en cualquier momento.</li>
        </ul>
        <fieldset className="radio-row">
          <legend>Quién otorga el consentimiento</legend>
          <label>
            <input type="radio" name="by" checked={by === "paciente"} onChange={() => setBy("paciente")} />
            Paciente
          </label>
          <label>
            <input
              type="radio"
              name="by"
              checked={by === "representante"}
              onChange={() => setBy("representante")}
            />
            Representante
          </label>
        </fieldset>
        <label className="check">
          <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />
          Informé lo anterior y la persona aceptó.
        </label>
        <div className="sheet-actions">
          <button className="btn" onClick={onCancel}>
            Cancelar
          </button>
          <button className="btn primary" disabled={!ok} onClick={() => onAccept(by)}>
            Registrar e iniciar
          </button>
        </div>
      </div>
    </div>
  );
}

function ControlBar(p: {
  status: InterviewSnapshot["status"];
  busy: boolean;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
}) {
  if (p.status === "detenida" || p.status === "finalizada") return null;
  return (
    <div className="controlbar" role="toolbar" aria-label="Controles de escucha">
      {p.status === "preparada" && (
        <button className="btn primary big" disabled={p.busy} onClick={p.onStart}>
          Iniciar escucha
        </button>
      )}
      {p.status === "escuchando" && (
        <button className="btn big" disabled={p.busy} onClick={p.onPause}>
          Pausar
        </button>
      )}
      {p.status === "pausada" && (
        <button className="btn primary big" disabled={p.busy} onClick={p.onResume}>
          Reanudar
        </button>
      )}
      {(p.status === "escuchando" || p.status === "pausada") && (
        <button className="btn danger big" disabled={p.busy} onClick={p.onStop}>
          Detener
        </button>
      )}
    </div>
  );
}

function speakerName(snap: InterviewSnapshot, speaker: number) {
  const role = snap.speakerRoles[speaker] ?? "sin_asignar";
  return role === "sin_asignar" ? `Hablante ${speaker}` : `${ROLE_LABEL[role]} (hablante ${speaker})`;
}

function Speakers({ snap, onRole }: { snap: InterviewSnapshot; onRole: (sp: number, r: SpeakerRole) => void }) {
  const speakers = Object.keys(snap.speakerRoles).map(Number);
  if (!speakers.length) return null;
  const unassigned = speakers.some((s) => snap.speakerRoles[s] === "sin_asignar");
  return (
    <div className="speakers">
      <h2 className="small-head">Quién habla</h2>
      <p className="muted small">
        La app distingue voces, pero no sabe quién es el paciente. Indícalo tú.
        {unassigned && " Mientras falte, las propuestas quedan para revisión."}
      </p>
      <div className="speaker-grid">
        {speakers.map((s) => (
          <div key={s} className="speaker">
            <label htmlFor={`sp-${s}`}>Hablante {s}</label>
            <select
              id={`sp-${s}`}
              value={snap.speakerRoles[s]}
              disabled={snap.status === "finalizada"}
              onChange={(e) => onRole(s, e.target.value as SpeakerRole)}
            >
              {(["sin_asignar", "profesional", "paciente", "acompanante"] as SpeakerRole[]).map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>
    </div>
  );
}

function fmt(sec: number) {
  return `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
}

function Transcript({
  snap,
  interim,
  highlight,
}: {
  snap: InterviewSnapshot;
  interim: { speaker: number; text: string } | null;
  highlight: string | null;
}) {
  const endRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (highlight) {
      document.getElementById(`seg-${highlight}`)?.scrollIntoView({ block: "center" });
    }
  }, [highlight]);
  useEffect(() => {
    if (!highlight && snap.status === "escuchando") endRef.current?.scrollIntoView({ block: "end" });
  }, [snap.segments.length, interim?.text, highlight, snap.status]);

  if (!snap.segments.length && !interim)
    return (
      <p className="empty">
        {snap.status === "preparada"
          ? "Inicia la escucha para ver aquí la transcripción. Primero se pedirá el consentimiento."
          : "Aún no hay texto transcrito."}
      </p>
    );
  return (
    <div className="transcript">
      <ol ref={listRef} className="segments">
        {snap.segments.map((s) => (
          <li
            key={s.id}
            id={`seg-${s.id}`}
            className={`segment ${highlight === s.id ? "flash" : ""} role-${snap.speakerRoles[s.speaker]}`}
          >
            <span className="seg-meta">
              {speakerName(snap, s.speaker)} <time>{fmt(s.start)}</time>
            </span>
            <span className="seg-text">{s.text}</span>
          </li>
        ))}
      </ol>
      {interim && (
        <p className="interim" aria-live="off">
          <span className="seg-meta">{speakerName(snap, interim.speaker)}, provisional</span>
          <span className="seg-text">{interim.text}</span>
        </p>
      )}
      <div ref={endRef} />
    </div>
  );
}

function StatusChip({ status }: { status: FieldState["status"] }) {
  const glyph = { no_referido: "○", propuesto: "◐", requiere_revision: "▲", confirmado: "✓" }[status];
  return (
    <span className={`chip chip-${status}`}>
      <span aria-hidden="true">{glyph}</span> {STATUS_LABEL[status]}
    </span>
  );
}

function Draft({
  snap,
  apply,
  register,
  onEvidence,
  onFill,
}: {
  snap: InterviewSnapshot;
  apply: (snapshot: InterviewSnapshot) => void;
  register: RegisterEditor;
  onEvidence: (segId: string) => void;
  onFill: () => void;
}) {
  return (
    <div className="draft">
      {snap.ai && <AiFillPanel snap={snap} onFill={onFill} />}
      <p className="muted small">
        {snap.ai
          ? "Cada propuesta de Claude muestra el fragmento literal que la respalda. Toca un fragmento para verlo en la transcripción."
          : snap.transcription === "deepgram"
          ? "Completa los campos a partir de la entrevista y confirma los datos que revisaste."
          : "Cada propuesta muestra el fragmento que la respalda. Toca un fragmento para verlo en la transcripción."}{" "}
        Lo que no se mencionó queda como No referido.
      </p>
      {snap.template.sections.map((sec) => (
        <section key={sec.id} className="draft-section">
          <h2>{sec.title}</h2>
          {sec.fields.map((f) => (
            <FieldRow
              key={f.id}
              field={f}
              state={snap.fields[f.id]}
              locked={snap.status === "finalizada"}
              interviewId={snap.id}
              apply={apply}
              register={register}
              onEvidence={onEvidence}
            />
          ))}
        </section>
      ))}
    </div>
  );
}

/**
 * El puente de la extensión solicita el contenido al servidor. Ningún valor
 * clínico viaja en los mensajes de la página.
 */
function RayenTransfer({ id, sessionMark }: { id: string; sessionMark: string }) {
  const [present, setPresent] = useState<boolean | null>(null);
  const [state, setState] = useState<{ kind: "idle" | "sending" | "ok" | "error"; msg?: string }>({ kind: "idle" });
  const request = useRef<string | null>(null);
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.source !== window || e.origin !== location.origin) return;
      const d = e.data as { fuente?: string; tipo?: string; mensaje?: string; protocolo?: number; solicitud?: string };
      if (d?.fuente !== "aa-extension") return;
      if (d.tipo === "aa:extension-presente") setPresent(d.protocolo === 2);
      if (!request.current || d.solicitud !== request.current) return;
      if (d.tipo === "aa:traspaso-recibido") setState({ kind: "ok" });
      if (d.tipo === "aa:traspaso-error") setState({ kind: "error", msg: d.mensaje });
      if (d.tipo === "aa:traspaso-retirado") setState({ kind: "idle" });
    };
    window.addEventListener("message", onMsg);
    window.postMessage({ fuente: "aa-app", tipo: "aa:hay-extension" }, location.origin);
    const t = setTimeout(() => setPresent((p) => p ?? false), 800);
    return () => {
      window.removeEventListener("message", onMsg);
      clearTimeout(t);
    };
  }, []);
  const send = () => {
    const solicitud = crypto.randomUUID();
    request.current = solicitud;
    setState({ kind: "sending" });
    window.postMessage({ fuente: "aa-app", tipo: "aa:traspaso", id, sessionMark, solicitud }, location.origin);
    setTimeout(() => {
      if (request.current === solicitud)
        setState((s) => (s.kind === "sending" ? { kind: "error", msg: "La extensión no respondió." } : s));
    }, 12000);
  };
  return (
    <section className="rayen" aria-labelledby="rayen-t">
      <h2 id="rayen-t">Completar la ficha clínica (prototipo)</h2>
      <p className="muted small">
        Con la extensión instalada en Chrome o Edge del computador, la anamnesis finalizada se puede completar en la ficha
        con vista previa y confirmación. La extensión nunca guarda ni firma: eso lo haces tú. Por ahora solo funciona con
        el <a href="/simulador-ficha/" target="_blank" rel="noopener">simulador de ficha</a> (datos ficticios).
      </p>
      {present === false && (
        <p className="banner small">
          Instala o actualiza la extensión y recarga esta página. <a href="/extension/">Ver instrucciones</a>.
        </p>
      )}
      <button className="btn" onClick={send} disabled={!present || state.kind === "sending"}>
        {state.kind === "sending" ? "Enviando…" : "Enviar a la extensión"}
      </button>
      {state.kind === "ok" && (
        <p className="ok small" role="status">
          Lista en la extensión mientras tu sesión siga activa, hasta 60 minutos o las 23:59. Mantén abierta esta pestaña
          y abre el simulador en otra pestaña de la misma ventana.
        </p>
      )}
      {state.kind === "error" && (
        <p className="error small" role="alert">
          {state.msg}
        </p>
      )}
    </section>
  );
}

/** Llenado asistido con Claude: solicitud, estado y avisos. Las propuestas se muestran en cada campo. */
function AiFillPanel({ snap, onFill }: { snap: InterviewSnapshot; onFill: () => void }) {
  const ai = snap.ai!;
  const blocked =
    snap.status === "finalizada"
      ? "La anamnesis ya fue finalizada."
      : snap.status === "escuchando" || snap.status === "preparada"
        ? "Pausa o detén la escucha para completar con Claude."
        : !snap.segments.length
          ? "Aún no hay transcripción."
          : null;
  const pending = ai.status === "pendiente";
  return (
    <section className="ai-panel" aria-labelledby="ai-title">
      <h2 id="ai-title">Llenado asistido con Claude</h2>
      <p className="muted small">
        Claude propone datos solo con un fragmento literal de la transcripción; el servidor descarta lo que no tenga respaldo.
        Medicamentos, dosis, alergias y contradicciones siempre requieren tu revisión, tus correcciones nunca se sobrescriben y
        nada se finaliza sin tu confirmación.
      </p>
      <p className={`ai-status ai-${ai.status}`} role={ai.status === "error" ? "alert" : "status"}>
        {ai.status === "sin_solicitar" && "Aún no se ha solicitado."}
        {pending && "Claude está revisando la transcripción… Puedes seguir editando mientras tanto."}
        {ai.status === "listo" &&
          `Propuestas listas: ${ai.accepted}${ai.model ? ` (${ai.model})` : ""}. Revisa cada campo antes de finalizar.`}
        {(ai.status === "error" || ai.status === "descartado") && ai.message}
      </p>
      {ai.status === "listo" && ai.message && <p className="muted small">{ai.message}</p>}
      {ai.stale && (
        <p className="banner warn small">Hay transcripción nueva desde el último llenado. Vuelve a completar para incluirla.</p>
      )}
      {ai.status === "error" && <p className="small">Puedes seguir completando los campos manualmente.</p>}
      <button className="btn" onClick={onFill} disabled={pending || Boolean(blocked)}>
        {pending ? "Completando…" : ai.status === "sin_solicitar" ? "Completar con Claude" : "Volver a completar con Claude"}
      </button>
      {blocked && !pending && <p className="muted small">{blocked}</p>}
    </section>
  );
}

function FieldRow({
  interviewId, field, state, locked, apply, register, onEvidence,
}: {
  interviewId: string;
  field: TemplateField;
  state: FieldState;
  locked: boolean;
  apply: (snapshot: InterviewSnapshot) => void;
  register: RegisterEditor;
  onEvidence: (segId: string) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const shown = state.professionalValue ?? state.proposedValue ?? "No referido";
  const startEdit = () => {
    setError("");
    setEditing(state.draftValue ?? (shown === "No referido" ? "" : shown));
  };
  const act = async (request: Promise<InterviewSnapshot>) => {
    setBusy(true);
    setError("");
    try {
      apply(await request);
    } catch (e) {
      setError((e as Error).message);
      if (e instanceof ApiError && e.status === 409) await api.interview(interviewId).then(apply, () => undefined);
    } finally {
      setBusy(false);
    }
  };
  const confirm = (value: string | null) => act(api.confirm(interviewId, field.id, value, state.editVersion, state.proposalVersion));
  const discard = () => {
    if (state.draftValue === null || !window.confirm("¿Descartar solo la edición pendiente de este campo? Se conservará el valor anterior.")) return;
    void act(api.discardDraft(interviewId, field.id, state.draftValue, state.editVersion));
  };
  const newItems = state.items.filter((i) => state.newItemIds.includes(i.id));
  const oldItems = state.items.filter((i) => !state.newItemIds.includes(i.id));

  const status = editing !== null ? "requiere_revision" : state.status;
  const canDecide = !locked && editing === null && state.draftValue === null;
  return (
    <article className={`field st-${status}`} id={`field-${field.id}`} tabIndex={-1} aria-labelledby={`label-${field.id}`}>
      <header className="field-head">
        <h3 id={`label-${field.id}`}>{field.label}</h3>
        <StatusChip status={status} />
      </header>
      {field.hint && <p className="muted small">{field.hint}</p>}
      {error && <p className="error small" role="alert">{error}</p>}
      {editing !== null ? (
        <FieldEditor interviewId={interviewId} field={field} initial={editing} state={state} register={register}
          apply={apply} locked={locked} close={() => setEditing(null)} />
      ) : (
        <>
          {state.draftValue !== null && <span className="muted small">Valor anterior</span>}
          <p className={`value ${shown === "No referido" ? "muted" : ""}`}>
            {shown}
            {state.editedByProfessional && <span className="tag">Editado por ti</span>}
          </p>
          {!locked && state.draftValue !== null && (
            <div className="saved-edit">
              <strong>Tu borrador pendiente</strong>
              <p className="value">{state.draftValue.trim() || "Sin texto"}</p>
              <div className="actions">
                <button className="btn small primary" disabled={busy} onClick={startEdit}>Continuar edición</button>
                <button className="btn small" disabled={busy} onClick={discard}>Descartar borrador</button>
              </div>
            </div>
          )}
        </>
      )}
      {state.reasons.length > 0 && (
        <ul className="reasons">
          {state.reasons.map((r) => (
            <li key={r}>{REASON_LABEL[r]}</li>
          ))}
        </ul>
      )}

      {oldItems.length > 0 && <Items items={oldItems} onEvidence={onEvidence} />}

      {newItems.length > 0 && (
        <div className="new-info">
          <p className="small">
            Información nueva después de tu confirmación. Tu texto no se cambió.
          </p>
          <Items items={newItems} onEvidence={onEvidence} />
          {canDecide && (
            <div className="actions">
              <button className="btn small" disabled={busy} onClick={() => confirm(state.professionalValue)}>
                Mantener mi texto
              </button>
              <button className="btn small primary" disabled={busy} onClick={() => {
                const prior = state.professionalValue === "No referido" ? null : state.professionalValue;
                setEditing([prior, ...newItems.map((i) => i.value)].filter(Boolean).join("; "));
              }}>
                Revisar texto combinado
              </button>
            </div>
          )}
        </div>
      )}
      {canDecide && (
        <div className="actions">
          {newItems.length === 0 && state.status !== "confirmado" && (state.proposedValue || state.professionalValue) && (
            <button className="btn small primary" disabled={busy} onClick={() => confirm(null)}>
              {state.reasons.includes("cambio_hablante") ? "Volver a confirmar" : "Confirmar"}
            </button>
          )}
          <button className="btn small" disabled={busy} onClick={startEdit}>
            {field.manualOnly && !state.professionalValue ? "Escribir" : "Editar"}
          </button>
          {shown !== "No referido" && (
            <button className="btn small quiet" disabled={busy}
              onClick={() => act(api.notReported(interviewId, field.id, state.editVersion, state.proposalVersion))}>
              Marcar No referido
            </button>
          )}
        </div>
      )}
    </article>
  );
}

function Items({ items, onEvidence }: { items: ProposalItem[]; onEvidence: (s: string) => void }) {
  return (
    <ul className="items">
      {items.map((it) => (
        <li key={it.id} className={`item cls-${it.classification}`}>
          <span className="cls">{CLASSIFICATION_LABEL[it.classification]}</span>
          {it.corrected && <span className="cls corr">Corregido por quien habla</span>}
          {it.evidence.map((e) => (
            <span key={e.segmentId} className="evidence-wrap">
              {e.context && (
                <button className="evidence context" onClick={() => onEvidence(e.context!.segmentId)}>
                  {e.context.quote}
                </button>
              )}
              <button className="evidence" onClick={() => onEvidence(e.segmentId)}>
                <q>{e.quote}</q> <time>{fmt(e.start)}</time>
              </button>
            </span>
          ))}
          {it.corrected && (
            <span className="discarded">
              Descartado: <q>{it.corrected.discardedQuote}</q>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function Review({
  snap,
  session,
  pending,
  editors,
  onGoTo,
  onFinalize,
  onDelete,
}: {
  snap: InterviewSnapshot;
  session: SessionInfo;
  pending: TemplateField[];
  editors: ReadonlyMap<string, () => Promise<void>>;
  onGoTo: (fieldId: string) => void;
  onFinalize: (attested: boolean) => void;
  onDelete: () => void;
}) {
  const [attested, setAttested] = useState(false);
  const [evidence, setEvidence] = useState(false);
  const blocked = pending.length > 0 || snap.status !== "detenida" || snap.ai?.status === "pendiente";
  const counts = Object.values(snap.fields).reduce<Record<string, number>>((acc, f) => {
    const status = editors.has(f.fieldId) ? "requiere_revision" : f.status;
    acc[status] = (acc[status] ?? 0) + 1;
    return acc;
  }, {});
  const exp = (format: string) =>
    `/api/interviews/${snap.id}/export?format=${format}${evidence ? "&respaldo=1" : ""}`;

  return (
    <div className="review">
      <dl className="tally">
        {(["confirmado", "propuesto", "requiere_revision", "no_referido"] as const).map((s) => (
          <div key={s}>
            <dt>
              <StatusChip status={s} />
            </dt>
            <dd>{counts[s] ?? 0}</dd>
          </div>
        ))}
      </dl>

      {snap.status === "finalizada" ? (
        <>
          <p className="ok">
            Finalizada y confirmada por {session.professional.name}. Ya no se puede editar.
          </p>
          <h2>Exportar</h2>
          <label className="check">
            <input type="checkbox" checked={evidence} onChange={(e) => setEvidence(e.target.checked)} />
            Incluir fragmentos de respaldo
          </label>
          {(snap.template.source?.kind === "docx" || snap.template.source?.kind === "xlsx") && (
            <p className="muted small">
              El formato de tu plantilla llena una copia del archivo original en los marcadores, líneas o
              celdas que confirmaste. Revisa el resultado: el diseño puede variar.
            </p>
          )}
          <div className="export-grid">
            <a className="btn" href={exp("txt")} download>
              Texto (.txt)
            </a>
            <a className="btn" href={exp("docx")} download>
              Word (.docx)
            </a>
            <a className="btn" href={exp("pdf")} download>
              PDF
            </a>
            {snap.template.source?.kind === "docx" && (
              <a className="btn" href={`/api/interviews/${snap.id}/export?format=original`} download>
                Word (formato de tu plantilla)
              </a>
            )}
            {snap.template.source?.kind === "xlsx" && (
              <a className="btn" href={`/api/interviews/${snap.id}/export?format=original`} download>
                Excel (formato de tu plantilla)
              </a>
            )}
          </div>
          <RayenTransfer key={snap.id} id={snap.id} sessionMark={session.sessionMark} />
        </>
      ) : (
        <>
          {snap.status !== "detenida" && (
            <p className="banner">Detén la escucha para poder finalizar.</p>
          )}
          {snap.ai?.status === "pendiente" && (
            <p className="banner" role="status">Claude sigue revisando la transcripción. Espera el resultado antes de finalizar.</p>
          )}
          {pending.length > 0 && (
            <section className="pending-review" aria-labelledby="review-title">
              <h2 id="review-title">Campos que requieren revisión ({pending.length})</h2>
              <ul>
                {pending.map((field) => {
                  const f = snap.fields[field.id];
                  const reason = editors.has(field.id) ? "Edición abierta" :
                    f.draftValue !== null ? "Borrador sin confirmar" :
                    f.reasons.includes("contradiccion") ? "Hay versiones distintas en la entrevista" :
                    REASON_LABEL[f.reasons[0]];
                  return (
                    <li key={field.id}>
                      <button type="button" onClick={() => onGoTo(field.id)}>
                        <span><strong>{field.label}</strong><small>{reason}</small></span>
                        <span aria-hidden="true">›</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          <label className="check">
            <input type="checkbox" disabled={blocked} checked={attested && !blocked} onChange={(e) => setAttested(e.target.checked)} />
            Revisé el borrador completo. Lo propuesto que no modifiqué queda confirmado tal como está.
          </label>
          <button
            className="btn primary wide"
            disabled={!attested || blocked}
            onClick={() => onFinalize(attested)}
          >
            Finalizar anamnesis
          </button>
        </>
      )}

      <h2>Eliminar</h2>
      <p className="muted small">
        {snap.autoDeleteAt
          ? `Según tu configuración, se eliminará del servidor el ${new Date(snap.autoDeleteAt).toLocaleString("es-CL")} si no hay actividad.`
          : "Queda guardada en tu cuenta: no se elimina automáticamente."}
      </p>
      <button className="btn danger" onClick={onDelete}>
        Eliminar entrevista ahora
      </button>
    </div>
  );
}
