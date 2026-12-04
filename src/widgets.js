// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, Gladys 5.1+): `thermostat`.
//
// The Gladys device box has the setpoints, the mode and the fan as separate
// controls. The widget reads like the thermostat on the wall: the room
// temperature (and humidity on a CT80), what it does now (heating, cooling,
// idle), the setpoint that matters in the running mode, whether it follows
// its schedule or holds, and half-degree buttons on that setpoint (both in
// auto). The buttons only show when control is allowed in the configuration.
//
// Budget (8 components, 2 texts, 1 status, 4 buttons): a caption, up to two
// live tiles, one status list, up to four buttons. Every optional block has a
// setting to hide it.
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import {
  FEATURE_KEYS,
  TMODE,
  TSTATE,
  deviceIds,
  fanLabel,
  modeLabel,
  namesFor,
  stateLabel,
} from './devices.js';
import { WIDGET_KEY } from './hub.js';
import { ActionFailure, ERRORS, HOLD_TEXT } from './texts.js';

export const TEXT = {
  pick: {
    en: 'Choose a thermostat in the settings of this widget.',
    fr: 'Choisissez un thermostat dans les réglages de ce widget.',
    de: 'Wähle in den Einstellungen dieses Widgets ein Thermostat aus.',
    es: 'Elija un termostato en la configuración de este widget.',
  },
  unknown: {
    en: 'This thermostat is not known yet: check its IP address in the integration.',
    fr: "Ce thermostat est inconnu : vérifiez son adresse IP dans l'intégration.",
    de: 'Dieses Thermostat ist noch unbekannt: Prüfe seine IP-Adresse in der Integration.',
    es: 'Este termostato aún no es conocido: compruebe su dirección IP en la integración.',
  },
  unreachable: {
    en: 'not answering',
    fr: 'ne répond pas',
    de: 'antwortet nicht',
    es: 'no responde',
  },
  schedule: { en: 'Schedule', fr: 'Programme', de: 'Programm', es: 'Programa' },
  following: { en: 'Following', fr: 'Suivi', de: 'Aktiv', es: 'Activo' },
  override: { en: 'Temporary', fr: 'Temporaire', de: 'Vorübergehend', es: 'Temporal' },
  held: { en: 'Hold', fr: 'Maintien', de: 'Gehalten', es: 'Mantenida' },
  hold: { en: 'Hold', fr: 'Maintenir', de: 'Halten', es: 'Mantener' },
  resume: {
    en: 'Resume schedule',
    fr: 'Reprendre le prog.',
    de: 'Programm fortsetzen',
    es: 'Reanudar programa',
  },
  heatShort: { en: 'Heat', fr: 'Chauff.', de: 'Heizen', es: 'Calor' },
  coolShort: { en: 'Cool', fr: 'Clim.', de: 'Kühlen', es: 'Frío' },
  setpointSet: { en: 'Setpoint: ', fr: 'Consigne : ', de: 'Solltemperatur: ', es: 'Consigna: ' },
};

const t = (text, language) => text[language] ?? text.en;

function message(text, language) {
  return {
    ttl_seconds: 300,
    components: [{ type: 'text', variant: 'body', text: t(text, language) }],
  };
}

/** A boolean widget setting (the core may hand it as a string). */
const enabled = (settings, key, fallback) => {
  const value = settings?.[key];
  if (value === true || value === 'true') {
    return true;
  }
  if (value === false || value === 'false') {
    return false;
  }
  return fallback;
};

const number = (value, language) =>
  value.toLocaleString(language, { minimumFractionDigits: 0, maximumFractionDigits: 1 });

const STATE_COLORS = {
  [TSTATE.IDLE]: WIDGET_COLORS.NEUTRAL,
  [TSTATE.HEAT]: WIDGET_COLORS.WARNING,
  [TSTATE.COOL]: WIDGET_COLORS.INFO,
};

