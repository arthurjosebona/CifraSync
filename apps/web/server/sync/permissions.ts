/**
 * Regras de permissão, sempre aplicadas no servidor (SPEC §4).
 *
 * | Ação                                   | Quem pode                                         |
 * |----------------------------------------|---------------------------------------------------|
 * | Música                                 | Dono; em repertório aberto, membros do grupo      |
 * | Apagar música                          | Só o dono                                         |
 * | Sincronia do playback                  | Dono da música + membros de grupo que a tem       |
 * | Ritmo da música (do grupo)             | Dono da música + membros de grupo que a tem       |
 * | Ritmo da música (individual)           | Só a própria pessoa                               |
 * | Mix pronto de ritmo                    | Quem criou; o do grupo, qualquer membro           |
 * | Repertório e itens                     | Dono do repertório + editores de grupo que o têm; |
 * |                                        | se aberto, todos os membros do grupo              |
 * | Pôr uma música num repertório          | Quem edita o repertório e já recebe a música      |
 * | Abrir ou fechar repertório             | Só quem o compartilhou                            |
 * | Configurações                          | Só o próprio usuário                              |
 * | Treino de canto                        | Só a própria pessoa                               |
 * | Grupo (nome)                           | Dono do grupo                                     |
 * | Membros e papéis                       | Dono do grupo (o membro pode sair / aceitar)      |
 * | Voltar ao grupo                        | Só com novo convite do dono, aceito pelo membro   |
 * | Compartilhar repertório no grupo       | Dono/editor que é dono do repertório              |
 * | Remover repertório do grupo            | Quem adicionou ou o dono do grupo                 |
 */
import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import type { Db } from '../db/client.js';
import {
  groupMembers,
  groups,
  groupSetlists,
  setlistItems,
  setlists,
  songs,
} from '../db/schema.js';
import type { Row, SyncTableName } from './tables.js';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0] | Db;

export async function activeMembership(tx: Tx, groupId: string, userId: string) {
  const [m] = await tx
    .select()
    .from(groupMembers)
    .where(
      and(
        eq(groupMembers.groupId, groupId),
        eq(groupMembers.userId, userId),
        eq(groupMembers.deleted, false),
      ),
    )
    .limit(1);
  return m && m.status === 'active' ? m : undefined;
}

/**
 * O usuário pode editar o repertório? Dono, ou editor/dono de um grupo que o compartilha; se o
 * repertório estiver aberto, qualquer membro ativo.
 */
export async function canEditSetlist(tx: Tx, setlistId: string, userId: string): Promise<boolean> {
  const [s] = await tx.select().from(setlists).where(eq(setlists.id, setlistId)).limit(1);
  if (!s) return false;
  if (s.ownerId === userId) return true;
  const shared = await tx
    .select({ role: groupMembers.role, open: groupSetlists.openEdit })
    .from(groupSetlists)
    .innerJoin(groupMembers, eq(groupMembers.groupId, groupSetlists.groupId))
    .where(
      and(
        eq(groupSetlists.setlistId, setlistId),
        eq(groupSetlists.deleted, false),
        eq(groupMembers.userId, userId),
        eq(groupMembers.status, 'active'),
        eq(groupMembers.deleted, false),
      ),
    );
  return shared.some((r) => r.open || r.role === 'editor' || r.role === 'owner');
}

/**
 * O usuário pode editar esta música de outra pessoa? Só se ela estiver num repertório aberto de um
 * grupo em que os dois estão, posta lá pelo próprio dono. Sem essa última regra, bastaria alguém
 * pôr a música alheia num repertório aberto seu para poder mexer nela.
 */
