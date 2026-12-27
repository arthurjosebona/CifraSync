import { expect, it } from 'vitest';

import { youtubeId } from './youtube';

it.each([
  ['https://www.youtube.com/watch?v=OH5sKfBDjW8&t=38s', 'OH5sKfBDjW8'],
  ['https://youtu.be/OH5sKfBDjW8?si=x', 'OH5sKfBDjW8'],
  ['https://m.youtube.com/shorts/OH5sKfBDjW8', 'OH5sKfBDjW8'],
  ['https://exemplo.com/watch?v=OH5sKfBDjW8', null],
  ['javascript:alert(1)', null],
  ['qualquer', null],
])('lê %s', (link, id) => expect(youtubeId(link)).toBe(id));
