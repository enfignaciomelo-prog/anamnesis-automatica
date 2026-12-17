import { useCallback, useEffect, useRef, useState } from "react";
import type { FieldState, InterviewSnapshot, TemplateField } from "../shared/types";
import { api, ApiError } from "./api";
import { registerFlush } from "./session";

export type RegisterEditor = (fieldId: string, flush: () => Promise<void>) => () => void;

/** La edición solo se cierra después de que el servidor responda. */
export function FieldEditor({
  interviewId, field, state, initial, register, apply, close, locked,
}: {
  interviewId: string;
  field: TemplateField;
  state: FieldState;
  initial: string;
  register: RegisterEditor;
  apply: (snapshot: InterviewSnapshot) => void;
  close: () => void;
  locked: boolean;
}) {
  const [text, setText] = useState(initial);
  const [saving, setSaving] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState<"loading" | "ready" | "error" | null>(null);
  const version = useRef(state.editVersion);
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const chain = useRef(Promise.resolve());
  const committing = useRef(false);

  // Un conflicto también puede llegar sin el canal de eventos abierto.
  // No ofrecer descartar texto contra una copia anterior de la entrevista.
  const compare = useCallback(async () => {
    setConflict("loading");
    try {
      apply(await api.interview(interviewId));
      setConflict("ready");
    } catch {
      setConflict("error");
    }
  }, [apply, interviewId]);

  // Serializa los autoguardados. Cada uno usa la versión que devolvió el
  // anterior y solo el último puede anunciar "Guardado".
  const flush = useCallback((): Promise<void> => {
    clearTimeout(timer.current);
    if (committing.current) return chain.current;
    const task = chain.current.catch(() => undefined).then(async () => {
      if (pending.current === null) return;
      const value = pending.current;
      setSaving("saving");
      try {
        const result = await api.saveDraft(interviewId, field.id, value, version.current);
        version.current = result.editVersion;
        if (pending.current === value) {
          pending.current = null;
          setSaving("saved");
        }
      } catch (e) {
        if (e instanceof ApiError && e.code === "edicion_cambiada") await compare();
        setSaving("error");
        throw e;
      }
    });
    chain.current = task;
    return task;
  }, [interviewId, field.id, compare]);

  useEffect(() => {
    const unregister = register(field.id, flush);
    const stop = registerFlush(flush);
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (pending.current !== null || committing.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      clearTimeout(timer.current);
      unregister();
      stop();
    };
  }, [field.id, register, flush]);

  const change = (value: string) => {
    setText(value);
    setError("");
    pending.current = value;
    setSaving("idle");
    clearTimeout(timer.current);
    if (!conflict) timer.current = setTimeout(() => void flush().catch(() => undefined), 1200);
  };

  const finish = async (confirm: boolean) => {
    if (busy || locked || conflict) return;
    setBusy(true);
    setError("");
    clearTimeout(timer.current);
    try {
      if (confirm) {
        // Esperar un autoguardado ya enviado. El texto más reciente se manda
        // directamente en la confirmación y no queda un guardado posterior.
        committing.current = true;
        chain.current = chain.current.catch(() => undefined).then(async () => {
          const result = await api.confirm(interviewId, field.id, text, version.current, state.proposalVersion);
          pending.current = null;
          apply(result);
        });
        await chain.current;
      } else {
        await flush();
        apply(await api.interview(interviewId));
      }
      close();
    } catch (e) {
      if (e instanceof ApiError && e.code === "edicion_cambiada") await compare();
      else if (e instanceof ApiError && e.status === 409) {
        setError(e.message);
        await api.interview(interviewId).then(apply, () => undefined);
      }
      else setError(confirm ? "No se pudo confirmar. Tu texto sigue aquí. Vuelve a intentarlo." : "No se pudo cerrar la edición. Intenta guardar de nuevo.");
    } finally {
      committing.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="edit">
      <label className="sr-only" htmlFor={`t-${field.id}`}>Texto para {field.label}</label>
      <textarea id={`t-${field.id}`} value={text} rows={4} maxLength={5000} readOnly={busy || locked}
        onChange={(e) => change(e.target.value)} autoFocus />
      {locked ? (
        <>
          <p role="alert">La entrevista se finalizó en otra pantalla. Este texto local no se incorporó.</p>
          <button className="btn small" onClick={() => {
            if (window.confirm("¿Descartar la edición local que quedó fuera de la entrevista finalizada?")) close();
          }}>Descartar edición local</button>
        </>
      ) : conflict === "loading" ? (
        <p role="status">Consultando la última versión del campo…</p>
      ) : conflict === "error" ? (
        <div className="conflict" role="alert">
          <p>El campo cambió y no se pudo consultar el texto del servidor. Tu edición sigue aquí.</p>
          <button className="btn small" onClick={() => void compare()}>Volver a comparar</button>
        </div>
      ) : conflict === "ready" ? (
        <div className="conflict" role="alert">
          <strong>El campo cambió en otra pantalla.</strong>
          <p>Tu texto sigue en el editor. En el servidor figura lo siguiente.</p>
          <blockquote>{(state.draftValue ?? state.professionalValue ?? state.proposedValue ?? "No referido").trim() || "Sin texto"}</blockquote>
          <div className="actions">
            <button className="btn small" onClick={() => {
              if (!window.confirm("¿Descartar tu edición local y conservar la del servidor?")) return;
              pending.current = null;
              close();
            }}>Conservar la del servidor</button>
            <button className="btn small" onClick={() => {
              version.current = state.editVersion;
              pending.current = text;
              setSaving("idle");
              setConflict(null);
            }}>Seguir revisando mi texto</button>
          </div>
        </div>
      ) : (
        <>
          <p className={`draft-state ds-${saving === "saved" ? "guardado" : saving}`} aria-live="polite">
            {saving === "saving" && "Guardando borrador…"}
            {saving === "saved" && "Borrador guardado en el servidor (aún sin confirmar)"}
            {saving === "error" && "Error al guardar el borrador. Conserva esta pantalla abierta y vuelve a intentarlo."}
          </p>
          {error && <p className="error small" role="alert">{error}</p>}
          <div className="actions">
            <button className="btn small" onClick={() => void finish(false)} disabled={busy}>
              {text === initial && saving === "idle" ? "Cerrar editor" : "Guardar como borrador"}
            </button>
            <button className="btn small primary" onClick={() => void finish(true)} disabled={busy || !text.trim()}>
              Guardar y confirmar
            </button>
          </div>
        </>
      )}
    </div>
  );
}
