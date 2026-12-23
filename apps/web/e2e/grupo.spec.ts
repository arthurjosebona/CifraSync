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
