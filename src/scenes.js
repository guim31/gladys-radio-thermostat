// -----------------------------------------------------------------------------
// Scene action handlers (manifest `scene_actions`, Gladys 5.1+).
//
// Setpoints, mode and fan are already Gladys scene actions on the device
// features. What they cannot reach is the schedule of the thermostat: hold
// the current setpoint (going away for the weekend, a party), or let the
// thermostat follow its own weekly program again.
//
// The triggers (`changed_on_thermostat`, `thermostat_offline`) are fired by
// the hub (src/hub.js), never as a consequence of this action.
// -----------------------------------------------------------------------------

import { HOLD_ACTION } from './hub.js';
import { ActionFailure, ERRORS } from './texts.js';

export const HOLD_VALUES = ['hold', 'schedule'];

export const SCENE_ACTIONS = {
  async [HOLD_ACTION](hub, { fields }) {
    if (!HOLD_VALUES.includes(fields?.state)) {
      throw new ActionFailure(ERRORS.invalidValue);
    }
    await hub.setHold(fields.device, fields.state === 'hold');
  },
};
