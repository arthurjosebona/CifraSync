/**
 * Simulação do dia de uso real (uma missa): líder do ministério de música, músicos com um
 * ou dois aparelhos cada, a API real sobre PGlite e a rede que cai e volta.
 *
 * Roteiro:
 *   1. Na semana: o líder cadastra as músicas, monta o repertório com momentos da missa e o
 *      tom de cada uma, cria o grupo, convida e compartilha. Os músicos aceitam e sincronizam.
 *   2. Na igreja, sem internet: cada aparelho tem tudo para tocar (músicas, ordem e tons).
 *   3. Mudança de última hora: o líder troca a ordem e o tom; um editor anota offline.
 *   4. A rede volta: todos os aparelhos convergem para o mesmo repertório, sem perder nada.
 *   5. Casos de borda: resposta perdida na rede, biblioteca grande num aparelho novo.
 */
import 'fake-indexeddb/auto';

import {
  acceptInvite,
  addSetlistItem,
  adoptLocalData,
  CifraDB,
  createGroup,
  getSong,
  inviteMember,
  listSetlistItems,
  listSongs,
  moveSetlistItem,
  saveSetlist,
  saveSong,
  shareSetlist,
  SyncEngine,
  updateSetlistItem,
  uuidv7,
  type Transport,
} from '@cifrasync/sync';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createTestApi, type TestApi } from './test-utils.js';

let api: TestApi;
beforeAll(async () => {
  api = await createTestApi();
}, 60_000);
afterAll(async () => {
  await api?.close();
});

type Account = { token: string; userId: string; username: string };

/** Aparelho com chave de rede: `online = false` simula a igreja sem Wi-Fi. */
async function device(acc: Account) {
  const net = { online: true, loseNextPushResponse: false };
  const transport: Transport = {
    async push(body) {
      if (!net.online) throw new TypeError('Failed to fetch');
      const r = await api.call('/sync/push', { token: acc.token, body });
      if (r.status !== 200) throw new Error(`push ${r.status}`);
      if (net.loseNextPushResponse) {
        // o servidor gravou, mas a resposta se perdeu no caminho (4G oscilando)
        net.loseNextPushResponse = false;
        throw new TypeError('network connection was lost');
      }
      return r.json;
    },
    async pull(cursors) {
      if (!net.online) throw new TypeError('Failed to fetch');
      const r = await api.call(
        `/sync/pull?cursors=${encodeURIComponent(JSON.stringify(cursors))}`,
        { token: acc.token },
      );
      if (r.status !== 200) throw new Error(`pull ${r.status}`);
      return r.json;
    },
  };
  const db = new CifraDB(`missa-${acc.username}-${uuidv7()}`);
  await adoptLocalData(db, acc.userId);
  const engine = new SyncEngine(db, transport);
  return { db, engine, net, acc };
}
type Device = Awaited<ReturnType<typeof device>>;

async function signUp(username: string): Promise<Account> {
  return { ...(await api.signUp(username)), username };
}

/** O que o músico vê no palco: ordem, títulos, tons e momentos. */
async function stageView(d: Device, setlistId: string) {
  const items = await listSetlistItems(d.db, setlistId);
  return Promise.all(
    items.map(async (it) =>
      it.kind === 'moment'
        ? `— ${it.label} —`
        : `${(await getSong(d.db, it.songId!))?.title ?? '??? MÚSICA FALTANDO'} [${it.transpose ?? 0}]${it.note ? ` (${it.note})` : ''}`,
    ),
  );
}

async function syncAll(devices: Device[], rounds = 2) {
  for (let i = 0; i < rounds; i++) for (const d of devices) await d.engine.sync();
}

const MISSA = [
  { moment: 'Entrada' },
  {
    title: 'Hino de Entrada',
    key: 'D',
    content: 'D        A\nVinde todos ao altar\nG        A    D\nCom alegria a cantar',
  },
  {
    title: 'Senhor, tende piedade',
    key: 'Em',
    content: 'Em    C     D\nSenhor, tende piedade de nós',
  },
  { title: 'Glória', key: 'G', content: '[Refrão]\nG     D     Em\nGlória a Deus nas alturas' },
  { moment: 'Liturgia da Palavra' },
  { title: 'Salmo Responsorial', key: 'C', content: 'C          G\nO Senhor é o meu pastor' },
  { title: 'Aclamação', key: 'A', content: 'A    D    E\nAleluia, aleluia' },
  { moment: 'Liturgia Eucarística' },
  { title: 'Ofertório', key: 'F', content: 'F       C/E     Dm\nSobe a nós, Senhor' },
  { title: 'Santo', key: 'G', content: 'G       C      D\nSanto, santo, santo' },
  { title: 'Cordeiro', key: 'Am', content: 'Am     F      G\nCordeiro de Deus' },
  { title: 'Comunhão', key: 'D', content: 'D    Bm    G    A\nProvai e vede' },
  { moment: 'Final' },
  { title: 'Canto Final', key: 'E', content: 'E     B     C#m\nMaria, mãe de Jesus' },
] as const;

