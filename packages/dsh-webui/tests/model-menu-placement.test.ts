import { expect, test } from 'vitest';

import { resolveModelSubmenuSide } from '../src/conversation/composer/model-menu-placement.ts';

test('opens left when a project panel leaves no visible room on the right', () => {
  expect(
    resolveModelSubmenuSide({
      boundaryLeft: 282,
      boundaryRight: 875,
      gap: 6,
      menuLeft: 550,
      menuRight: 808,
      submenuWidth: 224,
    }),
  ).toBe('left');
});

test('opens right when the composer has enough visible room', () => {
  expect(
    resolveModelSubmenuSide({
      boundaryLeft: 0,
      boundaryRight: 1_600,
      gap: 6,
      menuLeft: 500,
      menuRight: 768,
      submenuWidth: 224,
    }),
  ).toBe('right');
});

test('uses the roomier side when neither side can contain the whole submenu', () => {
  expect(
    resolveModelSubmenuSide({
      boundaryLeft: 300,
      boundaryRight: 760,
      gap: 6,
      menuLeft: 420,
      menuRight: 688,
      submenuWidth: 224,
    }),
  ).toBe('left');
});
