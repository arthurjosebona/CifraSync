import { describe, expect, it } from 'vitest';

import { songIsOpen } from './groups';

type State = Parameters<typeof songIsOpen>[2];
type Items = Parameters<typeof songIsOpen>[1];

const song = { ownerId: 'amigo' };
const items = (extra = {}) =>
  [{ setlistId: 'lista', deleted: false, addedBy: 'eu', ...extra }] as Items;
const state = ({ openEdit = true, friend = 'active' } = {}) =>
  ({
    me: 'eu',
    setlists: new Map([['lista', { id: 'lista', ownerId: 'eu' }]]),
    groupSetlists: [{ groupId: 'g', setlistId: 'lista', openEdit }],
    members: [
      { groupId: 'g', userId: 'eu', status: 'active' },
      { groupId: 'g', userId: 'amigo', status: friend },
    ],
  }) as unknown as State;

describe('editar a música de um colega', () => {
  it('repertório aberto: sim, mesmo que não tenha sido ele quem a pôs', () => {
    for (const addedBy of ['eu', 'amigo', null, undefined])
      expect(songIsOpen(song, items({ addedBy }), state())).toBe(true);
  });

  it('não: repertório fechado, item tirado ou dono fora do grupo', () => {
    expect(songIsOpen(song, items(), state({ openEdit: false }))).toBe(false);
    expect(songIsOpen(song, items({ deleted: true }), state())).toBe(false);
    expect(songIsOpen(song, items(), state({ friend: 'pending' }))).toBe(false);
  });
});
