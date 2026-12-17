/**
 * Combina las propuestas extraídas con las decisiones del profesional.
 * Regla central: el texto del profesional nunca se sobrescribe.
 */
import { createHash } from "node:crypto";
import type { FieldId, FieldState, ProposalItem, ReviewReason, Template } from "../../shared/types";
import { allFields } from "../../shared/template-generic";

export interface ProfessionalFieldState {
  confirmed: boolean;
  value: string | null;
  edited: boolean;
  /** Ítems que el profesional ya tuvo a la vista al confirmar. */
  ackItemIds: string[];
  /** Hablantes de las citas y preguntas de contexto que se revisaron. */
  ackSpeakers?: number[];
  /** Texto en edición autoguardado (aún no confirmado). */
  draft?: string | null;
  /** Una reasignación de hablante invalidó el respaldo que se había revisado. */
  speakerReview?: boolean;
}

/** Las propuestas nuevas no invalidan el editor. Las decisiones manuales sí. */
export function editVersion(p?: ProfessionalFieldState) {
  if (!p) return "inicial";
  return createHash("sha256")
    .update(JSON.stringify([p.confirmed, p.value, p.edited, p.ackItemIds, p.ackSpeakers ?? [], p.draft ?? null, !!p.speakerReview]))
    .digest("base64url");
}

export function computeFields(
  template: Template,
  items: ProposalItem[],
  prof: Record<FieldId, ProfessionalFieldState | undefined>,
): Record<FieldId, FieldState> {
  const out: Record<FieldId, FieldState> = {};
  for (const f of allFields(template)) {
    const its = items.filter((i) => i.fieldId === f.id);
    const p = prof[f.id];
    const reasons: ReviewReason[] = [...new Set(its.flatMap((i) => i.reasons))];
    const proposedValue = its.length ? its.map((i) => i.value).join("; ") : null;

    let status: FieldState["status"];
    let newItemIds: string[] = [];
    if (p?.confirmed) {
      newItemIds = its.filter((i) => !p.ackItemIds.includes(i.id)).map((i) => i.id);
      if (newItemIds.length) {
        status = "requiere_revision";
        reasons.push("nueva_informacion");
      } else {
        status = "confirmado";
        reasons.length = 0;
      }
    } else if (its.length === 0) {
      status = "no_referido";
    } else {
      status = reasons.length ? "requiere_revision" : "propuesto";
    }

    // Incluso un borrador vacío puede indicar que se quiso borrar el texto.
    // Nunca permitir que la revisión global acepte el valor anterior por omisión.
    if (p?.speakerReview) reasons.push("cambio_hablante");
    if (p?.draft != null) reasons.push("borrador_pendiente");
    if (reasons.length) status = "requiere_revision";

    out[f.id] = {
      fieldId: f.id,
      editVersion: editVersion(p),
      proposalVersion: its.length
        ? createHash("sha256").update(JSON.stringify(its.map((i) => [i.id, i.reasons]))).digest("base64url")
        : "sin_propuestas",
      status,
      proposedValue,
      professionalValue: p?.confirmed ? p.value : null,
      editedByProfessional: Boolean(p?.edited),
      draftValue: p?.draft ?? null,
      items: its,
      newItemIds,
      reasons,
    };
  }
  return out;
}

/** Valor que se exporta para un campo. */
export function finalValue(fs: FieldState): string {
  if (fs.professionalValue !== null) return fs.professionalValue;
  if (fs.proposedValue !== null) return fs.proposedValue;
  return "No referido";
}
