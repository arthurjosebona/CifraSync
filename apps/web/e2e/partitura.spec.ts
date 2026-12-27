import { expect, test, type Page } from '@playwright/test';

/** Dois compassos de 4/4 repetidos: 4 compassos tocados, 1 s cada a 240 BPM. */
const SCORE = {
  format: 'cifrasync-score',
  version: 1,
  title: 'Partitura de teste',
  artist: 'Teste',
  key: 'G',
  time: '4/4',
  bpm: 240,
  parts: [
    { id: 'melodia', name: 'Melodia', clef: 'treble', instrument: 'piano' },
    { id: 'baixo', name: 'Baixo', clef: 'bass', instrument: 'piano' },
  ],
  measures: [
    {
      section: 'Estrofe',
      chords: 'G@1 D/F#@3',
      notes: { melodia: 'G4/4 A4/8 B4/8 3{C5/8 B4/8 A4/8} G4/4~', baixo: 'G2/2 F#2/2' },
      lyrics: { melodia: 'Can- tar é bom _ _ sim' },
    },
    { repeatEnd: true, notes: { melodia: 'G4/2 R/2', baixo: 'G2+D3/1' } },
  ],
};

/** Áudio WAV mudo, com a duração pedida. */
function silentWav(seconds: number): Buffer {
  const rate = 8000;
  const data = Buffer.alloc(rate * seconds, 128);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate, 28);
  head.writeUInt16LE(1, 32);
  head.writeUInt16LE(8, 34);
  head.write('data', 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

async function importScore(page: Page, score: object = SCORE): Promise<string> {
  await page.goto('/importar');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Escolher arquivos' }).click();
  await (
    await chooser
  ).setFiles({
    name: 'teste.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(score)),
  });
  await page.waitForURL(/\/musicas\/[0-9a-f-]+$/);
  return page.url().split('/').pop()!;
}

const bar = (page: Page, n: string) => page.locator('footer').getByText(n);

test('importa, desenha e toca seguindo o BPM e a repetição', async ({ page }) => {
  await importScore(page);
  await page.getByRole('button', { name: 'Tocar', exact: true }).click();
  await expect(page.locator('.score-sheet .vf-stavenote')).toHaveCount(12);
  await expect(page.locator('.score-sheet').getByText('D/F#')).toBeVisible();
  await expect(bar(page, '1/4')).toBeVisible();

  // sem contagem: a 240 BPM os 4 compassos levam 4 s
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await page.getByLabel('Contar um compasso antes de começar').uncheck();
  await page.getByRole('button', { name: 'Tocar', exact: true }).click();
  const started = Date.now();
  await expect(bar(page, '4/4')).toBeVisible({ timeout: 8000 });
  const elapsed = Date.now() - started;
  expect(elapsed).toBeGreaterThan(2300);
  expect(elapsed).toBeLessThan(4500);
  // no fim, volta ao começo e para
  await expect(page.getByRole('button', { name: 'Tocar', exact: true })).toBeVisible({
    timeout: 5000,
  });
  await expect(bar(page, '1/4')).toBeVisible();
});

async function openWithAudio(page: Page) {
  await importScore(page);
  await page.getByRole('button', { name: 'Tocar', exact: true }).click();
  await page.getByRole('button', { name: 'Playback' }).click();
  await addAudio(page);
}

async function addAudio(page: Page) {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Escolher áudio' }).click();
  await (
    await chooser
  ).setFiles({ name: 'base.wav', mimeType: 'audio/wav', buffer: silentWav(12) });
  await expect(page.getByText('Tocar com “base.wav”')).toBeVisible();
}

test('sincroniza pelo BPM e pelo começo informados', async ({ page }) => {
  await openWithAudio(page);
  await page.getByRole('button', { name: 'Informar BPM e começo' }).click();
  await expect(page.getByLabel('BPM da gravação')).toHaveValue('240');
  await expect(page.getByRole('button', { name: 'Salvar' })).toBeDisabled();
  await page.getByLabel('BPM da gravação').fill('120');
  await page.getByLabel(/Compasso 1 começa em/).fill('2,5');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Gravação em 120 BPM fixos · compasso 1 em 2,500 s.')).toBeVisible();
  // o ajuste fino mexe só no começo
  await page.getByRole('button', { name: '+50 ms' }).click();
  await expect(page.getByText('120 BPM fixos · compasso 1 em 2,550 s.')).toBeVisible();
  await expect(page.locator('footer').getByText('120', { exact: true })).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'Tocar', exact: true }).click();
  await expect(page.locator('footer').getByText(/Entra em [123] s/)).toBeVisible();
  await expect(bar(page, '2/4')).toBeVisible({ timeout: 8000 });
});