describe('dia de missa', () => {
  let lider: Device;
  let liderTablet: Device;
  let violao: Device; // editor
  let teclado: Device; // membro
  let tecladoCelular: Device;
  let setlistId: string;
  let all: Device[];

  it('1. na semana: líder prepara tudo e a equipe recebe', async () => {
    const accL = await signUp('lider.ministerio');
    const accV = await signUp('violao.joao');
    const accT = await signUp('teclado.ana');
    lider = await device(accL);
    liderTablet = await device(accL);
    violao = await device(accV);
    teclado = await device(accT);
    tecladoCelular = await device(accT);
    all = [lider, liderTablet, violao, teclado, tecladoCelular];

    const setlist = await saveSetlist(lider.db, {
      name: 'Missa do 2º Domingo do Advento',
      eventDate: '2026-12-07',
    });
    setlistId = setlist.id;
    for (const entry of MISSA) {
      if ('moment' in entry) {
        await addSetlistItem(lider.db, setlistId, { kind: 'moment', label: entry.moment });
      } else {
        const s = await saveSong(lider.db, {
          title: entry.title,
          key: entry.key,
          content: entry.content,
        });
        await addSetlistItem(lider.db, setlistId, { kind: 'song', songId: s.id });
      }
    }
    const group = await createGroup(lider.db, 'Ministério de Música');
    await inviteMember(
      lider.db,
      group.id,
      { id: accV.userId, username: accV.username, name: accV.username },
      'editor',
    );
    await inviteMember(
      lider.db,
      group.id,
      { id: accT.userId, username: accT.username, name: accT.username },
      'member',
    );
    await shareSetlist(lider.db, group.id, setlistId);
    await lider.engine.sync();
    expect(lider.engine.getState()).toMatchObject({ status: 'idle', pending: 0 });

    // convidados veem o convite e aceitam
    for (const d of [violao, teclado]) {
      await d.engine.sync();
      const invite = await d.db.groupMembers.where('userId').equals(d.acc.userId).first();
      expect(invite?.status).toBe('pending');
      await acceptInvite(d.db, invite!.id);
      await d.engine.sync();
    }
    await syncAll(all);

    const expected = await stageView(lider, setlistId);
    expect(expected).toHaveLength(MISSA.length);
    for (const d of all) {
      expect(await stageView(d, setlistId), d.acc.username).toEqual(expected);
      expect(d.engine.getState().status).toBe('idle');
    }
  });

  it('2. na igreja sem internet: cada aparelho tem tudo para tocar', async () => {
    for (const d of all) d.net.online = false;
    for (const d of all) {
      await d.engine.sync();
      expect(d.engine.getState().status).toBe('offline');
      const view = await stageView(d, setlistId);
      expect(view.join('\n')).not.toContain('MÚSICA FALTANDO');
      const items = await listSetlistItems(d.db, setlistId);
      for (const it of items.filter((i) => i.kind === 'song')) {
        const s = await getSong(d.db, it.songId!);
        expect(s?.content.length, `${d.acc.username}: ${s?.title}`).toBeGreaterThan(0);
      }
    }
  });

  it('3. mudança de última hora (offline) e 4. convergência quando a rede volta', async () => {
    // líder (no celular, ainda sem rede): Santo vai para antes do Ofertório e Comunhão sobe 2 tons
    const items = await listSetlistItems(lider.db, setlistId);
    const titleOf = async (i: (typeof items)[number]) =>
      i.songId ? (await getSong(lider.db, i.songId))?.title : i.label;
    const titles = await Promise.all(items.map(titleOf));
    const santo = items[titles.indexOf('Santo')]!;
    const comunhao = items[titles.indexOf('Comunhão')]!;
    await moveSetlistItem(lider.db, santo.id, titles.indexOf('Ofertório'));
    await updateSetlistItem(lider.db, comunhao.id, { transpose: 2 });

    // violão (editor), também offline: anota no Glória
    const gloria = items[titles.indexOf('Glória')]!;
    await updateSetlistItem(violao.db, gloria.id, { note: 'Só refrão na 2ª vez' });

    // offline, cada um vê a própria mudança
    expect((await stageView(lider, setlistId)).join('|')).toContain('Comunhão [2]');
    expect((await stageView(violao, setlistId)).join('|')).toContain('(Só refrão na 2ª vez)');

    // a rede volta (cada aparelho num momento)
    for (const d of all) d.net.online = true;
    await syncAll(all, 3);

    const final = await stageView(lider, setlistId);
    expect(final.indexOf('Santo [0]')).toBeLessThan(final.indexOf('Ofertório [0]'));
    expect(final).toContain('Comunhão [2]');
    expect(final).toContain('Glória [0] (Só refrão na 2ª vez)');
    for (const d of all) {
      expect(await stageView(d, setlistId), d.acc.username).toEqual(final);
      expect(d.engine.getState()).toMatchObject({ status: 'idle', pending: 0 });
    }
  });

  it('membro sem papel de editor que mexe offline não estraga o repertório de ninguém', async () => {
    const items = await listSetlistItems(teclado.db, setlistId);
    const before = await stageView(lider, setlistId);
    await moveSetlistItem(teclado.db, items.at(-1)!.id, 0);
    await teclado.engine.sync(); // servidor recusa: aparelho volta ao estado oficial
    await syncAll(all);
    for (const d of all) expect(await stageView(d, setlistId)).toEqual(before);
    expect(await teclado.db.outbox.count()).toBe(0);
  });

  it('resposta perdida na rede: o reenvio não duplica nada', async () => {
    liderTablet.net.loseNextPushResponse = true;
    const s = await saveSong(liderTablet.db, { title: 'Canto de Ação de Graças', key: 'G' });
    await liderTablet.engine.sync();
    expect(liderTablet.engine.getState().status).toBe('offline');
    await liderTablet.engine.sync();
    expect(liderTablet.engine.getState()).toMatchObject({ status: 'idle', pending: 0 });
    await lider.engine.sync();
    const titles = (await listSongs(lider.db)).map((x) => x.title);
    expect(titles.filter((t) => t === 'Canto de Ação de Graças')).toHaveLength(1);
    expect((await liderTablet.db.songs.get(s.id))?.version).toBe(1);
  });

  it('músico troca de celular no dia: aparelho novo baixa tudo em seguida', async () => {
    const novo = await device(teclado.acc);
    await novo.engine.sync();
    expect(await stageView(novo, setlistId)).toEqual(await stageView(lider, setlistId));
  });
});

