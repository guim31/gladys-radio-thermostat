// -----------------------------------------------------------------------------
// Texts the integration sends to Gladys outside the widget (src/widgets.js):
// connection status, errors of the commands, the "Check the thermostats"
// report, the trigger messages. Four languages, the four of the Gladys
// interface; German says "du", Spanish "usted". test/i18n.test.js checks every
// table.
// -----------------------------------------------------------------------------

import { fanLabel, modeLabel } from './devices.js';

/**
 * An error Gladys shows in red, in the user's language: the handlers throw it
 * for every failure, and only return real successes (shown in green).
 */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

export const INIT_FAILED = {
  en: 'Initialization failed, check the integration logs.',
  fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
  de: 'Initialisierung fehlgeschlagen, sieh dir die Protokolle der Integration an.',
  es: 'La inicialización ha fallado, consulte los registros de la integración.',
};

// Shown by Gladys under the integration name when it is not connected.
export const CONNECTION_TEXT = {
  noHost: {
    en: 'Enter the IP address of your thermostats in the configuration.',
    fr: "Saisissez l'adresse IP de vos thermostats dans la configuration.",
    de: 'Gib die IP-Adresse deiner Thermostate in der Konfiguration ein.',
    es: 'Introduzca la dirección IP de sus termostatos en la configuración.',
  },
  noAnswer: {
    en: 'No thermostat answers. Check its IP address and its Wi-Fi.',
    fr: 'Aucun thermostat ne répond. Vérifiez son adresse IP et son Wi-Fi.',
    de: 'Kein Thermostat antwortet. Prüfe seine IP-Adresse und sein WLAN.',
    es: 'Ningún termostato responde. Compruebe su dirección IP y su wifi.',
  },
};

export const ERRORS = {
  controlDisabled: {
    en: 'Control is off: enable "Allow Gladys to control the thermostats" in the configuration.',
    fr: 'Le pilotage est désactivé : activez « Autoriser Gladys à piloter les thermostats » dans la configuration.',
    de: 'Die Steuerung ist aus: Aktiviere „Gladys darf die Thermostate steuern“ in der Konfiguration.',
    es: 'El control está desactivado: active «Permitir que Gladys controle los termostatos» en la configuración.',
  },
  unknownDevice: {
    en: 'This thermostat is not known: check its IP address in the configuration.',
    fr: 'Ce thermostat est inconnu : vérifiez son adresse IP dans la configuration.',
    de: 'Dieses Thermostat ist unbekannt: Prüfe seine IP-Adresse in der Konfiguration.',
    es: 'Este termostato no es conocido: compruebe su dirección IP en la configuración.',
  },
  noDevice: {
    en: 'Choose a thermostat.',
    fr: 'Choisissez un thermostat.',
    de: 'Wähle ein Thermostat aus.',
    es: 'Elija un termostato.',
  },
  unreachable: {
    en: 'The thermostat does not answer. Try again in a moment.',
    fr: 'Le thermostat ne répond pas. Réessayez dans un instant.',
    de: 'Das Thermostat antwortet nicht. Versuche es gleich noch einmal.',
    es: 'El termostato no responde. Vuelva a intentarlo en un momento.',
  },
  refused: {
    en: 'The thermostat refused the command.',
    fr: 'Le thermostat a refusé la commande.',
    de: 'Das Thermostat hat den Befehl abgelehnt.',
    es: 'El termostato ha rechazado la orden.',
  },
  thermostatOff: {
    en: 'The thermostat is off: choose a mode first.',
    fr: "Le thermostat est à l'arrêt : choisissez d'abord un mode.",
    de: 'Das Thermostat ist aus: Wähle zuerst einen Modus.',
    es: 'El termostato está apagado: elija primero un modo.',
  },
  notInAuto: {
    en: 'This setpoint is not used in the current mode.',
    fr: 'Cette consigne ne sert pas dans le mode actuel.',
    de: 'Diese Solltemperatur wird im aktuellen Modus nicht verwendet.',
    es: 'Esta consigna no se usa en el modo actual.',
  },
  invalidValue: {
    en: 'Value not accepted by the thermostat.',
    fr: 'Valeur refusée par le thermostat.',
    de: 'Wert vom Thermostat nicht angenommen.',
    es: 'Valor no aceptado por el termostato.',
  },
};

/** "Setpoint out of range: 5 to 32 °C." */
export const outOfRange = (min, max, symbol) => ({
  en: `Setpoint out of range: ${min} to ${max} ${symbol}.`,
  fr: `Consigne hors limites : ${min} à ${max} ${symbol}.`,
  de: `Solltemperatur außerhalb des Bereichs: ${min} bis ${max} ${symbol}.`,
  es: `Consigna fuera de rango: de ${min} a ${max} ${symbol}.`,
});

export const HOLD_TEXT = {
  on: {
    en: 'Setpoint held until you resume the schedule.',
    fr: "Consigne maintenue jusqu'à la reprise du programme.",
    de: 'Solltemperatur gehalten, bis du das Programm fortsetzt.',
    es: 'Consigna mantenida hasta que reanude el programa.',
  },
  off: {
    en: 'Back to the schedule of the thermostat.',
    fr: 'Retour au programme du thermostat.',
    de: 'Zurück zum Programm des Thermostats.',
    es: 'Vuelta al programa del termostato.',
  },
};