test('usa a sincronia do colega, ajusta só para si e volta à do grupo', async ({ page }) => {
  const id = await importScore(page);
  // a música é de um colega, chegou por um repertório do grupo e já vem sincronizada por ele
  await page.evaluate(async (songId) => {
    const open = indexedDB.open('cifrasync');
    const idb = await new Promise<IDBDatabase>((ok, fail) => {
      open.onsuccess = () => ok(open.result);
      open.onerror = () => fail(open.error);
    });
    const tables = ['songs', 'setlistItems', 'groupSetlists', 'profiles', 'songSyncs'];
    const tx = idb.transaction(tables, 'readwrite');
    const row = { version: 1, seq: 1, deleted: false, updatedAt: '', updatedByDevice: '' };
    const songs = tx.objectStore('songs');
    const get = songs.get(songId);
    get.onsuccess = () => songs.put({ ...get.result, ownerId: 'colega' });
    tx.objectStore('setlistItems').put({
      ...row,
      id: 'i1',
      setlistId: 'r1',
      kind: 'song',
      songId,
      position: 'a0',
    });
    tx.objectStore('groupSetlists').put({ ...row, id: 'gs', groupId: 'g', setlistId: 'r1' });
    tx.objectStore('profiles').put({ id: 'colega', username: 'joao', name: 'João' });
    tx.objectStore('songSyncs').put({
      ...row,
      id: songId,
      songId,
      userId: 'colega',
      fileName: 'original.mp3',
      fileHash: 'outro',
      points: [{ bar: 1, time: 1.5 }],
      bpm: 120,
    });
    await new Promise<void>((ok, fail) => {
      tx.oncomplete = () => ok();
      tx.onerror = () => fail(tx.error);
    });
    idb.close();
  }, id);
  await page.reload();
  await page.getByRole('button', { name: 'Tocar', exact: true }).click();
  await page.getByRole('button', { name: 'Playback' }).click();
  await expect(page.getByText('original.mp3')).toBeVisible();
  await addAudio(page);

  const shared = page.getByText('120 BPM fixos · compasso 1 em 1,500 s.');
  await expect(shared).toBeVisible();
  await expect(page.getByText('Sincronizado por João')).toBeVisible();
  await expect(page.getByText('não é o mesmo arquivo')).toBeVisible();

  await page.getByRole('button', { name: 'Ajustar só para mim' }).click();
  await page.getByRole('button', { name: '+50 ms' }).click();
  await expect(page.getByText('compasso 1 em 1,550 s.')).toBeVisible();
  await expect(page.getByText('não é o mesmo arquivo')).toBeHidden();
  await page.getByRole('button', { name: 'Usar a sincronia do grupo' }).click();
  await expect(shared).toBeVisible();

  // mudar sem ajuste próprio vale para o grupo, agora no meu nome
  await page.getByRole('button', { name: '+10 ms' }).click();
  await expect(page.getByText('compasso 1 em 1,510 s.')).toBeVisible();
  await expect(page.getByText('Sincronizado por você')).toBeVisible();
});

test('marca o começo ouvindo, e os compassos marcados viram BPM inteiro', async ({ page }) => {
  await openWithAudio(page);
  await page.getByRole('button', { name: 'Informar BPM e começo' }).click();
  await page.getByRole('button', { name: 'Tocar o áudio para marcar' }).click();
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: 'Começa aqui' }).click();
  await expect(page.getByLabel(/Compasso 1 começa em/)).toHaveValue(/^\d,\d{3}$/);
  await page.getByRole('button', { name: 'Cancelar' }).click();

  await page.getByRole('button', { name: 'Playback' }).click();
  await page.getByRole('button', { name: 'Marcar compassos' }).click();
  await page.getByRole('button', { name: 'Tocar o áudio' }).click();
  for (const n of [1, 2, 3]) {
    await page.waitForTimeout(1100);
    await page.getByRole('button', { name: `Marcar compasso ${n}` }).click();
  }
  await page.getByRole('button', { name: 'Salvar (3)' }).click();
  await page.getByRole('button', { name: 'Playback' }).click();
  await expect(page.getByText(/Gravação em \d+ BPM fixos/)).toBeVisible();
});

