/**
 * Traspaso de una anamnesis finalizada a la extensión del navegador (conector
 * Rayen, prototipo). Solo valores que el profesional revisó y confirmó al
 * finalizar; nunca transcripción, respaldos ni propuestas pendientes.
 */
import type { InterviewSnapshot, TransferPayload } from "../../shared/types";
import { finalValue } from "../extraction/merge";
import { HttpError } from "../http";

/** El traspaso nunca supera el vencimiento de la sesión al emitirlo. */
export const TRANSFER_TTL_MS = 60 * 60_000;

export function buildTransfer(
  s: InterviewSnapshot, professionalName: string, now: number, sessionMark: string, sessionDeadline: number,
): TransferPayload {
  if (s.status !== "finalizada" || !s.finalizedAt)
    throw new HttpError(409, "no_finalizada", "Finaliza la revisión antes de enviarla a la ficha clínica.");
  const fields = s.template.sections.flatMap((sec) =>
    sec.fields.map((f) => {
      const st = s.fields[f.id];
      const value = finalValue(st);
      return {
        id: f.id,
        concept: f.concept ?? null,
        section: sec.title,
        label: f.label,
        value,
        notReported: value === "No referido",
        editedByProfessional: st.editedByProfessional,
      };
    }),
  );
  return {
    sessionMark,
    kind: "anamnesis-automatica/traspaso",
    version: 1,
    interviewId: s.id,
    title: s.title,
    templateName: s.templateName,
    templateId: s.template.id,
    templateVersion: s.template.version,
    finalizedAt: s.finalizedAt,
    professionalName,
    demo: s.demo,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(Math.min(now + TRANSFER_TTL_MS, sessionDeadline)).toISOString(),
    fields,
  };
}
