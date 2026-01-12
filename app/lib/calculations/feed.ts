import type { FeedComponentData } from '@/app/types/process';
import type { OutletProperties } from '@/app/types/process';
import { getParameterValue, getParameterDefinition } from '@/app/types/parameters';
import { toSI } from '../units';

/**
 * Calculate outlet properties for a feed component
 * Feed components use their own parameters (flow, temperature, pressure)
 */
export function calculateFeed(data: FeedComponentData): OutletProperties {
  // Get flow parameter (convert to SI numeric value)
  let flow = 0;
  const flowParam = getParameterValue(data, 'flow');
  if (flowParam) {
    const flowDef = getParameterDefinition('flow');
    const flowSI = toSI(flowParam, flowDef.siUnit);
    flow = flowSI.value ?? 0;
  }

  // Get temperature parameter (convert to SI numeric value)
  let temperature = 0;
  const tempParam = getParameterValue(data, 'temperature');
  if (tempParam) {
    const tempDef = getParameterDefinition('temperature');
    const tempSI = toSI(tempParam, tempDef.siUnit);
    temperature = tempSI.value ?? 0;
  }

  // Get pressure parameter (convert to SI numeric value)
  let pressure = 0;
  const pressureParam = getParameterValue(data, 'pressure');
  if (pressureParam) {
    const pressureDef = getParameterDefinition('pressure');
    const pressureSI = toSI(pressureParam, pressureDef.siUnit);
    pressure = pressureSI.value ?? 0;
  }

  return {
    temperature, // K
    pressure, // Pa
    flow, // mol/s
    concentrations: data.concentrations || [] // mol/m³
  };
}
