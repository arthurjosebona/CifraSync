/**
 * POST /api/sync/push — aplica um lote de mutações numa transação única (ADR 0005).
 *
 * - Idempotente: o id da mutação (mid) fica registrado e o reenvio devolve o mesmo resultado.
 * - Controle por `version`: base igual à atual → aplica; diferente → conflito.
 * - Conflito em letra ou partitura de música: ninguém perde texto — fica a versão do servidor e a do
 *   aparelho vira uma "cópia de conflito". Nos demais casos vale a última escrita.
 * - Recusa: a linha do servidor só volta para quem pode lê-la; para os outros, `row: null`.
 */
import { Id, LIMITS } from '@cifrasync/shared';
import { and, count, eq, lt } from 'drizzle-orm';
import { z } from 'zod';

import type { Db } from '../db/client.js';
import { appliedMutations, groupMembers, groups } from '../db/schema.js';
import { canRead, canWrite, receivedSongs } from './permissions.js';
import { SYNC_TABLES, SYNC_TABLE_NAMES, type Row, type SyncTableName } from './tables.js';

export const PushBody = z.object({
  deviceId: z.string().min(1).max(64),
  mutations: z
    .array(
      z.object({
        mid: z.string().min(1).max(64),
        table: z.enum(SYNC_TABLE_NAMES as [SyncTableName, ...SyncTableName[]]),
        op: z.enum(['upsert', 'delete']),
        rowId: z.string().min(1).max(64),
        baseVersion: z.number().int().nonnegative(),
        data: z.record(z.string(), z.unknown()),
      }),
    )
    .max(LIMITS.pushBatchSize),
});
export type PushBody = z.infer<typeof PushBody>;

export type MutationResult =
  | { mid: string; status: 'ok'; row: Row }
  | { mid: string; status: 'conflict'; row: Row; copyId?: string }
  | { mid: string; status: 'rejected'; reason: string; row: Row | null };

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

function stripServerFields(data: Record<string, unknown>) {
  const { seq: _seq, version: _version, ...rest } = data;
  return rest;
}

async function enforceLimits(tx: Tx, table: SyncTableName, userId: string, next: Row) {
  if (table === 'groups') {
    const [r] = await tx
      .select({ n: count() })
      .from(groups)
      .where(and(eq(groups.ownerId, userId), eq(groups.deleted, false)));
    if ((r?.n ?? 0) >= LIMITS.groupsOwnedPerUser)
      return `Limite de ${LIMITS.groupsOwnedPerUser} grupos por usuário`;
  }
  if (table === 'groupMembers') {
    const [r] = await tx
      .select({ n: count() })
      .from(groupMembers)
      .where(and(eq(groupMembers.groupId, String(next.groupId)), eq(groupMembers.deleted, false)));
    if ((r?.n ?? 0) >= LIMITS.membersPerGroup)
      return `Limite de ${LIMITS.membersPerGroup} membros por grupo`;
  }
  return null;
}

/** A versão do servidor que acompanha uma recusa: só para quem já a receberia pelo pull. */
async function readableRow(tx: Tx, userId: string, table: SyncTableName, row: Row | undefined) {
  return row && (await canRead(tx, userId, table, row)) ? row : null;
}