export async function canEditSharedSong(
  tx: Tx,
  song: { id: string; ownerId: string },
  userId: string,
): Promise<boolean> {
  const owner = alias(groupMembers, 'dono');
  const [open] = await tx
    .select({ id: groupSetlists.id })
    .from(setlistItems)
    .innerJoin(setlists, eq(setlists.id, setlistItems.setlistId))
    .innerJoin(groupSetlists, eq(groupSetlists.setlistId, setlists.id))
    .innerJoin(groups, eq(groups.id, groupSetlists.groupId))
    .innerJoin(groupMembers, eq(groupMembers.groupId, groups.id))
    .innerJoin(owner, eq(owner.groupId, groups.id))
    .where(
      and(
        eq(setlistItems.songId, song.id),
        eq(setlistItems.deleted, false),
        or(
          eq(setlistItems.addedBy, song.ownerId),
          // itens antigos, sem registro de quem pôs: vale o dono do repertório
          and(isNull(setlistItems.addedBy), eq(setlists.ownerId, song.ownerId)),
        ),
        eq(setlists.deleted, false),
        eq(groupSetlists.deleted, false),
        eq(groupSetlists.openEdit, true),
        eq(groups.deleted, false),
        eq(groupMembers.userId, userId),
        eq(groupMembers.status, 'active'),
        eq(groupMembers.deleted, false),
        eq(owner.userId, song.ownerId),
        eq(owner.status, 'active'),
        eq(owner.deleted, false),
      ),
    )
    .limit(1);
  return !!open;
}

/** O usuário tem a música? Dono, ou membro ativo (de qualquer papel) de um grupo que a compartilha. */
export async function hasSong(tx: Tx, songId: string, userId: string): Promise<boolean> {
  const [song] = await tx
    .select({ ownerId: songs.ownerId, deleted: songs.deleted })
    .from(songs)
    .where(eq(songs.id, songId))
    .limit(1);
  if (!song || song.deleted) return false;
  if (song.ownerId === userId) return true;
  const [shared] = await tx
    .select({ id: groupMembers.id })
    .from(setlistItems)
    .innerJoin(setlists, eq(setlists.id, setlistItems.setlistId))
    .innerJoin(groupSetlists, eq(groupSetlists.setlistId, setlistItems.setlistId))
    .innerJoin(groups, eq(groups.id, groupSetlists.groupId))
    .innerJoin(groupMembers, eq(groupMembers.groupId, groupSetlists.groupId))
    .where(
      and(
        eq(setlistItems.songId, songId),
        eq(setlistItems.deleted, false),
        eq(setlists.deleted, false),
        eq(groupSetlists.deleted, false),
        eq(groups.deleted, false),
        eq(groupMembers.userId, userId),
        eq(groupMembers.status, 'active'),
        eq(groupMembers.deleted, false),
      ),
    )
    .limit(1);
  return !!shared;
}

/** Repertório que chega à pessoa pelo pull: o próprio, ou o compartilhado num grupo dela. */
async function receivesSetlist(tx: Tx, setlistId: string, userId: string): Promise<boolean> {
  const [own] = await tx
    .select({ id: setlists.id })
    .from(setlists)
    .where(and(eq(setlists.id, setlistId), eq(setlists.ownerId, userId)))
    .limit(1);
  if (own) return true;
  const [shared] = await tx
    .select({ id: groupSetlists.id })
    .from(groupSetlists)
    .innerJoin(groupMembers, eq(groupMembers.groupId, groupSetlists.groupId))
    .where(
      and(
        eq(groupSetlists.setlistId, setlistId),
        eq(groupSetlists.deleted, false),
        eq(groupMembers.userId, userId),
        eq(groupMembers.status, 'active'),
        eq(groupMembers.deleted, false),
      ),
    )
    .limit(1);
  return !!shared;
}

/**
 * Destas músicas, quais chegam à pessoa pelo pull? Diferente de `hasSong`, vale também para a já
 * excluída: o aparelho precisa receber a exclusão.
 */
export async function receivedSongs(
  tx: Tx,
  songIds: string[],
  userId: string,
): Promise<Set<string>> {
  if (!songIds.length) return new Set();
  const own = await tx
    .select({ id: songs.id })
    .from(songs)
    .where(and(inArray(songs.id, songIds), eq(songs.ownerId, userId)));
  const shared = await tx
    .selectDistinct({ id: songs.id })
    .from(setlistItems)
    .innerJoin(songs, eq(songs.id, setlistItems.songId))
    .innerJoin(groupSetlists, eq(groupSetlists.setlistId, setlistItems.setlistId))
    .innerJoin(groupMembers, eq(groupMembers.groupId, groupSetlists.groupId))
    .where(
      and(
        inArray(setlistItems.songId, songIds),
        eq(setlistItems.deleted, false),
        eq(groupSetlists.deleted, false),
        eq(groupMembers.userId, userId),
        eq(groupMembers.status, 'active'),
        eq(groupMembers.deleted, false),
      ),
    );
  return new Set([...own, ...shared].map((s) => s.id));
}

