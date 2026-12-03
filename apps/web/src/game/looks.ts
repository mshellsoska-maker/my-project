/** Deterministic looks for ambient townsfolk (purely decorative). */
import { Rng } from '@parallel/game-engine';
import { CLOTH_COLORS, HAIR_COLORS, SKIN_TONES, type Appearance } from '@parallel/shared';

export const NPC_LOOKS: Appearance[] = Array.from({ length: 16 }, (_, i) => {
  const r = new Rng(i * 7919 + 13);
  return {
    skin: r.int(0, SKIN_TONES.length - 1),
    hair: r.pick(['short', 'buzz', 'long', 'bun', 'curly', 'bald']),
    hairColor: r.int(0, HAIR_COLORS.length - 1),
    top: r.pick(['tshirt', 'shirt', 'hoodie', 'jacket']),
    topColor: r.int(0, CLOTH_COLORS.length - 1),
    bottom: r.pick(['jeans', 'shorts', 'skirt']),
    bottomColor: r.int(0, CLOTH_COLORS.length - 1),
    shoes: 'sneakers',
    shoesColor: r.int(0, CLOTH_COLORS.length - 1),
    hat: r.chance(0.2) ? 'cap' : 'none',
    hatColor: r.int(0, CLOTH_COLORS.length - 1),
    glasses: r.chance(0.15) ? 'round' : 'none',
    accessory: r.chance(0.15) ? 'backpack' : 'none',
    accessoryColor: r.int(0, CLOTH_COLORS.length - 1),
  };
});
