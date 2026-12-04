import { describe, expect, it } from 'vitest';
import { FpsGovernor, initialTier, settingsFor } from './quality';

describe('initialTier', () => {
  it('choisit low pour un appareil très modeste', () => {
    expect(initialTier({ deviceMemoryGb: 2, cores: 4, devicePixelRatio: 2, isMobile: true })).toBe('low');
  });
  it('choisit medium pour un mobile courant', () => {
    expect(initialTier({ deviceMemoryGb: 4, cores: 8, devicePixelRatio: 3, isMobile: true })).toBe('medium');
  });
  it('choisit high pour un ordinateur correct', () => {
    expect(initialTier({ deviceMemoryGb: 8, cores: 8, devicePixelRatio: 1, isMobile: false })).toBe('high');
  });
  it('reste prudent sans indices', () => {
    expect(initialTier({ devicePixelRatio: 1, isMobile: true })).toBe('medium');
  });
});

describe('FpsGovernor', () => {
  it('abaisse la qualité si la fluidité est insuffisante', () => {
    const g = new FpsGovernor('high');
    let result = null;
    for (let i = 0; i < 70; i++) result = g.sample(33) ?? result; // ~30 img/s
    expect(result).toBe('medium');
  });
  it('ne change rien si la fluidité est bonne', () => {
    const g = new FpsGovernor('medium');
    for (let i = 0; i < 300; i++) expect(g.sample(16)).toBeNull();
    expect(g.current).toBe('medium');
  });
  it('ne descend jamais sous low', () => {
    const g = new FpsGovernor('low');
    for (let i = 0; i < 300; i++) expect(g.sample(100)).toBeNull();
  });
  it('ignore les pauses longues', () => {
    const g = new FpsGovernor('high');
    expect(g.sample(5000)).toBeNull();
    expect(g.current).toBe('high');
  });
});

it('les réglages low sont plus légers que high', () => {
  expect(settingsFor('low').treeCount).toBeLessThan(settingsFor('high').treeCount);
  expect(settingsFor('low').shadows).toBe(false);
});
