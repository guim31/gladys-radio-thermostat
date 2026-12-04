// -----------------------------------------------------------------------------
// Temperatures. The thermostat API always speaks Fahrenheit, with half-degree
// setpoints (Home Assistant rounds to 0.5 °F too). Gladys shows Celsius or
// Fahrenheit, per the configuration (or the unit of the feature already
// created). Setpoints are shown to the half degree of their unit, the room
// temperature to the tenth.
// -----------------------------------------------------------------------------

export const CELSIUS = 'celsius';
export const FAHRENHEIT = 'fahrenheit';
export const UNITS = [CELSIUS, FAHRENHEIT];

// Setpoints Gladys may write, in the unit of the feature: inside what every
// model accepts (35-95 °F), without the extremes.
export const SETPOINT_RANGE = {
  [CELSIUS]: { min: 5, max: 32 },
  [FAHRENHEIT]: { min: 40, max: 90 },
};

// Room temperature range of the sensor feature (display bounds).
export const SENSOR_RANGE = {
  [CELSIUS]: { min: -10, max: 50 },
  [FAHRENHEIT]: { min: 14, max: 122 },
};

const round = (value, step) => Math.round(value / step) * step;
// Keeps 20.5 as 20.5, not 20.499999999.
const tidy = (value) => Number(value.toFixed(2));

export const fToC = (f) => ((f - 32) * 5) / 9;
export const cToF = (c) => (c * 9) / 5 + 32;

/** Room temperature in °F → the unit, to the tenth. */
export function sensorValue(fahrenheit, unit) {
  const value = unit === FAHRENHEIT ? fahrenheit : fToC(fahrenheit);
  return tidy(round(value, 0.1));
}

/** Setpoint in °F → the unit, to the half degree. */
export function setpointValue(fahrenheit, unit) {
  const value = unit === FAHRENHEIT ? fahrenheit : fToC(fahrenheit);
  return tidy(round(value, 0.5));
}

/** Setpoint in the unit → °F to send, to the half degree. */
export function toFahrenheit(value, unit) {
  const fahrenheit = unit === FAHRENHEIT ? value : cToF(value);
  return tidy(round(fahrenheit, 0.5));
}
