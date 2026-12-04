// -----------------------------------------------------------------------------
// Integration configuration: defaults (they mirror the `default` values of the
// manifest `config_schema`, see test/manifest.test.js) and normalization, so
// the rest of the code never deals with strings, blanks or `undefined`.
// -----------------------------------------------------------------------------

import { DEFAULT_PORT } from './radiotherm/client.js';
import { CELSIUS, UNITS } from './units.js';

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

// Seconds between two reads of every thermostat (`poll_interval` options).
export const POLL_INTERVALS = [30, 60, 120, 300];

export const DEFAULT_CONFIG = {
  hosts: '',
  poll_interval: '60',
  temperature_unit: CELSIUS,
  allow_control: false,
  setpoint_hold: false,
  language: 'fr',
};

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?::(\d{1,5}))?$/;
const MAX_HOSTS = 16;

/**
 * Parse the address list (commas, semicolons, spaces or new lines). IPv4
 * addresses only, with an optional port (a test thermostat).
 * @param {unknown} raw
 * @returns {{ hosts: Array<{ host: string, port: number }>, invalid: string[] }}
 */
export function parseHosts(raw) {
  const hosts = [];
  const invalid = [];
  const entries = typeof raw === 'string' ? raw.split(/[\s,;]+/) : [];
  for (const entry of entries) {
    const text = entry.trim();
    if (!text) {
      continue;
    }
    const match = text.match(IPV4);
    const port = match?.[5] === undefined ? DEFAULT_PORT : Number(match[5]);
    if (
      !match ||
      !match.slice(1, 5).every((part) => Number(part) <= 255) ||
      port < 1 ||
      port > 65535
    ) {
      invalid.push(text);
      continue;
    }
    // Leading zeros would make another string for the same address.
    const host = match.slice(1, 5).map(Number).join('.');
    if (
      !hosts.some((known) => known.host === host && known.port === port) &&
      hosts.length < MAX_HOSTS
    ) {
      hosts.push({ host, port });
    }
  }
  return { hosts, invalid };
}

const pick = (value, allowed, fallback) => {
  const number = Number(value);
  return allowed.includes(number) ? number : Number(fallback);
};

const bool = (value, fallback) => {
  if (typeof value === 'boolean') {
    return value;
  }
  if (value === 'true' || value === 1 || value === '1') {
    return true;
  }
  if (value === 'false' || value === 0 || value === '0') {
    return false;
  }
  return fallback;
};

/**
 * @param {Record<string, unknown>} raw the configuration returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const { hosts, invalid } = parseHosts(
    typeof source.hosts === 'string' ? source.hosts : DEFAULT_CONFIG.hosts,
  );
  return {
    hosts,
    invalidHosts: invalid,
    pollSeconds: pick(source.poll_interval, POLL_INTERVALS, DEFAULT_CONFIG.poll_interval),
    unit: UNITS.includes(source.temperature_unit)
      ? source.temperature_unit
      : DEFAULT_CONFIG.temperature_unit,
    allowControl: bool(source.allow_control, DEFAULT_CONFIG.allow_control),
    hold: bool(source.setpoint_hold, DEFAULT_CONFIG.setpoint_hold),
    language: LANGUAGES.includes(source.language) ? source.language : DEFAULT_CONFIG.language,
  };
}
