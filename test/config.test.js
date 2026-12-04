import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, normalizeConfig, parseHosts } from '../src/config.js';

test('config: defaults, read only, °C, one minute, French', () => {
  assert.deepEqual(normalizeConfig({}), {
    hosts: [],
    invalidHosts: [],
    pollSeconds: 60,
    unit: 'celsius',
    allowControl: false,
    hold: false,
    language: 'fr',
  });
  assert.deepEqual(normalizeConfig(DEFAULT_CONFIG), normalizeConfig({}));
});

test('config: the values of the form, strings included', () => {
  const config = normalizeConfig({
    hosts: '192.0.2.10, 192.0.2.11;192.0.2.10',
    poll_interval: '300',
    temperature_unit: 'fahrenheit',
    allow_control: 'true',
    setpoint_hold: true,
    language: 'de',
  });
  assert.deepEqual(config.hosts, [
    { host: '192.0.2.10', port: 80 },
    { host: '192.0.2.11', port: 80 },
  ]);
  assert.equal(config.pollSeconds, 300);
  assert.equal(config.unit, 'fahrenheit');
  assert.equal(config.allowControl, true);
  assert.equal(config.hold, true);
  assert.equal(config.language, 'de');
  assert.equal(normalizeConfig({ poll_interval: '7', temperature_unit: 'kelvin' }).unit, 'celsius');
});

test('config: addresses, ports, rejects', () => {
  assert.deepEqual(parseHosts('192.0.2.010:8080\n198.51.100.7 nope 300.1.1.1 192.0.2.1:0'), {
    hosts: [
      { host: '192.0.2.10', port: 8080 },
      { host: '198.51.100.7', port: 80 },
    ],
    invalid: ['nope', '300.1.1.1', '192.0.2.1:0'],
  });
  assert.deepEqual(parseHosts(undefined), { hosts: [], invalid: [] });
});
