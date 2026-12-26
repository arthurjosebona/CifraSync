import { expect, test } from '@playwright/test';

const ME = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';
const GROUP = '00000000-0000-4000-8000-000000000003';

test('quem lidera o grupo vê o nome de cada integrante ao lado do papel', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading').first()).toBeVisible();
  // grupo já sincronizado, gravado direto no banco local
  await page.evaluate(
    async ({ me, other, group }) => {
      const open = indexedDB.open('cifrasync');
      const idb = await new Promise<IDBDatabase>((ok, fail) => {
        open.onsuccess = () => ok(open.result);
        open.onerror = () => fail(open.error);
      });
      const sync = { version: 1, seq: 1, deleted: false, updatedAt: '', updatedByDevice: '' };
      const tx = idb.transaction(['meta', 'groups', 'groupMembers', 'profiles'], 'readwrite');
      tx.objectStore('meta').put({ key: 'userId', value: me });
      tx.objectStore('groups').put({ ...sync, id: group, ownerId: me, name: 'Banda' });
      const member = { ...sync, groupId: group, status: 'active' };
      tx.objectStore('groupMembers').put({ ...member, id: 'm1', userId: me, role: 'owner' });
      tx.objectStore('groupMembers').put({ ...member, id: 'm2', userId: other, role: 'editor' });
      tx.objectStore('profiles').put({ id: me, username: 'lider', name: 'Líder' });
      tx.objectStore('profiles').put({ id: other, username: 'integrante', name: 'Integrante' });
      await new Promise<void>((ok, fail) => {
        tx.oncomplete = () => ok();
        tx.onerror = () => fail(tx.error);
      });
      idb.close();
    },
    { me: ME, other: OTHER, group: GROUP },
  );

  for (const width of [900, 360]) {
    await page.setViewportSize({ width, height: 640 });
    await page.goto(`/grupos/${GROUP}`);
    const row = page.getByRole('listitem').filter({ hasText: '@integrante' });
    await expect(row.getByLabel('Papel de integrante')).toHaveValue('editor');
    // o texto existe mesmo espremido: o que importa é caber inteiro na tela
    for (const text of ['Integrante', '@integrante']) {
      const fits = await row
        .getByText(text, { exact: true })
        .evaluate((el) => el.clientWidth > 0 && el.scrollWidth <= el.clientWidth);
      expect(fits, `${text} em ${width}px`).toBe(true);
    }
  }
});

test('num repertório aberto, o membro edita a música do colega; fechado, só vê', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading').first()).toBeVisible();
  const setup = (openEdit: boolean) =>
    page.evaluate(
      async ({ me, other, group, openEdit }) => {
        const open = indexedDB.open('cifrasync');
        const idb = await new Promise<IDBDatabase>((ok, fail) => {
          open.onsuccess = () => ok(open.result);
          open.onerror = () => fail(open.error);
        });
        const sync = { version: 1, seq: 1, deleted: false, updatedAt: '', updatedByDevice: '' };
        const tables = ['meta', 'groups', 'groupMembers', 'profiles', 'songs', 'setlists'];
        const tx = idb.transaction([...tables, 'setlistItems', 'groupSetlists'], 'readwrite');
        const put = (table: string, row: object) => tx.objectStore(table).put(row);
        put('meta', { key: 'userId', value: me });
        put('groups', { ...sync, id: group, ownerId: other, name: 'Banda' });
        const member = { ...sync, groupId: group, status: 'active' };
        put('groupMembers', { ...member, id: 'm1', userId: me, role: 'member' });
        put('groupMembers', { ...member, id: 'm2', userId: other, role: 'owner' });
        put('profiles', { id: other, username: 'joao', name: 'João' });
        put('songs', {
          ...sync,
          id: 's1',
          ownerId: other,
          title: 'Do João',
          artist: '',
          key: 'G',
          capo: 0,
          transpose: 0,
          style: '',
          bpm: 90,
          durationSec: null,
          scrollSpeed: null,
          content: '',
          score: JSON.stringify({
            format: 'cifrasync-score',
            version: 1,
            title: 'Do João',
            artist: '',
            key: 'G',
            time: '4/4',
            bpm: 90,
            parts: [{ id: 'melodia', name: 'Melodia', clef: 'treble', instrument: 'piano' }],
            measures: [{ notes: { melodia: 'G4/1' } }],
          }),
          chordPrefs: {},
          notes: '',
        });
        put('setlists', {
          ...sync,
          id: 'r1',
          ownerId: other,
          name: 'Domingo',
          eventDate: null,
          notes: '',
        });
        put('setlistItems', {
          ...sync,
          id: 'i1',
          setlistId: 'r1',
          kind: 'song',
          songId: 's1',
          label: null,
          position: 'a0',
          transpose: null,
          note: '',
          addedBy: other,
        });
        put('groupSetlists', {
          ...sync,
          id: 'gs',
          groupId: group,
          setlistId: 'r1',
          addedBy: other,
          openEdit,
        });
        await new Promise<void>((ok, fail) => {
          tx.oncomplete = () => ok();
          tx.onerror = () => fail(tx.error);
        });
        idb.close();
      },
      { me: ME, other: OTHER, group: GROUP, openEdit },
    );

  await setup(false);
  await page.goto('/musicas/s1');
  await expect(page.getByRole('button', { name: 'Copiar para minha biblioteca' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Editar partitura' })).toHaveCount(0);
  await page.goto('/partitura/s1/editar');
  await expect(page.getByText('Só quem criou esta música')).toBeVisible();

  await setup(true);
  await page.goto('/musicas/s1');
  await expect(page.getByText('o que você mudar aqui muda para todos')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Excluir' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Editar partitura' }).click();
  await expect(page.locator('.score-sheet svg')).toBeVisible();
  await page.keyboard.press('k');
  await page.keyboard.type('Em');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await page.waitForURL(/\/partitura\/s1$/);
  await expect(page.locator('.score-sheet').getByText('Em', { exact: true })).toBeVisible();
  // o som também: é a mesma música para todos
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await expect(page.getByRole('button', { name: /^Som de Melodia/ })).toBeVisible();
});