test('andamento variável: guarda cada marca na música', async ({ page }) => {
  await openWithAudio(page);
  await page.getByRole('button', { name: 'Marcar compassos' }).click();
  await page.getByLabel(/O andamento da gravação varia/).check();
  await page.getByRole('button', { name: 'Tocar o áudio' }).click();
  await page.waitForTimeout(2500);
  await page.getByRole('button', { name: 'Marcar compasso 1' }).click();
  await page.waitForTimeout(1500);
  await page.keyboard.press('Space');
  await page.getByRole('button', { name: 'Salvar (2)' }).click();

  await page.getByRole('button', { name: 'Playback' }).click();
  await expect(page.getByText('2 compassos marcados')).toBeVisible();
  // a introdução do áudio toca antes do compasso 1
  await page.getByRole('button', { name: 'Tocar', exact: true }).click();
  await expect(page.locator('footer').getByText(/Entra em [123] s/)).toBeVisible();
  await expect(bar(page, '2/4')).toBeVisible({ timeout: 8000 });

  // a sincronia e o áudio continuam lá depois de recarregar
  await page.reload();
  await page.getByRole('button', { name: 'Playback' }).click();
  await expect(page.getByText('2 compassos marcados')).toBeVisible();
});

test('treina sem o playback, sobe o BPM e volta a tocar com ele', async ({ page }) => {
  // registra se algum áudio chegou a tocar
  await page.addInitScript(() => {
    const w = window as unknown as { audioPlays: number };
    w.audioPlays = 0;
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      w.audioPlays++;
      return play.call(this);
    };
  });
  const audioPlays = () =>
    page.evaluate(() => (window as unknown as { audioPlays: number }).audioPlays);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const footer = page.locator('footer');

  await importScore(page);
  await button('Tocar').click();
  await button('Playback').click();
  const chooser = page.waitForEvent('filechooser');
  await button('Escolher áudio').click();
  await (
    await chooser
  ).setFiles({ name: 'base.wav', mimeType: 'audio/wav', buffer: silentWav(12) });
  await expect(page.getByText('Tocar com “base.wav”')).toBeVisible();

  // começa em 70% do BPM, com partitura e metrônomo ligados
  await button('Treino').click();
  await expect(button('Treino')).toHaveAttribute('aria-pressed', 'true');
  const bpm = footer.getByLabel('BPM', { exact: true });
  await expect(bpm).toHaveValue('170');
  await expect(footer.getByText('de 240 BPM')).toBeVisible();
  await expect(button('Metrônomo')).toHaveAttribute('aria-pressed', 'true');
  await expect(button('Som da partitura')).toHaveAttribute('aria-pressed', 'true');
  await expect(button('Playback')).toHaveCount(0);
  await button('Tocar').click();
  await expect(bar(page, '2/4')).toBeVisible({ timeout: 8000 });

  // subir o BPM não para a música nem oferece salvar na música
  await button('Aumentar 5 BPM').click();
  await expect(bpm).toHaveValue('175');
  await expect(button('Pausar')).toBeVisible();
  await expect(bar(page, '3/4')).toBeVisible({ timeout: 8000 });
  await expect(button('Salvar BPM')).toHaveCount(0);
  expect(await audioPlays()).toBe(0);

  // o treino continua de onde parou, e o BPM da música segue o mesmo
  await page.reload();
  await expect(bpm).toHaveValue('240');
  await button('Treino').click();
  await expect(bpm).toHaveValue('175');
  await expect(button('Tocar com playback')).toHaveCount(0);
  for (let i = 0; i < 13; i++) await button('Aumentar 5 BPM').click();
  await button('Tocar com playback').click();
  await expect(button('Treino')).toHaveAttribute('aria-pressed', 'false');
  await expect(button('Metrônomo')).toHaveAttribute('aria-pressed', 'false');
  await button('Tocar').click();
  await expect.poll(audioPlays).toBe(1);
});