// What changed on the thermostat itself (values of the `changed` variable and
// of the trigger filter: permanent).
export const CHANGE_ITEMS = ['mode', 'heat-setpoint', 'cool-setpoint', 'fan'];

export const CHANGE_TEXT = {
  en: {
    mode: 'Mode changed',
    'heat-setpoint': 'Heating setpoint changed',
    'cool-setpoint': 'Cooling setpoint changed',
    fan: 'Fan changed',
  },
  fr: {
    mode: 'Mode modifié',
    'heat-setpoint': 'Consigne de chauffage modifiée',
    'cool-setpoint': 'Consigne de climatisation modifiée',
    fan: 'Ventilation modifiée',
  },
  de: {
    mode: 'Modus geändert',
    'heat-setpoint': 'Heiz-Solltemperatur geändert',
    'cool-setpoint': 'Kühl-Solltemperatur geändert',
    fan: 'Lüfter geändert',
  },
  es: {
    mode: 'Modo cambiado',
    'heat-setpoint': 'Consigna de calefacción cambiada',
    'cool-setpoint': 'Consigna de refrigeración cambiada',
    fan: 'Ventilador cambiado',
  },
};

const tableFor = (table, language) => table[language] ?? table.en;

/**
 * "Living room (CT50): Heating setpoint changed, 20 → 22 °C".
 * `from`/`to` are the API values (°F for a setpoint, codes otherwise).
 */
export function changeMessage(deviceLabel, item, from, to, language, formatSetpoint) {
  const text = tableFor(CHANGE_TEXT, language)[item];
  const show = (value) => {
    if (item === 'mode') {
      return modeLabel(value, language);
    }
    if (item === 'fan') {
      return fanLabel(value, language);
    }
    return formatSetpoint(value);
  };
  const before = from === null || from === undefined ? '' : `${show(from)} → `;
  return `${deviceLabel}: ${text}, ${before}${show(to)}`;
}

export const OFFLINE_TEXT = {
  en: (label, host) => `${label} no longer answers at ${host}.`,
  fr: (label, host) => `${label} ne répond plus à l'adresse ${host}.`,
  de: (label, host) => `${label} antwortet nicht mehr unter ${host}.`,
  es: (label, host) => `${label} ya no responde en ${host}.`,
};

/** One multi-language text from a table of functions. */
export const render = (table, ...args) =>
  Object.fromEntries(Object.entries(table).map(([language, fn]) => [language, fn(...args)]));

// The pieces of the "Check the thermostats" report, one table per language.
export const CHECK_TEXT = {
  en: {
    none: 'No IP address in the configuration.',
    count: (total, reachable) => `${total} address(es), ${reachable} answering:`,
    unreachable: 'not answering',
    ignored: (list) => `Ignored addresses: ${list}.`,
    control: (allowed) => (allowed ? 'Control on.' : 'Control off (read only).'),
  },
  fr: {
    none: 'Aucune adresse IP dans la configuration.',
    count: (total, reachable) => `${total} adresse(s), ${reachable} répondent :`,
    unreachable: 'ne répond pas',
    ignored: (list) => `Adresses ignorées : ${list}.`,
    control: (allowed) => (allowed ? 'Pilotage activé.' : 'Pilotage désactivé (lecture seule).'),
  },
  de: {
    none: 'Keine IP-Adresse in der Konfiguration.',
    count: (total, reachable) => `${total} Adresse(n), davon ${reachable} erreichbar:`,
    unreachable: 'antwortet nicht',
    ignored: (list) => `Ignorierte Adressen: ${list}.`,
    control: (allowed) => (allowed ? 'Steuerung an.' : 'Steuerung aus (nur lesen).'),
  },
  es: {
    none: 'No hay ninguna dirección IP en la configuración.',
    count: (total, reachable) => `${total} dirección(es), ${reachable} responden:`,
    unreachable: 'no responde',
    ignored: (list) => `Direcciones ignoradas: ${list}.`,
    control: (allowed) => (allowed ? 'Control activado.' : 'Control desactivado (solo lectura).'),
  },
};

const MAX_LISTED = 6;

/**
 * The report shown under the "Check the thermostats" button, in every
 * language.
 * @param {{ hosts: Array<{ host: string, label: string|null, reachable: boolean,
 *   temperature: string|null }>, invalidHosts: string[], allowControl: boolean }} summary
 */
export function checkMessage(summary) {
  return Object.fromEntries(
    Object.entries(CHECK_TEXT).map(([language, text]) => {
      const lines = [];
      if (summary.hosts.length === 0) {
        lines.push(text.none);
      } else {
        const reachable = summary.hosts.filter((entry) => entry.reachable).length;
        lines.push(text.count(summary.hosts.length, reachable));
        const list = summary.hosts.slice(0, MAX_LISTED).map((entry) => {
          const name = entry.label ? `${entry.label} ` : '';
          const detail = entry.reachable
            ? entry.temperature
              ? ` (${entry.temperature})`
              : ''
            : ` (${text.unreachable})`;
          return `${name}${entry.host}${detail}`;
        });
        lines.push(`${list.join(', ')}${summary.hosts.length > MAX_LISTED ? '…' : '.'}`);
        lines.push(text.control(summary.allowControl));
      }
      if (summary.invalidHosts.length > 0) {
        lines.push(text.ignored(summary.invalidHosts.slice(0, 3).join(', ')));
      }
      return [language, lines.join(' ')];
    }),
  );
}
