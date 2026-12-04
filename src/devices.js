// -----------------------------------------------------------------------------
// The Gladys device of a thermostat: its features (names in four languages,
// frozen by Gladys at creation), and the states read from the API.
//
// Every code of the API maps onto a Gladys enum:
//   tmode  0 off, 1 heat, 2 cool, 3 auto  = THERMOSTAT_MODE (same values)
//   tstate 0 idle, 1 heat, 2 cool         = THERMOSTAT_OPERATING_STATE (same values)
//   fmode  0 auto, 1 circulate, 2 on      → FAN_MODE AUTO (4), LOW (1), HIGH (3),
//          narrowed by `supported_options` (circulate: CT80 only).
// -----------------------------------------------------------------------------

import { SENSOR_RANGE, SETPOINT_RANGE, sensorValue, setpointValue } from './units.js';

export const DEVICE_TYPE = 'thermostat';

// Feature keys: part of the external ids, permanent.
export const FEATURE_KEYS = {
  TEMPERATURE: 'temperature',
  TARGET_HEAT: 'target-heat',
  TARGET_COOL: 'target-cool',
  MODE: 'mode',
  OPERATING_STATE: 'operating-state',
  FAN_MODE: 'fan-mode',
  HUMIDITY: 'humidity',
};

export const TMODE = { OFF: 0, HEAT: 1, COOL: 2, AUTO: 3 };
export const TSTATE = { IDLE: 0, HEAT: 1, COOL: 2 };
export const FMODE = { AUTO: 0, CIRCULATE: 1, ON: 2 };

// API fmode ↔ Gladys FAN_MODE.
const FAN_TO_GLADYS = { [FMODE.AUTO]: 4, [FMODE.CIRCULATE]: 1, [FMODE.ON]: 3 };
const GLADYS_TO_FAN = Object.fromEntries(
  Object.entries(FAN_TO_GLADYS).map(([api, gladys]) => [gladys, Number(api)]),
);
export const fanToGladys = (fmode) => FAN_TO_GLADYS[fmode];
export const gladysToFan = (value) => GLADYS_TO_FAN[value];

export const NAMES = {
  en: {
    [FEATURE_KEYS.TEMPERATURE]: 'Temperature',
    [FEATURE_KEYS.TARGET_HEAT]: 'Heating setpoint',
    [FEATURE_KEYS.TARGET_COOL]: 'Cooling setpoint',
    [FEATURE_KEYS.MODE]: 'Mode',
    [FEATURE_KEYS.OPERATING_STATE]: 'Running',
    [FEATURE_KEYS.FAN_MODE]: 'Fan',
    [FEATURE_KEYS.HUMIDITY]: 'Humidity',
  },
  fr: {
    [FEATURE_KEYS.TEMPERATURE]: 'Température',
    [FEATURE_KEYS.TARGET_HEAT]: 'Consigne de chauffage',
    [FEATURE_KEYS.TARGET_COOL]: 'Consigne de climatisation',
    [FEATURE_KEYS.MODE]: 'Mode',
    [FEATURE_KEYS.OPERATING_STATE]: 'Fonctionnement',
    [FEATURE_KEYS.FAN_MODE]: 'Ventilation',
    [FEATURE_KEYS.HUMIDITY]: 'Humidité',
  },
  de: {
    [FEATURE_KEYS.TEMPERATURE]: 'Temperatur',
    [FEATURE_KEYS.TARGET_HEAT]: 'Heiz-Solltemperatur',
    [FEATURE_KEYS.TARGET_COOL]: 'Kühl-Solltemperatur',
    [FEATURE_KEYS.MODE]: 'Modus',
    [FEATURE_KEYS.OPERATING_STATE]: 'Betrieb',
    [FEATURE_KEYS.FAN_MODE]: 'Lüfter',
    [FEATURE_KEYS.HUMIDITY]: 'Luftfeuchtigkeit',
  },
  es: {
    [FEATURE_KEYS.TEMPERATURE]: 'Temperatura',
    [FEATURE_KEYS.TARGET_HEAT]: 'Consigna de calefacción',
    [FEATURE_KEYS.TARGET_COOL]: 'Consigna de refrigeración',
    [FEATURE_KEYS.MODE]: 'Modo',
    [FEATURE_KEYS.OPERATING_STATE]: 'Funcionamiento',
    [FEATURE_KEYS.FAN_MODE]: 'Ventilador',
    [FEATURE_KEYS.HUMIDITY]: 'Humedad',
  },
};

