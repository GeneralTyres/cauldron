import type { Concentration } from '@/app/types/process';

/**
 * Inlet properties from connected sources
 */
export type InletProperties = {
  temperature: number;
  pressure: number;
  flow: number;
  concentrations: Concentration[];
};
