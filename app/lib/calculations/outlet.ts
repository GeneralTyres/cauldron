import type { OutletComponentData } from '@/app/types/process';
import type { OutletProperties } from '@/app/types/process';
import { getParameterValue, getParameterDefinition } from '@/app/types/parameters';
import { toSI } from '../units';
import type { InletProperties } from './types';

/**
 * Calculate outlet properties for an outlet component
 * Outlet components inherit flow, temperature, and pressure from inlets
 * and apply a pressure drop parameter
 */
export function calculateOutlet(
  data: OutletComponentData,
  inletProperties: InletProperties[]
): OutletProperties {
  // Sum flow from all inlets
  let flow = 0;
  for (const inlet of inletProperties) {
    flow += inlet.flow;
  }

  // Calculate weighted average temperature and pressure
  let temperature = 0;
  let pressure = 0;
  let totalFlow = 0;
  let weightedTemp = 0;
  let weightedPressure = 0;

  for (const inlet of inletProperties) {
    weightedTemp += inlet.temperature * inlet.flow;
    weightedPressure += inlet.pressure * inlet.flow;
    totalFlow += inlet.flow;
  }

  if (totalFlow > 0) {
    temperature = weightedTemp / totalFlow;
    pressure = weightedPressure / totalFlow;
  } else {
    // Fallback to parameters if no flow (convert to SI numeric values)
    const tempParam = getParameterValue(data, 'temperature');
    if (tempParam) {
      const tempDef = getParameterDefinition('temperature');
      const tempSI = toSI(tempParam, tempDef.siUnit);
      temperature = tempSI.value ?? 0;
    }

    const pressureParam = getParameterValue(data, 'pressure');
    if (pressureParam) {
      const pressureDef = getParameterDefinition('pressure');
      const pressureSI = toSI(pressureParam, pressureDef.siUnit);
      pressure = pressureSI.value ?? 0;
    }
  }

  // Apply pressure drop
  const pressureDropParam = getParameterValue(data, 'pressureDrop');
  if (pressureDropParam) {
    const pressureDropDef = getParameterDefinition('pressureDrop');
    const pressureDropSI = toSI(pressureDropParam, pressureDropDef.siUnit);
    const pressureDrop = pressureDropSI.value ?? 0;
    pressure = Math.max(0, pressure - pressureDrop);
  }

  // Combine concentrations from all inlets (weighted by flow)
  const concentrationMap = new Map<string, { total: number; flow: number }>();
  
  for (const inlet of inletProperties) {
    for (const conc of inlet.concentrations) {
      const existing = concentrationMap.get(conc.substance);
      if (existing) {
        existing.total += conc.value * inlet.flow;
        existing.flow += inlet.flow;
      } else {
        concentrationMap.set(conc.substance, {
          total: conc.value * inlet.flow,
          flow: inlet.flow,
        });
      }
    }
  }

  const concentrations = Array.from(concentrationMap.entries()).map(([substance, data]) => ({
    substance,
    value: totalFlow > 0 ? data.total / totalFlow : 0,
    unit: inletProperties[0]?.concentrations.find(c => c.substance === substance)?.unit || 'fraction',
  }));

  return {
    temperature,
    pressure,
    flow,
    concentrations,
  };
}
