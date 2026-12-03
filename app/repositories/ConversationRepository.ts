import { getDatabase } from 'database';
import { Conversation } from 'types';

// Pinned conversations first, in the order they were pinned, then the rest by date
export const CONVERSATIONS_ORDER_BY =
  'ORDER BY pin_order IS NULL, pin_order ASC, last_used DESC, id DESC';

export function rowToConversation(row: Record<string, any>): Conversation {
  return {
    id: row.id as number,
    title: row.title as string,
    lastUsed: row.last_used as string,
    modelId: row.model_id as number,
    isPinned: row.pin_order != null,
  };
}

export async function getAllConversations(): Promise<Conversation[]> {
  const db = getDatabase();
  const result = await db.execute(
    `SELECT * FROM conversations ${CONVERSATIONS_ORDER_BY}`,
  );
  return result.rows.map(rowToConversation);
}

export async function getLastUsedConversationId(): Promise<number | undefined> {
  const db = getDatabase();
  const result = await db.execute(
    'SELECT id FROM conversations ORDER BY last_used DESC, id DESC LIMIT 1',
  );
  return result.rows.length > 0 ? (result.rows[0].id as number) : undefined;
}

export async function getConversationById(
  id: number,
): Promise<Conversation | undefined> {
  const db = getDatabase();
  const result = await db.execute('SELECT * FROM conversations WHERE id = ?', [
    id,
  ]);
  return result.rows.length > 0 ? rowToConversation(result.rows[0]) : undefined;
}

// Resolves to undefined when the model is gone — `modelIdInUse` outlives the
// row it points at for the rest of a session when a delete fails part-way
// (app state lives in a separate store, so ON DELETE CASCADE can't clear it and
// only dropStaleIdsInUse at the next launch would). Guarded by an EXISTS inside
// the insert for the same reason as insertMessage: no check-then-write window,
// and a deleted model makes this a no-op rather than a foreign key error.
export async function insertConversation(
  conversation: Omit<Conversation, 'id' | 'lastUsed' | 'isPinned'>,
): Promise<number | undefined> {
  const db = getDatabase();
  let insertId: number | undefined;

  await db.transaction(async tx => {
    const result = await tx.execute(
      `INSERT INTO conversations (title, model_id)
      SELECT ?, ?
      WHERE EXISTS (SELECT 1 FROM models WHERE id = ?)`,
      [conversation.title, conversation.modelId, conversation.modelId],
    );

    // See insertMessage: insertId stays stale on a no-op, rowsAffected does not.
    if ((result.rowsAffected ?? 0) > 0) {
      insertId = result.insertId!;
    }
  });
  return insertId;
}

export async function updateConversation(
  conversation: Conversation,
): Promise<void> {
  const db = getDatabase();
  await db.transaction(async tx => {
    await tx.execute(
      `UPDATE conversations SET title = ?, last_used = ?, model_id = ? WHERE id = ?`,
      [
        conversation.title,
        conversation.lastUsed,
        conversation.modelId,
        conversation.id,
      ],
    );
  });
}

// Writes go through a transaction: its commit is what wakes the reactive
// queries (useConversations), a bare execute does not.
export async function renameConversation(
  id: number,
  title: string,
): Promise<void> {
  const db = getDatabase();
  await db.transaction(async tx => {
    await tx.execute('UPDATE conversations SET title = ? WHERE id = ?', [
      title,
      id,
    ]);
  });
}

// Ranks the conversation after every one already pinned. A no-op on one that
// is pinned already, so it keeps its place.
export async function pinConversation(id: number): Promise<void> {
  const db = getDatabase();
  await db.transaction(async tx => {
    await tx.execute(
      `UPDATE conversations
      SET pin_order = (SELECT COALESCE(MAX(pin_order), 0) + 1 FROM conversations)
      WHERE id = ? AND pin_order IS NULL`,
      [id],
    );
  });
}

export async function unpinConversation(id: number): Promise<void> {
  const db = getDatabase();
  await db.transaction(async tx => {
    await tx.execute('UPDATE conversations SET pin_order = NULL WHERE id = ?', [
      id,
    ]);
  });
}

// The running topic line of a conversation (see services/webSearch/
// conversationDigest). Kept out of Conversation and updateConversation so a
// rename or a last-used bump can never write a stale digest back.
export async function getConversationDigest(
  id: number,
): Promise<string | null> {
  const db = getDatabase();
  const result = await db.execute(
    'SELECT digest FROM conversations WHERE id = ?',
    [id],
  );
  const digest = result.rows[0]?.digest;
  return typeof digest === 'string' && digest.trim() ? digest : null;
}

export async function setConversationDigest(
  id: number,
  digest: string,
): Promise<void> {
  const db = getDatabase();
  await db.execute('UPDATE conversations SET digest = ? WHERE id = ?', [
    digest,
    id,
  ]);
}

export async function deleteConversation(id: number): Promise<void> {
  const db = getDatabase();
  await db.transaction(async tx => {
    await tx.execute('DELETE FROM messages WHERE conversation_id = ?', [id]);
    await tx.execute('DELETE FROM conversations WHERE id = ?', [id]);
  });
}

// Every conversation of one model, with their messages — for a system model,
// whose row (and so the ON DELETE CASCADE) never goes.
export async function deleteConversationsByModelId(
  modelId: number,
): Promise<void> {
  const db = getDatabase();
  await db.transaction(async tx => {
    await tx.execute(
      'DELETE FROM messages WHERE conversation_id IN (SELECT id FROM conversations WHERE model_id = ?)',
      [modelId],
    );
    await tx.execute('DELETE FROM conversations WHERE model_id = ?', [modelId]);
  });
}

export async function deleteAllConversations(): Promise<void> {
  const db = getDatabase();
  await db.transaction(async tx => {
    await tx.execute('DELETE FROM messages');
    await tx.execute('DELETE FROM conversations');
  });
}