async function receivesSong(tx: Tx, songId: string, userId: string): Promise<boolean> {
  return (await receivedSongs(tx, [songId], userId)).has(songId);
}

/**
 * Pode receber este registro? São as mesmas regras do pull (`pull.ts`): mudou lá, muda aqui. Decide
 * o que volta numa mutação recusada, para a recusa não entregar o registro de outra pessoa.
 */
export async function canRead(
  tx: Tx,
  userId: string,
  table: SyncTableName,
  row: Row,
): Promise<boolean> {
  switch (table) {
    case 'songs':
      return receivesSong(tx, row.id, userId);

    case 'songSyncs':
      return receivesSong(tx, String(row.songId), userId);

    case 'songRhythms':
      if (row.scope === 'group') return receivesSong(tx, String(row.songId), userId);
      return row.userId === userId;

    case 'rhythmMixes':
      if (row.userId === userId) return true;
      return !!row.groupId && !!(await activeMembership(tx, String(row.groupId), userId));

    case 'trainings':
    case 'userSettings':
      return row.userId === userId;

    case 'setlists':
      return receivesSetlist(tx, row.id, userId);

    case 'setlistItems':
      return receivesSetlist(tx, String(row.setlistId), userId);

    case 'groups': {
      // o dono pode ainda não ter enviado a própria participação
      if (row.ownerId === userId) return true;
      // o convidado também vê o grupo, para aceitar ou recusar
      const [m] = await tx
        .select({ id: groupMembers.id })
        .from(groupMembers)
        .where(
          and(
            eq(groupMembers.groupId, row.id),
            eq(groupMembers.userId, userId),
            eq(groupMembers.deleted, false),
          ),
        )
        .limit(1);
      return !!m;
    }

    case 'groupMembers':
      // o próprio convite, ou qualquer participação num grupo em que está
      if (row.userId === userId && !row.deleted) return true;
      return !!(await activeMembership(tx, String(row.groupId), userId));

    case 'groupSetlists':
      return !!(await activeMembership(tx, String(row.groupId), userId));
  }
}

/**
 * Pode gravar `next` (estado novo) sobre `existing` (estado atual no servidor, se houver)?
 * `songsBefore`: das músicas citadas no lote, as que a pessoa já recebia antes dele.
 */