describe('volume', () => {
  it(
    'biblioteca de 1200 músicas chega inteira num aparelho novo (várias páginas)',
    { timeout: 180_000 },
    async () => {
      const acc = await signUp('biblioteca.grande');
      const a = await device(acc);
      const content = MISSA.filter((m) => 'content' in m)
        .map((m) => ('content' in m ? m.content : ''))
        .join('\n\n');
      for (let i = 0; i < 1200; i++)
        await saveSong(a.db, { title: `Canto ${String(i).padStart(4, '0')}`, content });
      const t0 = Date.now();
      await a.engine.sync();
      const pushMs = Date.now() - t0;
      expect(a.engine.getState()).toMatchObject({ status: 'idle', pending: 0 });

      const b = await device(acc);
      const t1 = Date.now();
      await b.engine.sync();
      const pullMs = Date.now() - t1;
      expect(await b.db.songs.count()).toBe(1200);
      const cursors = (await b.db.meta.get('cursors'))?.value as Record<string, number>;
      expect(cursors.me).toBeGreaterThan(0);
      console.info(`1200 músicas: envio ${pushMs} ms, download num aparelho novo ${pullMs} ms`);
    },
  );

  it('cifra no tamanho máximo (100 mil caracteres) sincroniza', async () => {
    const acc = await signUp('cifra.enorme');
    const a = await device(acc);
    const b = await device(acc);
    const big = 'G   D   Em   C\nlinha de letra para encher a cifra\n'
      .repeat(3000)
      .slice(0, 100_000);
    const s = await saveSong(a.db, { title: 'Gigante', content: big });
    await a.engine.sync();
    await b.engine.sync();
    expect((await getSong(b.db, s.id))?.content).toBe(big);
  });
});