async function applyOne(
  tx: Tx,
  userId: string,
  deviceId: string,
  m: PushBody['mutations'][number],
  songsBefore: ReadonlySet<string>,
): Promise<MutationResult> {
  const def = SYNC_TABLES[m.table];
  const table = def.table as never as typeof SYNC_TABLES.songs.table;
  const [existing] = (await tx
    .select()
    .from(table)
    .where(eq(table.id, m.rowId))
    .for('update')) as unknown as Row[];

  const now = new Date().toISOString();
  const candidate = {
    ...(existing ?? {}),
    ...stripServerFields(m.data),
    id: m.rowId,
    deleted: m.op === 'delete' ? true : Boolean(m.data.deleted ?? existing?.deleted ?? false),
    updatedAt: now,
    updatedByDevice: deviceId,
    version: existing ? existing.version + 1 : 1,
    seq: null,
  };
  const parsed = def.schema.safeParse(candidate);
  if (!parsed.success) {
    return {
      mid: m.mid,
      status: 'rejected',
      reason: `Dados inválidos: ${parsed.error.issues[0]?.message ?? 'formato'}`,
      row: await readableRow(tx, userId, m.table, existing),
    };
  }
  const next = parsed.data as unknown as Row;
  // quem trouxe a música para o repertório: nunca vale o que o aparelho diz
  if (m.table === 'setlistItems')
    next.addedBy = existing && existing.songId === next.songId ? existing.addedBy : userId;

  // o tom de casa é de cada um: nem o dono do grupo muda o de outra pessoa
  if (m.table === 'groupMembers') {
    if (next.userId !== userId) next.homeTone = existing?.homeTone ?? null;
    if (next.deleted) next.homeTone = null;
  }

  if (!(await canWrite(tx, userId, m.table, existing, next, songsBefore))) {
    return {
      mid: m.mid,
      status: 'rejected',
      reason: 'Sem permissão',
      row: await readableRow(tx, userId, m.table, existing),
    };
  }

  const { seq: _s, ...values } = next as Row & { seq: unknown };

  if (!existing) {
    const limit = await enforceLimits(tx, m.table, userId, next);
    if (limit) return { mid: m.mid, status: 'rejected', reason: limit, row: null };
    const [row] = (await tx
      .insert(table)
      .values(values as never)
      .returning()) as unknown as Row[];
    return { mid: m.mid, status: 'ok', row: row! };
  }

  // conflito: o aparelho editou a partir de uma versão antiga
  if (existing.version !== m.baseVersion) {
    if (m.table === 'trainings') return { mid: m.mid, status: 'conflict', row: existing };
    const contentDiverged =
      m.table === 'songs' &&
      !existing.deleted &&
      !next.deleted &&
      (existing.content !== next.content || existing.score !== next.score);
    if (contentDiverged) {
      const copyId = crypto.randomUUID();
      await tx.insert(table).values({
        ...values,
        id: copyId,
        // a cópia é de quem escreveu, mesmo quando a música é de outra pessoa do grupo
        ownerId: userId,
        version: 1,
        title: `${String(next.title)} (conflito)`.slice(0, 200),
      } as never);
      return { mid: m.mid, status: 'conflict', row: existing, copyId };
    }
    // demais casos: vale a última escrita (esta), sem perder o que não mudou
  }

  const [row] = (await tx
    .update(table)
    .set(values as never)
    .where(eq(table.id, m.rowId))
    .returning()) as unknown as Row[];
  return { mid: m.mid, status: 'ok', row: row! };
}

/** Remove registros de idempotência com mais de 7 dias (de vez em quando, sem custo fixo). */
async function pruneAppliedMutations(db: Db) {
  const limit = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  await db.delete(appliedMutations).where(lt(appliedMutations.createdAt, limit));
}

export async function push(db: Db, userId: string, body: PushBody): Promise<MutationResult[]> {
  if (Math.random() < 0.02) await pruneAppliedMutations(db).catch(() => undefined);
  return db.transaction(async (tx) => {
    // quem tira uma música do repertório e a põe de novo no mesmo lote não pode perdê-la no meio
    const itemSongs = body.mutations.flatMap((m) => {
      const songId = m.table === 'setlistItems' ? Id.safeParse(m.data.songId) : undefined;
      return songId?.success ? [songId.data] : [];
    });
    const songsBefore = await receivedSongs(tx, [...new Set(itemSongs)], userId);
    const results: MutationResult[] = [];
    for (const m of body.mutations) {
      const [done] = await tx
        .select()
        .from(appliedMutations)
        .where(and(eq(appliedMutations.mid, m.mid), eq(appliedMutations.userId, userId)))
        .limit(1);
      if (done) {
        const result = done.result as MutationResult;
        if ((result.status === 'rejected' || m.table === 'trainings') && result.row) {
          // confere de novo: o acesso pode ter acabado, e registros antigos guardavam a linha sem
          // conferir. Do treino, o conteúdo nem é guardado: vem sempre do registro atual
          const { table } = SYNC_TABLES[m.table] as { table: typeof SYNC_TABLES.songs.table };
          const [row] = (await tx
            .select()
            .from(table)
            .where(eq(table.id, m.rowId))) as unknown as Row[];
          results.push({
            ...result,
            row: await readableRow(tx, userId, m.table, row),
          } as MutationResult);
        } else results.push(result);
        continue;
      }
      const result = await applyOne(tx, userId, body.deviceId, m, songsBefore);
      // o treino é grande, muda muito e tem dados de saúde: não fica outra cópia aqui
      const saved =
        m.table === 'trainings' && result.row
          ? { ...result, row: { ...result.row, data: {} } }
          : result;
      await tx.insert(appliedMutations).values({ mid: m.mid, userId, result: saved });
      results.push(result);
    }
    return results;
  });
}