export async function canWrite(
  tx: Tx,
  userId: string,
  table: SyncTableName,
  existing: Row | undefined,
  next: Row,
  songsBefore?: ReadonlySet<string>,
): Promise<boolean> {
  switch (table) {
    case 'songs':
      if (!existing || existing.ownerId === userId) return next.ownerId === userId;
      // de outra pessoa: edita, mas não apaga, não ressuscita e não toma para si
      return (
        next.ownerId === existing.ownerId &&
        !next.deleted &&
        !existing.deleted &&
        (await canEditSharedSong(
          tx,
          { id: existing.id, ownerId: String(existing.ownerId) },
          userId,
        ))
      );

    case 'songSyncs':
      // uma por música: o id é o dela. Não se apaga, só se troca por outra
      return (
        next.id === next.songId &&
        next.userId === userId &&
        !next.deleted &&
        (await hasSong(tx, String(next.songId), userId))
      );

    case 'songRhythms':
      if (next.userId !== userId) return false;
      if (existing && (existing.scope !== next.scope || existing.songId !== next.songId))
        return false;
      if (next.scope === 'group') {
        // um por música, com o id dela, como a sincronia
        if (next.id !== next.songId) return false;
      } else if (next.id === next.songId || (existing && existing.userId !== userId)) return false;
      return hasSong(tx, String(next.songId), userId);

    case 'rhythmMixes': {
      // o autor não muda, e o mix não troca de grupo
      if (next.userId !== (existing?.userId ?? userId)) return false;
      if (existing && existing.groupId !== next.groupId) return false;
      if (next.groupId) return !!(await activeMembership(tx, String(next.groupId), userId));
      return next.userId === userId;
    }

    case 'userSettings':
      return next.userId === userId && (!existing || existing.userId === userId);

    case 'trainings':
      // o perfil é um por conta: tem o id dela, para dois aparelhos não criarem dois
      return (
        next.userId === userId &&
        (!existing || (existing.userId === userId && existing.kind === next.kind)) &&
        (next.kind === 'perfil') === (next.id === userId)
      );

    case 'setlists':
      if (!existing) return next.ownerId === userId;
      if (next.ownerId !== existing.ownerId) return false;
      if (existing.ownerId === userId) return true;
      // editores do grupo editam itens e dados do repertório, mas não podem apagá-lo
      return !next.deleted && (await canEditSetlist(tx, existing.id, userId));

    case 'setlistItems': {
      if (existing && existing.setlistId !== next.setlistId) return false;
      if (!(await canEditSetlist(tx, String(next.setlistId), userId))) return false;
      // o item entrega a música a todo o grupo: só a põe quem já a recebe. Vale pelo `songId`, e não
      // pelo `kind`, porque é ele que o pull segue. Recuperar um item excluído é pô-la de novo; já
      // editar o que está lá não depende dela, que pode ter deixado de chegar a quem edita
      if (!next.songId || next.deleted) return true;
      if (existing && !existing.deleted && existing.songId === next.songId) return true;
      const songId = String(next.songId);
      return !!songsBefore?.has(songId) || receivesSong(tx, songId, userId);
    }

    case 'groups':
      if (!existing) return next.ownerId === userId;
      return existing.ownerId === userId && next.ownerId === userId;

    case 'groupMembers': {
      const [g] = await tx
        .select()
        .from(groups)
        .where(eq(groups.id, String(next.groupId)))
        .limit(1);
      if (!g || g.deleted) return false;
      const isOwner = g.ownerId === userId;
      if (existing && (existing.groupId !== next.groupId || existing.userId !== next.userId))
        return false;
      if (isOwner) {
        // o dono não muda o próprio papel nem sai sem transferir o grupo
        if (next.userId === userId) return next.role === 'owner' && !next.deleted;
        // quem saiu só volta por um convite novo, que ainda vai aceitar: uma troca de papel feita
        // antes de o aparelho do dono saber da saída não pode trazer a pessoa de volta
        if (existing?.deleted && !next.deleted && next.status !== 'pending') return false;
        return next.role !== 'owner';
      }
      // o próprio membro pode aceitar o convite (pending → active) ou sair (deleted)
      if (!existing || existing.userId !== userId || next.userId !== userId) return false;
      // quem saiu ou foi removido não se reativa
      if (existing.deleted && !next.deleted) return false;
      const sameRole = next.role === existing.role;
      const accepting = existing.status === 'pending' && next.status === 'active';
      const leaving = next.deleted === true;
      return sameRole && (accepting || leaving || next.status === existing.status);
    }

    case 'groupSetlists': {
      const groupId = String(next.groupId);
      const [g] = await tx.select().from(groups).where(eq(groups.id, groupId)).limit(1);
      if (!g || g.deleted) return false;
      if (!existing) {
        const m = await activeMembership(tx, groupId, userId);
        if (!m || (m.role !== 'owner' && m.role !== 'editor')) return false;
        if (next.addedBy !== userId) return false;
        const [s] = await tx
          .select()
          .from(setlists)
          .where(eq(setlists.id, String(next.setlistId)))
          .limit(1);
        return !!s && s.ownerId === userId;
      }
      // remover: quem adicionou ou o dono do grupo
      if (existing.setlistId !== next.setlistId || existing.groupId !== next.groupId) return false;
      if (existing.addedBy !== next.addedBy) return false;
      if (existing.addedBy === userId) return true;
      // o dono do grupo só tira: compartilhar de novo ou abrir é decisão de quem compartilhou
      return g.ownerId === userId && next.deleted && next.openEdit === existing.openEdit;
    }
  }
}
