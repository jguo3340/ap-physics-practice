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
  2: [
    {
      id: 'ramp',
      title: 'Block on a ramp',
      blurb: 'Tilt a ramp and pull a rope until static friction lets go, with a free-body diagram that updates as you drag.',
      topics: ['2.2', '2.5', '2.7'],
    },
    {
      id: 'pulley',
      title: 'Two blocks and a pulley',
      blurb: 'Stack weights on two blocks tied over a pulley, and choose the system to see which forces count.',
      topics: ['2.1', '2.3', '2.5'],
    },
    {
      id: 'spring',
      title: 'Spring scale',
      blurb: 'Hang weights on a spring, pull it and let it bounce, and plot force against stretch to find k.',
      topics: ['2.8'],
    },
    {
      id: 'circle',
      title: 'Puck on a string',
      blurb: 'Swing a puck in a circle, change the radius and speed by dragging, then cut the string.',
      topics: ['2.4', '2.9'],
    },
    {
      id: 'ferris-wheel',
      title: 'Ferris wheel',
      blurb: 'Ride a Ferris wheel sitting on a scale, and see why you feel lighter at the top and heavier at the bottom.',
      topics: ['2.9'],
    },
    {
      id: 'gravity',
      title: 'Gravity between two bodies',
      blurb: 'Drag a planet and a moon apart and watch their equal and opposite pulls fall off as 1/r².',
      topics: ['2.3', '2.6'],
    },
  ],
};

export function getUnitVisuals(unitNumber: number): Visual[] {
  return visualsByUnit[unitNumber] ?? [];
}
