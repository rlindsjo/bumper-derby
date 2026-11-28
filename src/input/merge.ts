import type { DriverInput } from '../sim/types';

/** Combine several input sources for one car: any pedal or button counts, the first non-zero steer wins. */
export function mergeInputs(...inputs: DriverInput[]): DriverInput {
  return {
    throttle: inputs.some((i) => i.throttle),
    brake: inputs.some((i) => i.brake),
    steer: inputs.find((i) => i.steer !== 0)?.steer ?? 0,
    bump: inputs.some((i) => i.bump === true),
  };
}