async function get(hub, { settings, language = 'en' }) {
  const record = settings?.device ? hub.resolveDevice(settings.device) : null;
  if (!record) {
    return message(settings?.device ? TEXT.unknown : TEXT.pick, language);
  }
  const readings = record.readings;
  const ids = deviceIds(hub.gladys, record.info.uuid);
  const names = namesFor(language);
  const reachable = record.reachable !== false;
  const created = hub.createdDevice(record);
  const has = (key) =>
    (created?.features ?? []).some((feature) => feature.external_id === ids.feature(key));

  const caption = [hub.label(record)];
  if (!reachable) {
    caption.push(t(TEXT.unreachable, language));
  }
  const components = [{ type: 'text', variant: 'caption', text: caption.join(' · ') }];
  if (has(FEATURE_KEYS.TEMPERATURE)) {
    components.push({
      type: 'value',
      device_feature: ids.feature(FEATURE_KEYS.TEMPERATURE),
      label: names[FEATURE_KEYS.TEMPERATURE],
      icon: 'thermometer',
    });
  }
  if (has(FEATURE_KEYS.HUMIDITY) && enabled(settings, 'show_humidity', true)) {
    components.push({
      type: 'value',
      device_feature: ids.feature(FEATURE_KEYS.HUMIDITY),
      label: names[FEATURE_KEYS.HUMIDITY],
      icon: 'droplet',
    });
  }
  if (readings.tmode === undefined) {
    return { ttl_seconds: 60, components };
  }

  const tmode = readings.tmode;
  const running = tmode === TMODE.OFF ? TSTATE.IDLE : readings.tstate;
  const items = [
    {
      label: names[FEATURE_KEYS.MODE],
      icon: 'settings',
      value: modeLabel(tmode, language),
      color: tmode === TMODE.OFF ? WIDGET_COLORS.NEUTRAL : WIDGET_COLORS.SUCCESS,
    },
    {
      label: names[FEATURE_KEYS.OPERATING_STATE],
      icon: running === TSTATE.COOL ? 'wind' : 'activity',
      value: stateLabel(running, language),
      color: STATE_COLORS[running] ?? WIDGET_COLORS.NEUTRAL,
    },
  ];
  const showHeat = tmode === TMODE.HEAT || tmode === TMODE.AUTO;
  const showCool = tmode === TMODE.COOL || tmode === TMODE.AUTO;
  if (showHeat && typeof readings.heat === 'number') {
    items.push({
      label: names[FEATURE_KEYS.TARGET_HEAT],
      icon: 'thermometer',
      value: hub.formatSetpoint(record, readings.heat, FEATURE_KEYS.TARGET_HEAT),
      color: WIDGET_COLORS.WARNING,
    });
  }
  if (showCool && typeof readings.cool === 'number') {
    items.push({
      label: names[FEATURE_KEYS.TARGET_COOL],
      icon: 'thermometer',
      value: hub.formatSetpoint(record, readings.cool, FEATURE_KEYS.TARGET_COOL),
      color: WIDGET_COLORS.INFO,
    });
  }
  if (tmode !== TMODE.OFF) {
    items.push({
      label: t(TEXT.schedule, language),
      icon: 'calendar',
      value: t(
        readings.hold === 1 ? TEXT.held : readings.override === 1 ? TEXT.override : TEXT.following,
        language,
      ),
      color: readings.hold === 1 ? WIDGET_COLORS.WARNING : WIDGET_COLORS.NEUTRAL,
    });
  }
  if (typeof readings.fmode === 'number') {
    items.push({
      label: names[FEATURE_KEYS.FAN_MODE],
      icon: 'wind',
      value: fanLabel(readings.fmode, language),
      color: readings.fstate === 1 ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.NEUTRAL,
    });
  }
  components.push({ type: 'status', items });

  if (!hub.config.allowControl || !reachable) {
    return { ttl_seconds: 60, components };
  }
  if (enabled(settings, 'show_setpoint_buttons', true)) {
    const pairs = [];
    if (showHeat) {
      pairs.push(['heat', TEXT.heatShort]);
    }
    if (showCool) {
      pairs.push(['cool', TEXT.coolShort]);
    }
    for (const [which, short] of pairs) {
      const unit = hub.unitOf(
        record,
        which === 'cool' ? FEATURE_KEYS.TARGET_COOL : FEATURE_KEYS.TARGET_HEAT,
      );
      const step = `${number(0.5, language)} °${unit === 'fahrenheit' ? 'F' : 'C'}`;
      const prefix = pairs.length > 1 ? `${t(short, language)} ` : '';
      components.push(
        {
          type: 'button',
          label: `${prefix}−${step}`,
          icon: 'minus',
          style: 'secondary',
          action: { key: `${which}_down` },
        },
        {
          type: 'button',
          label: `${prefix}+${step}`,
          icon: 'plus',
          style: 'secondary',
          action: { key: `${which}_up` },
        },
      );
    }
  }
  // In auto with four setpoint buttons, the budget leaves no room for it.
  const room = components.length < 8 && components.filter((c) => c.type === 'button').length < 4;
  if (tmode !== TMODE.OFF && room && enabled(settings, 'show_hold_button', false)) {
    components.push({
      type: 'button',
      label: t(readings.hold === 1 ? TEXT.resume : TEXT.hold, language),
      icon: readings.hold === 1 ? 'calendar' : 'lock',
      style: 'secondary',
      action: { key: 'hold' },
    });
  }
  return { ttl_seconds: 60, components };
}

const NUDGES = {
  heat_down: ['heat', -1],
  heat_up: ['heat', 1],
  cool_down: ['cool', -1],
  cool_up: ['cool', 1],
};

async function action(hub, { actionKey, settings }) {
  const device = settings?.device;
  if (!device) {
    throw new ActionFailure(TEXT.pick);
  }
  if (NUDGES[actionKey]) {
    const [which, steps] = NUDGES[actionKey];
    const { target, symbol } = await hub.nudgeSetpoint(device, which, steps);
    return {
      message: Object.fromEntries(
        Object.keys(TEXT.setpointSet).map((language) => [
          language,
          `${TEXT.setpointSet[language]}${number(target, language)} ${symbol}`,
        ]),
      ),
    };
  }
  if (actionKey === 'hold') {
    const record = hub.require(device);
    const hold = record.readings.hold !== 1;
    await hub.setHold(device, hold);
    return { message: hold ? HOLD_TEXT.on : HOLD_TEXT.off };
  }
  throw new ActionFailure(ERRORS.invalidValue);
}

export const WIDGETS = {
  [WIDGET_KEY]: { get, action },
};
