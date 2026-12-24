import { describe, expect, it } from 'vitest';
import config from '../../vercel.json';

describe('vercel.json', () => {
  // cada branch publicada cria um branch no Neon, que aceita só 10 no plano gratuito (ADR 0011)
  it('publica só a main e a develop', () => {
    expect(config.git.deploymentEnabled).toEqual({ '**': false, main: true, develop: true });
  });
});
