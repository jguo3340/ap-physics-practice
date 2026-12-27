// Interactive visuals, listed by unit. The unit page links to each one, and the
// unit's visuals page (/units/<unit>/visuals) shows them all. The visuals
// themselves are components in src/components/visuals.

export interface Visual {
  /** The section id on the visuals page, e.g. "motion-graphs" */
  id: string;
  title: string;
  /** One sentence on what students can do with it */
  blurb: string;
  /** Topic numbers it covers, e.g. ["1.2", "1.3"] */
  topics: string[];
}

export const visualsByUnit: Record<number, Visual[]> = {
  1: [
    {
      id: 'motion-graphs',
      title: 'One cart, three graphs',
      blurb: 'Drive a cart along a track and watch its x–t, v–t, and a–t graphs draw themselves.',
      topics: ['1.2', '1.3'],
    },
    {
      id: 'projectile',
      title: 'Projectile launcher',
      blurb: 'Launch a ball at any speed and angle, and see its sideways and up-and-down motion separately.',
      topics: ['1.5'],
    },
    {
      id: 'river-crossing',
      title: 'Boat crossing a river',
      blurb: 'Steer a boat across a moving river, and watch the trip from the shore or from the water.',
      topics: ['1.4', '1.5'],
    },
  ],
};

export function getUnitVisuals(unitNumber: number): Visual[] {
  return visualsByUnit[unitNumber] ?? [];
}