// Labels of the values (fan options, widget, trigger messages).
export const VALUE_LABELS = {
  en: {
    off: 'Off',
    heat: 'Heat',
    cool: 'Cool',
    auto: 'Auto',
    idle: 'Idle',
    heating: 'Heating',
    cooling: 'Cooling',
    fanAuto: 'Auto',
    fanOn: 'On',
    fanCirculate: 'Circulate',
  },
  fr: {
    off: 'Arrêt',
    heat: 'Chauffage',
    cool: 'Climatisation',
    auto: 'Auto',
    idle: 'Inactif',
    heating: 'Chauffe',
    cooling: 'Refroidit',
    fanAuto: 'Auto',
    fanOn: 'Marche',
    fanCirculate: 'Brassage',
  },
  de: {
    off: 'Aus',
    heat: 'Heizen',
    cool: 'Kühlen',
    auto: 'Auto',
    idle: 'Inaktiv',
    heating: 'Heizt',
    cooling: 'Kühlt',
    fanAuto: 'Auto',
    fanOn: 'An',
    fanCirculate: 'Umwälzen',
  },
  es: {
    off: 'Apagado',
    heat: 'Calefacción',
    cool: 'Refrigeración',
    auto: 'Auto',
    idle: 'Inactivo',
    heating: 'Calentando',
    cooling: 'Enfriando',
    fanAuto: 'Auto',
    fanOn: 'Encendido',
    fanCirculate: 'Circulación',
  },
};

const labels = (language) => VALUE_LABELS[language] ?? VALUE_LABELS.en;
export const namesFor = (language) => NAMES[language] ?? NAMES.en;

export const MODE_LABEL_KEYS = { 0: 'off', 1: 'heat', 2: 'cool', 3: 'auto' };
export const STATE_LABEL_KEYS = { 0: 'idle', 1: 'heating', 2: 'cooling' };
export const FAN_LABEL_KEYS = { 0: 'fanAuto', 1: 'fanCirculate', 2: 'fanOn' };

export const modeLabel = (tmode, language) => labels(language)[MODE_LABEL_KEYS[tmode]] ?? '?';
export const stateLabel = (tstate, language) => labels(language)[STATE_LABEL_KEYS[tstate]] ?? '?';
export const fanLabel = (fmode, language) => labels(language)[FAN_LABEL_KEYS[fmode]] ?? '?';

/** "Auto/Circulate" exists on the CT80 only (Home Assistant, openHAB). */
export const isCT80 = (model) => /^CT80/i.test(model ?? '');

/** "CT50 V1.94" → "CT50"; "CT80 Rev B2 V1.03" → "CT80". */
export const shortModel = (model) => (model ?? '').split(/\s+/)[0] || 'Radio Thermostat';

export const deviceIds = (gladys, uuid) => gladys.externalIds(DEVICE_TYPE, uuid);

/**
 * The discovered device of a thermostat.
 * @param {object} gladys
 * @param {{ uuid: string, model: string, name: string|null, host: string, hasHumidity: boolean }} info
 * @param {{ unit: string, language: string }} options
 */