test('cria uma partitura do zero pelo teclado e salva', async ({ page }) => {
  await page.goto('/musicas/nova');
  await page.getByLabel('Título').fill('Do zero');
  await page.getByLabel('Tom', { exact: true }).fill('G');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await page.waitForURL(/\/musicas\/[0-9a-f-]+$/);
  await page.getByRole('button', { name: 'Criar partitura' }).click();
  await expect(page.locator('.score-sheet svg')).toBeVisible();

  for (const k of ['d', 'e', 'f', 'g', '3', 'a']) await page.keyboard.press(k);
  await page.getByRole('button', { name: 'C5', exact: true }).click();
  await page.getByRole('tab', { name: 'JSON / IA' }).click();
  const json = page.getByLabel('JSON da partitura');
  // em sol maior o fá digitado já entra sustenido, e o quinto tempo vai para outro compasso
  await expect(json).toHaveValue(/D5\/4 E5\/4 F#5\/4 G5\/4/);
  await expect(json).toHaveValue(/A5\/4 C5\/4/);
  await page.getByRole('button', { name: 'Desfazer' }).click();
  await expect(json).not.toHaveValue(/C5\/4/);

  await page.getByRole('button', { name: 'Salvar' }).click();
  await page.waitForURL(/\/partitura\/[0-9a-f-]+$/);
  // 4 notas, 1 nota e 2 compassos em pausa
  await expect(page.locator('.score-sheet .vf-stavenote')).toHaveCount(7);
  await expect(bar(page, '1/4')).toBeVisible();
});

/** Abre o editor de uma partitura nova e vazia, em dó e 4/4. */
async function newScore(page: Page) {
  await page.goto('/musicas/nova');
  await page.getByLabel('Título').fill('Editor');
  await page.getByRole('radio', { name: 'Partitura' }).click();
  await page.getByRole('button', { name: 'Salvar' }).click();
  await page.waitForURL(/\/partitura\/[0-9a-f-]+\/editar$/);
  await expect(page.locator('.score-sheet svg')).toBeVisible();
}
/** Texto das notas de cada compasso, lido da aba JSON. */
async function measures(page: Page): Promise<string[]> {
  await page.getByRole('tab', { name: 'JSON / IA' }).click();
  const json = await page.getByLabel('JSON da partitura').inputValue();
  await page.getByRole('tab', { name: 'Notas' }).click();
  return (JSON.parse(json) as typeof SCORE).measures.map((m) => m.notes.melodia ?? '');
}

test('seleciona, copia, recorta, cola e apaga pelo teclado e pelo mouse', async ({ page }) => {
  await newScore(page);
  for (const k of ['c', 'd', 'e', 'f']) await page.keyboard.press(k);
  const notes = page.locator('.score-sheet .vf-stavenote');
  const marked = page.locator('.score-sheet .score-multi');
  // quem trata o clique é a pauta inteira, pela posição
  const click = (i: number, ...modifiers: ('Shift' | 'Control')[]) =>
    notes.nth(i).locator('.vf-notehead').click({ modifiers, force: true });

  // o primeiro clique pega o compasso, o segundo a nota;
  // Shift+clique pega o intervalo; Ctrl+clique tira uma e devolve
  await click(1);
  await expect(page.locator('.score-bars')).toHaveCount(1);
  await click(1);
  await expect(page.locator('.score-bars')).toHaveCount(0);
  await click(3, 'Shift');
  await expect(marked).toHaveCount(3);
  await click(2, 'Control');
  await expect(marked).toHaveCount(2);
  await click(2, 'Control');
  await expect(marked).toHaveCount(3);

  // recortar deixa pausas; colar no mesmo lugar devolve; colar de novo segue adiante
  await page.keyboard.press('Control+x');
  expect((await measures(page))[0]).toBe('C5/4 R/4 R/4 R/4');
  await page.keyboard.press('Control+v');
  await page.keyboard.press('Control+v');
  expect((await measures(page)).slice(0, 2)).toEqual(['C5/4 D5/4 E5/4 F5/4', 'D5/4 E5/4 F5/4']);

  // Shift+seta estende; Delete silencia e Backspace fecha o espaço
  await click(0);
  await click(0);
  await page.keyboard.press('Shift+ArrowRight');
  await expect(marked).toHaveCount(2);
  await page.keyboard.press('Delete');
  expect((await measures(page))[0]).toBe('R/4 R/4 E5/4 F5/4');
  await page.keyboard.press('Control+z');
  await click(0);
  await click(0);
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Backspace');
  expect((await measures(page))[0]).toBe('E5/4 F5/4');

  // tudo de uma vez: sobe uma oitava, copia e desmarca
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Shift+ArrowUp');
  expect((await measures(page)).slice(0, 2)).toEqual(['E6/4 F6/4', 'D6/4 E6/4 F6/4']);
  await page.keyboard.press('Escape');
  await expect(page.locator('.score-bars')).toHaveCount(0);
});

/** Compassos inteiros, lidos da aba JSON. */
async function rows(page: Page) {
  await page.getByRole('tab', { name: 'JSON / IA' }).click();
  const json = await page.getByLabel('JSON da partitura').inputValue();
  await page.getByRole('tab', { name: 'Notas' }).click();
  return (
    JSON.parse(json) as {
      measures: { chords?: string; rhythm?: string; notes: { melodia?: string } }[];
    }
  ).measures;
}

test('dois cliques digitam a cifra, e Delete apaga só a cifra', async ({ page }) => {
  await newScore(page);
  for (const k of ['c', 'd', 'e', 'f']) await page.keyboard.press(k);
  const head = (i: number) =>
    page.locator('.score-sheet .vf-stavenote').nth(i).locator('.vf-notehead');
  const entry = (n: number) => page.getByLabel(`Cifras do compasso ${n}`, { exact: true });
  const chord = (name: string) => page.locator('.score-sheet').getByText(name, { exact: true });
  const NOTES = 'C5/4 D5/4 E5/4 F5/4';

  // a primeira vai para o começo
  await head(0).dblclick({ force: true });
  await expect(entry(1)).toBeFocused();
  await page.keyboard.type('g');
  await page.keyboard.press('Enter');
  expect((await rows(page))[0]).toEqual({ notes: { melodia: NOTES }, chords: 'G@1' });
  // espaço e a nova: vai para o meio
  await head(0).dblclick({ force: true });
  await expect(entry(1)).toHaveValue('G ');
  await page.keyboard.type(' D/F#');
  await page.keyboard.press('Tab');
  await expect(entry(2)).toBeFocused();
  await page.keyboard.press('Escape');
  expect((await rows(page))[0]!.chords).toBe('G@1 D/F#@3');

  // clicar na cifra e apagar: as notas ficam, mesmo insistindo no Delete
  await chord('D/F#').click({ force: true });
  await expect(page.locator('.score-chord-selected')).toHaveCount(1);
  await page.keyboard.press('Delete');
  expect((await rows(page))[0]).toEqual({ notes: { melodia: NOTES }, chords: 'G@1' });
  await page.keyboard.press('Delete');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Delete');
  expect((await rows(page))[0]).toEqual({ notes: { melodia: NOTES } });
  await page.keyboard.press('Control+z');

  // com a cifra selecionada, Alt+seta muda de tempo e digitar troca a cifra
  await chord('G').click({ force: true });
  await page.keyboard.press('Alt+ArrowRight');
  expect((await rows(page))[0]!.chords).toBe('G@2');
  await chord('G').click({ force: true });
  await page.keyboard.type('am');
  await page.keyboard.press('Enter');
  expect((await rows(page))[0]!.chords).toBe('Am@2');
});

test('copia e cola o compasso inteiro, com as cifras e todas as pautas', async ({ page }) => {
  const id = await importScore(page);
  await page.goto(`/partitura/${id}/editar`);
  const head = page.locator('.score-sheet .vf-stavenote').first().locator('.vf-notehead');
  await head.click({ force: true });
  await expect(page.locator('.score-bars')).toHaveCount(1);
  await page.keyboard.press('Control+c');
  await expect(page.getByText('1 compasso copiado.')).toBeVisible();
  await page.getByRole('button', { name: 'Compasso no fim' }).click();
  // colar de novo segue adiante, criando o compasso
  await page.keyboard.press('Control+v');
  await page.keyboard.press('Control+v');
  const all = await rows(page);
  expect(all).toHaveLength(4);
  for (const m of [all[2]!, all[3]!]) {
    expect(m.notes).toEqual(all[0]!.notes);
    expect(m.chords).toBe('G@1 D/F#@3');
  }

  // clicando de novo, só a nota: a cópia leva a cifra que está sobre ela
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await head.click({ force: true });
  await head.click({ force: true });
  await page.keyboard.press('Control+c');
  await expect(page.getByText('1 figura copiada.')).toBeVisible();
  await page.getByRole('button', { name: 'Compasso no fim' }).click();
  await page.keyboard.press('Control+v');
  expect((await rows(page)).at(-1)).toMatchObject({ notes: { melodia: 'G4/4' }, chords: 'G@1' });

  await page.keyboard.press('Shift+?');
  await expect(page.getByRole('region', { name: 'Atalhos' })).toBeVisible();
});

test('Shift+clique em vários compassos copia também o ritmo e a virada', async ({ page }) => {
  const id = await importScore(page, {
    ...SCORE,
    parts: SCORE.parts.slice(0, 1),
    measures: [
      { rhythm: 'B', chords: 'G@1', notes: { melodia: 'G4/1' } },
      { rhythm: 'fill hit+@3', notes: { melodia: 'A4/1' } },
    ],
  });
  await page.goto(`/partitura/${id}/editar`);
  const head = (i: number) =>
    page.locator('.score-sheet .vf-stavenote').nth(i).locator('.vf-notehead');
  const paste = async () => {
    await page.keyboard.press('Control+c');
    await page.getByRole('button', { name: 'Compasso no fim' }).click();
    await page.keyboard.press('Control+v');
    return (await rows(page)).slice(2).map((m) => m.rhythm);
  };
  // por compassos
  await head(0).click({ force: true });
  await head(1).click({ force: true, modifiers: ['Shift'] });
  await expect(page.locator('.score-bars')).toHaveCount(2);
  expect(await paste()).toEqual(['B', 'fill hit+@3']);
  await expect(page.locator('.score-sheet').getByText('Virada · Ataque+prato 3')).toHaveCount(2);

  // por notas, a partir de uma nota só
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await head(0).click({ force: true });
  await head(0).click({ force: true });
  await head(1).click({ force: true, modifiers: ['Shift'] });
  await expect(page.locator('.score-bars')).toHaveCount(0);
  expect(await paste()).toEqual(['B', 'fill hit+@3']);
});

test('o BPM se digita, e segurar o botão muda rápido', async ({ page }) => {
  await importScore(page);
  await page.getByRole('button', { name: 'Tocar', exact: true }).click();
  const bpm = page.locator('footer').getByLabel('BPM', { exact: true });
  await bpm.fill('133');
  await bpm.press('Enter');
  await expect(bpm).toHaveValue('133');
  await expect(page.getByRole('button', { name: 'Salvar BPM' })).toBeVisible();

  await page.getByRole('button', { name: 'Aumentar BPM' }).click();
  await expect(bpm).toHaveValue('134');
  await page.getByRole('button', { name: 'Diminuir BPM' }).hover();
  await page.mouse.down();
  await expect.poll(async () => Number(await bpm.inputValue())).toBeLessThan(120);
  await page.mouse.up();
  const now = await bpm.inputValue();
  await page.getByRole('button', { name: 'Salvar BPM' }).click();
  await expect(page.getByRole('button', { name: 'Salvar BPM' })).toHaveCount(0);
  await page.reload();
  await expect(bpm).toHaveValue(now);

  // fora da faixa, fica no limite; vazio, volta ao que era
  await bpm.fill('9999');
  await bpm.press('Enter');
  await expect(bpm).toHaveValue('400');
  await bpm.fill('');
  await bpm.press('Enter');
  await expect(bpm).toHaveValue('400');
});

test('figura maior consome as seguintes, até o fim do compasso', async ({ page }) => {
  await newScore(page);
  await page.keyboard.press('4');
  for (const k of ['c', 'r', 'd', 'e']) await page.keyboard.press(k);
  expect((await measures(page))[0]).toBe('C5/8 R/8 D5/8 E5/8');
  const notes = page.locator('.score-sheet .vf-stavenote');
  // o primeiro clique pega o compasso; o segundo, a nota
  const note = (i: number) => notes.nth(i).locator('.vf-notehead').click({ force: true });
  await note(0);
  await expect(page.locator('.score-bars')).toHaveCount(1);
  await note(0);
  await expect(page.locator('.score-bars')).toHaveCount(0);
  // com espaço livre, nada é consumido; com o compasso cheio, some o que vem depois
  await page.keyboard.press('2');
  expect((await measures(page))[0]).toBe('C5/2 R/8 D5/8 E5/8');
  await page.keyboard.press('.');
  expect((await measures(page))[0]).toBe('C5/2. D5/8 E5/8');
  // a última não pode passar da barra nem consumir as anteriores
  await note(2);
  await page.keyboard.press('2');
  await expect(page.getByText('Essa figura não cabe')).toBeVisible();
  expect((await measures(page))[0]).toBe('C5/2. D5/8 E5/8');
  await page.keyboard.press('Control+z');
  expect((await measures(page))[0]).toBe('C5/2 R/8 D5/8 E5/8');
});

test('grava segurando a tecla: a figura do compasso sai ligada à do seguinte', async ({ page }) => {
  await newScore(page);
  await page.getByRole('tab', { name: 'Gravar' }).click();
  await page.getByRole('button', { name: 'Aumentar 5 BPM da gravação' }).click();
  await expect(page.getByLabel('BPM da gravação', { exact: true })).toHaveValue('60');
  await expect(page.getByText('BPM (música: 90)')).toBeVisible();
  await page.keyboard.press('Space');
  await expect(page.getByText('Contagem…')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Salvar' })).toBeDisabled();
  // já segurando quando a contagem termina: a nota vale desde o primeiro tempo
  await page.keyboard.down('a');
  await expect(page.getByText('Gravando o compasso 2')).toBeVisible({ timeout: 20_000 });
  // meio do compasso: máquina lenta não muda o resultado (as figuras têm teste próprio)
  await page.waitForTimeout(1500);
  await page.keyboard.up('a');
  await page.keyboard.press('Space');
  await expect(page.getByText('Gravado do compasso 1 ao 2.')).toBeVisible();
  const [first, second, third] = await measures(page);
  expect([first, third]).toEqual(['C4/1~', '']);
  expect(second).toMatch(/^C4\//);
  await page.keyboard.press('Control+z');
  expect((await measures(page))[0]).toBe('');
});

test('no repertório, as setas trocam de música e não de compasso', async ({ page }) => {
  await importScore(page);
  await page.goto('/importar');
  await page
    .getByLabel('Texto com as músicas')
    .fill(
      '=== Cifra A\n\nG   D\nprimeira\n\n=== Cifra B\n\nC   G\núltima\n\n=== Repertório: Show\nCifra A\n[Intervalo]\nPartitura de teste | A\nCifra B',
    );
  await page.getByRole('button', { name: 'Conferir' }).click();
  await page.getByRole('button', { name: 'Importar tudo' }).click();
  await page.getByRole('button', { name: 'Ver repertórios' }).click();
  await page.getByText('Show', { exact: true }).click();

  const title = (name: string) => page.locator('header').getByText(name);
  await expect(title('Cifra A')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(title('Partitura de teste')).toBeVisible();
  await expect(page.locator('.score-sheet .vf-stavenote')).toHaveCount(12);
  await expect(page.locator('header').getByText('2/3')).toBeVisible();
  await expect(page.getByText('Intervalo')).toBeVisible();
  await expect(page.getByLabel('Tom', { exact: true })).toHaveValue('2');

  // mudar o tom não prende as setas no seletor
  await page.getByLabel('Tom', { exact: true }).selectOption('3');
  await page.keyboard.press('ArrowRight');
  await expect(title('Cifra B')).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(title('Partitura de teste')).toBeVisible();
  await expect(page.getByLabel('Tom', { exact: true })).toHaveValue('3');

  // tocando, a seta também passa para a música vizinha
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Pausar' })).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(title('Cifra A')).toBeVisible();

  // abrir o editor e voltar continua na mesma música
  await page.keyboard.press('ArrowRight');
  await page.getByRole('button', { name: 'Editar partitura' }).click();
  await page.waitForURL(/\/editar$/);
  await page.goBack();
  await expect(page.locator('header').getByText('2/3')).toBeVisible();
});

test('fora do repertório, as setas andam pelos compassos', async ({ page }) => {
  await importScore(page);
  await page.getByRole('button', { name: 'Tocar', exact: true }).click();
  await expect(bar(page, '1/4')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(bar(page, '2/4')).toBeVisible();
});

test('música nova é cifra ou partitura', async ({ page }) => {
  await page.goto('/musicas/nova');
  await page.getByLabel('Título').fill('Só partitura');
  await page.getByRole('radio', { name: 'Partitura' }).click();
  await expect(page.locator('.cm-content')).toHaveCount(0);
  await page.getByRole('button', { name: 'Salvar' }).click();
  await page.waitForURL(/\/partitura\/[0-9a-f-]+\/editar$/);
  await page.keyboard.press('d');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await page.waitForURL(/\/partitura\/[0-9a-f-]+$/);
  await page.goto(page.url().replace('/partitura/', '/musicas/'));
  await expect(page.getByText('Esta música é uma partitura.')).toBeVisible();
  await expect(page.getByRole('button', { name: '.txt' })).toHaveCount(0);
});
