import type { SimulationMode } from './types.ts';

/** Mode names, kept free of engine imports so the offline viewer can use them. */
export const MODE_LABELS: Record<SimulationMode, string> = {
  'impact-propagation': 'Impact propagation',
  behaviour: 'Behaviour',
  migration: 'Migration',
  'monte-carlo-risk': 'Monte Carlo risk',
  capacity: 'Capacity and resources',
};