export function buildDevice(gladys, info, { unit, language }) {
  const ids = deviceIds(gladys, info.uuid);
  const names = namesFor(language);
  const valueLabels = labels(language);
  const setpoint = SETPOINT_RANGE[unit];
  const sensor = SENSOR_RANGE[unit];
  const feature = (key, fields) => ({
    name: names[key],
    external_id: ids.feature(key),
    selector: ids.feature(key),
    has_feedback: false,
    ...fields,
  });
  const features = [
    feature(FEATURE_KEYS.TEMPERATURE, {
      category: 'temperature-sensor',
      type: 'decimal',
      unit,
      min: sensor.min,
      max: sensor.max,
      read_only: true,
    }),
    feature(FEATURE_KEYS.TARGET_HEAT, {
      category: 'thermostat',
      type: 'target-temperature',
      unit,
      min: setpoint.min,
      max: setpoint.max,
      step: 0.5,
      read_only: false,
      has_feedback: true,
    }),
    feature(FEATURE_KEYS.TARGET_COOL, {
      category: 'thermostat',
      type: 'target-temperature',
      unit,
      min: setpoint.min,
      max: setpoint.max,
      step: 0.5,
      read_only: false,
      has_feedback: true,
    }),
    feature(FEATURE_KEYS.MODE, {
      category: 'thermostat',
      type: 'mode',
      min: 0,
      max: 3,
      read_only: false,
      has_feedback: true,
    }),
    feature(FEATURE_KEYS.OPERATING_STATE, {
      category: 'thermostat',
      type: 'operating-state',
      min: 0,
      max: 2,
      read_only: true,
    }),
    feature(FEATURE_KEYS.FAN_MODE, {
      category: 'fan',
      type: 'mode',
      min: 0,
      max: 4,
      read_only: false,
      has_feedback: true,
      supported_options: [
        { value: fanToGladys(FMODE.AUTO), label: valueLabels.fanAuto, sort_order: 0 },
        ...(isCT80(info.model)
          ? [
              {
                value: fanToGladys(FMODE.CIRCULATE),
                label: valueLabels.fanCirculate,
                sort_order: 1,
              },
            ]
          : []),
        { value: fanToGladys(FMODE.ON), label: valueLabels.fanOn, sort_order: 2 },
      ],
    }),
  ];
  if (info.hasHumidity) {
    features.push(
      feature(FEATURE_KEYS.HUMIDITY, {
        category: 'humidity-sensor',
        type: 'decimal',
        unit: 'percent',
        min: 0,
        max: 100,
        read_only: true,
      }),
    );
  }
  const label = info.name ?? 'Radio Thermostat';
  return {
    name: `${label} (${shortModel(info.model)})`,
    external_id: ids.device,
    selector: ids.device,
    model: info.model || undefined,
    should_poll: false,
    params: [{ name: 'IP_ADDRESS', value: info.host }],
    features,
  };
}

/**
 * The states of the readings, `unitOf(featureKey)` giving the unit of each
 * temperature feature. Values the thermostat did not give are left out.
 * @param {object} readings { temp, tmode, tstate, fmode, heat, cool, humidity } (°F)
 */
export function statesOf(ids, readings, unitOf) {
  const states = [];
  const push = (key, state) => {
    if (typeof state === 'number' && Number.isFinite(state)) {
      states.push({ device_feature_external_id: ids.feature(key), state });
    }
  };
  if (typeof readings.temp === 'number') {
    push(FEATURE_KEYS.TEMPERATURE, sensorValue(readings.temp, unitOf(FEATURE_KEYS.TEMPERATURE)));
  }
  if (typeof readings.heat === 'number') {
    push(FEATURE_KEYS.TARGET_HEAT, setpointValue(readings.heat, unitOf(FEATURE_KEYS.TARGET_HEAT)));
  }
  if (typeof readings.cool === 'number') {
    push(FEATURE_KEYS.TARGET_COOL, setpointValue(readings.cool, unitOf(FEATURE_KEYS.TARGET_COOL)));
  }
  if (MODE_LABEL_KEYS[readings.tmode] !== undefined) {
    push(FEATURE_KEYS.MODE, readings.tmode);
  }
  if (STATE_LABEL_KEYS[readings.tstate] !== undefined) {
    // The thermostat may report the last stage while off: it does not run then.
    push(
      FEATURE_KEYS.OPERATING_STATE,
      readings.tmode === TMODE.OFF ? TSTATE.IDLE : readings.tstate,
    );
  }
  push(FEATURE_KEYS.FAN_MODE, fanToGladys(readings.fmode));
  if (typeof readings.humidity === 'number') {
    push(FEATURE_KEYS.HUMIDITY, readings.humidity);
  }
  return states;
}
