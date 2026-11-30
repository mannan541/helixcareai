import { query } from '../../config/database';
import { getTenantId } from '../../config/tenantContext';

export type TherapyNoteRow = {
  note_text: string;
};

/**
 * Find relevant therapy notes for a child by embedding similarity (L2 distance).
 * Uses therapy_embeddings table (768-dim Gemini embeddings).
 */
export async function findRelevantNotes(
  childId: string,
  embedding: number[],
  limit: number = 5
): Promise<string[]> {
  if (!childId || !embedding?.length) return [];
  return searchAllChildren([childId], `[${embedding.join(',')}]`, limit);
}

/**
 * Cross-child search for global assistant, strictly scoped to active tenant.
 */
export async function searchAllChildren(
  childIds: string[],
  vectorStr: string,
  limit: number = 5
): Promise<string[]> {
  if (!childIds.length) return [];
  const tenantId = getTenantId();
  const rows = await query<TherapyNoteRow>(
    `SELECT note_text, child_id
     FROM therapy_embeddings
     WHERE tenant_id = $1 AND child_id = ANY($2)
     ORDER BY embedding <-> $3::vector
     LIMIT $4`,
    [tenantId, childIds, vectorStr, limit]
  );
  return rows.map((r) => r.note_text);
}

