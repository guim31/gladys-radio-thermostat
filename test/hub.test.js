// -----------------------------------------------------------------------------
// The integration against fake thermostats over real HTTP: discovery, states
// in both units, commands (to the half degree), refusals in the user's
// language, availability, the triggers, the restart.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FEATURE_KEYS } from '../src/devices.js';
import { TRIGGERS } from '../src/hub.js';
import { setpointValue, toFahrenheit } from '../src/units.js';
import {
  FakeThermostat,
  allThermostats,
  createAll,
  createWorld,
  createdWorld,
  deviceExternalId,
  featureId,
} from './helpers/world.js';

const state = (world, fixture, key) => world.fake.lastState(featureId(world.gladys, fixture, key));

const deviceOf = (world, fixture) =>
  world.fake.discoveredDevices.find(
    (device) => device.external_id === deviceExternalId(world.gladys, fixture),
  );

const setValue = (world, fixture, key, value) =>
  world.fake.setValue(
    deviceOf(world, fixture),
    { external_id: featureId(world.gladys, fixture, key) },
    value,
  );

test('discovery: one device per thermostat, named, with the features of its model', async (t) => {
  const world = await createdWorld(t, { thermostats: await allThermostats() });
  const byName = Object.fromEntries(world.fake.discoveredDevices.map((d) => [d.name, d]));
  assert.deepEqual(Object.keys(byName).sort(), [
    'Living room (CT50)',
    'Radio Thermostat (CT30)',
    'Upstairs (CT80)',
  ]);
  const keys = (device) => device.features.map((f) => f.external_id.split(':').pop());
  assert.ok(keys(byName['Upstairs (CT80)']).includes(FEATURE_KEYS.HUMIDITY));
  assert.ok(!keys(byName['Living room (CT50)']).includes(FEATURE_KEYS.HUMIDITY));
  const fan = (device) =>
    device.features.find((f) => f.external_id.endsWith(`:${FEATURE_KEYS.FAN_MODE}`));
  assert.deepEqual(
    fan(byName['Upstairs (CT80)']).supported_options.map((o) => o.value),
    [4, 1, 3],
  );
  assert.deepEqual(
    fan(byName['Living room (CT50)']).supported_options.map((o) => [o.value, o.label]),
    [
      [4, 'Auto'],
      [3, 'On'],
    ],
  );
  const living = byName['Living room (CT50)'];
  assert.equal(living.external_id, 'ext:test-integration:thermostat:5cdad4000a01');
  assert.equal(living.should_poll, false);
  assert.equal(living.model, 'CT50 V1.94');
  assert.deepEqual(living.params, [{ name: 'IP_ADDRESS', value: '127.0.0.1' }]);
  assert.deepEqual(world.fake.connectionStatus, { connected: true });
});

test('states in °C: room to the tenth, setpoints to the half degree, both setpoints', async (t) => {
  const world = await createdWorld(t, { thermostats: await allThermostats() });
  // CT50 in heat: 68.5 °F, setpoint 68 °F; the cool one from /tstat/ttemp.
  assert.equal(state(world, 'ct50', FEATURE_KEYS.TEMPERATURE), 20.3);
  assert.equal(state(world, 'ct50', FEATURE_KEYS.TARGET_HEAT), 20);
  assert.equal(state(world, 'ct50', FEATURE_KEYS.TARGET_COOL), 25.5);
  assert.equal(state(world, 'ct50', FEATURE_KEYS.MODE), 1);
  assert.equal(state(world, 'ct50', FEATURE_KEYS.OPERATING_STATE), 1);
  assert.equal(state(world, 'ct50', FEATURE_KEYS.FAN_MODE), 4);
  // CT80 in auto: both setpoints come from /tstat/ttemp; circulate; humidity.
  assert.equal(state(world, 'ct80', FEATURE_KEYS.TARGET_HEAT), 19);
  assert.equal(state(world, 'ct80', FEATURE_KEYS.TARGET_COOL), 24.5);
  assert.equal(state(world, 'ct80', FEATURE_KEYS.MODE), 3);
  assert.equal(state(world, 'ct80', FEATURE_KEYS.OPERATING_STATE), 2);
  assert.equal(state(world, 'ct80', FEATURE_KEYS.FAN_MODE), 1);
  assert.equal(state(world, 'ct80', FEATURE_KEYS.HUMIDITY), 41);
  // CT30 cooling, fan on.
  assert.equal(state(world, 'ct30', FEATURE_KEYS.TARGET_COOL), 25.5);
  assert.equal(state(world, 'ct30', FEATURE_KEYS.FAN_MODE), 3);
});

test('states in °F when configured so', async (t) => {
  const world = await createdWorld(t, { config: { temperature_unit: 'fahrenheit' } });
  assert.equal(state(world, 'ct50', FEATURE_KEYS.TEMPERATURE), 68.5);
  assert.equal(state(world, 'ct50', FEATURE_KEYS.TARGET_HEAT), 68);
  const feature = deviceOf(world, 'ct50').features.find((f) => f.unit);
  assert.equal(feature.unit, 'fahrenheit');
});

test('a device keeps the unit it was created with when the configuration changes', async (t) => {
  const world = await createdWorld(t);
  await world.fake.configUpdated({ ...world.fake.config, temperature_unit: 'fahrenheit' });
  await world.hub.idle();
  world.thermostats[0].tstat.temp = 71.6;
  await world.hub.pollAll();
  assert.equal(state(world, 'ct50', FEATURE_KEYS.TEMPERATURE), 22);
  // Discovery offers no "Update" to °F for a device created in °C.
  assert.ok(
    deviceOf(world, 'ct50')
      .features.filter((f) => f.unit && f.unit !== 'percent')
      .every((f) => f.unit === 'celsius'),
  );
});

test('setpoint in °C: sent in °F to the half degree, read back within 0.5 °C', async (t) => {
  const world = await createdWorld(t);
  const [thermostat] = world.thermostats;
  const ack = await setValue(world, 'ct50', FEATURE_KEYS.TARGET_HEAT, 21);
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.deepEqual(thermostat.posts().at(-1), { tmode: 1, t_heat: 70 });
  assert.equal(state(world, 'ct50', FEATURE_KEYS.TARGET_HEAT), 21);
  await world.hub.pollAll();
  assert.equal(thermostat.tstat.t_heat, 70);
  assert.equal(state(world, 'ct50', FEATURE_KEYS.TARGET_HEAT), 21);
  assert.equal(world.fake.sceneEvents.length, 0, 'own change, no trigger');
});

test('every half degree of the range survives the round trip, in both units', () => {
  for (const [unit, min, max] of [
    ['celsius', 5, 32],
    ['fahrenheit', 40, 90],
  ]) {
    for (let value = min; value <= max; value += 0.5) {
      const fahrenheit = toFahrenheit(value, unit);
      assert.equal(fahrenheit % 0.5, 0, `${value} ${unit} → ${fahrenheit} °F`);
      assert.ok(Math.abs(setpointValue(fahrenheit, unit) - value) <= 0.5, `${value} ${unit}`);
      assert.equal(setpointValue(fahrenheit, unit), value, `${value} ${unit} shown back`);
    }
  }
});

test('setpoint in °F, with the hold option', async (t) => {
  const world = await createdWorld(t, {
    config: { temperature_unit: 'fahrenheit', setpoint_hold: true },
  });
  const ack = await setValue(world, 'ct50', FEATURE_KEYS.TARGET_HEAT, 70.5);
  assert.equal(ack.success, true);
  assert.deepEqual(world.thermostats[0].posts().at(-1), { tmode: 1, t_heat: 70.5, hold: 1 });
  assert.equal(world.thermostats[0].tstat.hold, 1);
});

test('commands are refused while control is off, and the real value is shown again', async (t) => {
  const world = await createdWorld(t, { config: { allow_control: false } });
  const ack = await setValue(world, 'ct50', FEATURE_KEYS.TARGET_HEAT, 23);
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /pilotage est désactivé/);
  assert.match(ack.error.de, /Steuerung ist aus/);
  assert.deepEqual(world.thermostats[0].posts(), []);
  assert.equal(state(world, 'ct50', FEATURE_KEYS.TARGET_HEAT), 20);
});

test('setpoint refusals: out of range, thermostat off, setpoint of the other mode', async (t) => {
  const world = await createdWorld(t);
  const [thermostat] = world.thermostats;
  let ack = await setValue(world, 'ct50', FEATURE_KEYS.TARGET_HEAT, 35);
  assert.equal(ack.success, false);
  assert.equal(ack.error.fr, 'Consigne hors limites : 5 à 32 °C.');
  ack = await setValue(world, 'ct50', FEATURE_KEYS.TARGET_COOL, 24);
  assert.equal(ack.success, false);
  assert.match(ack.error.en, /not used in the current mode/);
  thermostat.tstat.tmode = 0;
  await world.hub.pollAll();
  ack = await setValue(world, 'ct50', FEATURE_KEYS.TARGET_HEAT, 20);
  assert.equal(ack.success, false);
  assert.match(ack.error.es, /apagado/);
  assert.deepEqual(thermostat.posts(), []);
});

test('in auto, each setpoint is sent with the auto mode, never switching it', async (t) => {
  const world = await createdWorld(t, { thermostats: [await new FakeThermostat('ct80').start()] });
  const [thermostat] = world.thermostats;
  assert.equal((await setValue(world, 'ct80', FEATURE_KEYS.TARGET_COOL, 25)).success, true);
  assert.deepEqual(thermostat.posts().at(-1), { tmode: 3, t_cool: 77 });
  assert.equal(thermostat.tstat.tmode, 3);
  assert.equal((await setValue(world, 'ct80', FEATURE_KEYS.TARGET_HEAT, 18.5)).success, true);
  assert.deepEqual(thermostat.posts().at(-1), { tmode: 3, t_heat: 65.5 });
});

test('mode: heat and cool carry the known setpoint, off stops the running state', async (t) => {
  const world = await createdWorld(t);
  const [thermostat] = world.thermostats;
  assert.equal((await setValue(world, 'ct50', FEATURE_KEYS.MODE, 2)).success, true);
  assert.deepEqual(thermostat.posts().at(-1), { tmode: 2, t_cool: 78 });
  assert.equal((await setValue(world, 'ct50', FEATURE_KEYS.MODE, 0)).success, true);
  assert.deepEqual(thermostat.posts().at(-1), { tmode: 0 });
  assert.equal(state(world, 'ct50', FEATURE_KEYS.OPERATING_STATE), 0);
  const bad = await setValue(world, 'ct50', FEATURE_KEYS.MODE, 7);
  assert.equal(bad.success, false);
  assert.ok(bad.error.fr);
});

test('fan: on and auto everywhere, circulate on the CT80 only', async (t) => {
  const world = await createdWorld(t, { thermostats: await allThermostats() });
  const ct50 = world.thermostats.find((f) => f.fixture === 'ct50');
  const ct80 = world.thermostats.find((f) => f.fixture === 'ct80');
  assert.equal((await setValue(world, 'ct50', FEATURE_KEYS.FAN_MODE, 3)).success, true);
  assert.deepEqual(ct50.posts().at(-1), { fmode: 2 });
  const refused = await setValue(world, 'ct50', FEATURE_KEYS.FAN_MODE, 1);
  assert.equal(refused.success, false);
  assert.equal(refused.error.fr, 'Valeur refusée par le thermostat.');
  assert.equal((await setValue(world, 'ct80', FEATURE_KEYS.FAN_MODE, 4)).success, true);
  assert.deepEqual(ct80.posts().at(-1), { fmode: 0 });
  assert.equal((await setValue(world, 'ct80', FEATURE_KEYS.FAN_MODE, 1)).success, true);
  assert.deepEqual(ct80.posts().at(-1), { fmode: 1 });
});

test('a thermostat that refuses or does not answer: the error in the four languages', async (t) => {
  const world = await createdWorld(t);
  const [thermostat] = world.thermostats;
  thermostat.refuse = 1;
  let ack = await setValue(world, 'ct50', FEATURE_KEYS.TARGET_HEAT, 22);
  assert.equal(ack.success, false);
  assert.equal(ack.error.fr, 'Le thermostat a refusé la commande.');
  thermostat.online = false;
  ack = await setValue(world, 'ct50', FEATURE_KEYS.TARGET_HEAT, 22);
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /ne répond pas/);
  assert.equal(state(world, 'ct50', FEATURE_KEYS.TARGET_HEAT), 20);
});

test('a busy thermostat (-1 values) is read again later, without any state', async (t) => {
  const world = await createdWorld(t);
  const [thermostat] = world.thermostats;
  const before = world.fake.states.length;
  thermostat.busy = true;
  await world.hub.pollAll();
  await world.hub.pollAll();
  await world.hub.pollAll();
  await world.hub.pollAll();
  assert.equal(world.fake.states.length, before);
  assert.equal(world.hub.records.values().next().value.reachable, true, 'busy is not gone');
  thermostat.busy = false;
  thermostat.tstat.temp = 70;
  await world.hub.pollAll();
  assert.equal(state(world, 'ct50', FEATURE_KEYS.TEMPERATURE), 21.1);
});

test('"Thermostat not answering": after three failed reads, once, and again after a return', async (t) => {
  const world = await createdWorld(t);
  const [thermostat] = world.thermostats;
  thermostat.online = false;
  for (let read = 0; read < 5; read += 1) {
    await world.hub.pollAll();
  }
  await world.hub.idle();
  const offline = () => world.fake.sceneEvents.filter((e) => e.key === TRIGGERS.OFFLINE);
  assert.equal(offline().length, 1);
  assert.deepEqual(Object.keys(offline()[0].data).sort(), ['device', 'host', 'message']);
  assert.equal(offline()[0].data.device, deviceExternalId(world.gladys, 'ct50'));
  assert.equal(
    offline()[0].data.message,
    `Living room (CT50) no longer answers at ${thermostat.address}.`,
  );
  assert.equal(world.fake.connectionStatus.connected, false);
  assert.match(world.fake.connectionStatus.message.fr, /Aucun thermostat ne répond/);

  thermostat.online = true;
  await world.hub.pollAll();
  assert.deepEqual(world.fake.connectionStatus, { connected: true });
  thermostat.online = false;
  for (let read = 0; read < 3; read += 1) {
    await world.hub.pollAll();
  }
  await world.hub.idle();
  assert.equal(offline().length, 2);
});

test('"Changed on the thermostat": its buttons, not Gladys, not its schedule', async (t) => {
  const world = await createdWorld(t, { config: { language: 'fr' } });
  const [thermostat] = world.thermostats;
  const changes = () => world.fake.sceneEvents.filter((e) => e.key === TRIGGERS.CHANGED);

  // The schedule moves the setpoint (no override): nothing.
  thermostat.tstat.t_heat = 66;
  await world.hub.pollAll();
  assert.equal(changes().length, 0);
  assert.equal(state(world, 'ct50', FEATURE_KEYS.TARGET_HEAT), 19);

  // Someone turns the dial: a temporary override.
  thermostat.tstat.t_heat = 71.5;
  thermostat.tstat.override = 1;
  await world.hub.pollAll();
  await world.hub.idle();
  assert.equal(changes().length, 1);
  assert.deepEqual(changes()[0].data, {
    device: deviceExternalId(world.gladys, 'ct50'),
    changed: 'heat-setpoint',
    previous: '19',
    current: '22',
    message: 'Living room (CT50): Consigne de chauffage modifiée, 19 °C → 22 °C',
  });

  // Mode changed at the thermostat.
  thermostat.tstat.tmode = 0;
  await world.hub.pollAll();
  await world.hub.idle();
  assert.equal(changes().length, 2);
  assert.equal(changes()[1].data.message, 'Living room (CT50): Mode modifié, Chauffage → Arrêt');

  // Gladys' own command: nothing, even read a few minutes later.
  assert.equal((await setValue(world, 'ct50', FEATURE_KEYS.MODE, 1)).success, true);
  world.clock.advance(60_000);
  await world.hub.pollAll();
  await world.hub.idle();
  assert.equal(changes().length, 2);
});

test('restart: the thermostats already seen are published before they answer', async (t) => {
  const first = await createWorld();
  await createAll(first);
  const address = first.thermostats[0].address;
  const device = first.fake.discoveredDevices[0];
  await first.close();

  const offline = new FakeThermostat('ct50');
  offline.online = false;
  const world = await createWorld({
    thermostats: [offline],
    config: { hosts: address },
    created: [device],
    dataDir: first.dataDir,
  });
  t.after(() => world.close());
  assert.deepEqual(
    world.fake.discoveredDevices.map((d) => d.name),
    ['Living room (CT50)'],
  );
});

test('"Check the thermostats": green with the answers, red when none answers', async (t) => {
  const world = await createdWorld(t);
  let ack = await world.fake.action('check', {});
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.match(ack.data.message.fr, /1 adresse\(s\), 1 répondent : Living room \(CT50\)/);
  world.thermostats[0].online = false;
  ack = await world.fake.action('check', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /ne répond pas/);
  assert.match(ack.error.en, /Control on/);

  await world.fake.configUpdated({ ...world.fake.config, hosts: '' });
  ack = await world.fake.action('check', {});
  assert.equal(ack.success, false);
  assert.equal(ack.error.en, 'No IP address in the configuration.');
  assert.match(world.fake.connectionStatus.message.en, /Enter the IP address/);
});

test('scene action "Hold or resume the schedule"', async (t) => {
  const world = await createdWorld(t);
  const [thermostat] = world.thermostats;
  const device = deviceExternalId(world.gladys, 'ct50');
  let ack = await world.fake.sceneAction('set_hold', { device, state: 'hold' });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.deepEqual(thermostat.posts().at(-1), { hold: 1 });
  thermostat.tstat.override = 1;
  ack = await world.fake.sceneAction('set_hold', { device, state: 'schedule' });
  assert.equal(ack.success, true);
  assert.deepEqual(thermostat.posts().at(-1), { hold: 0 });
  assert.equal(thermostat.tstat.override, 0);

  ack = await world.fake.sceneAction('set_hold', {
    device: 'ext:test-integration:thermostat:ffffffffffff',
    state: 'hold',
  });
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /inconnu/);
  ack = await world.fake.sceneAction('set_hold', { device, state: 'maybe' });
  assert.equal(ack.success, false);
  assert.ok(ack.error.de);
});

test('scene action refused while control is off', async (t) => {
  const world = await createdWorld(t, { config: { allow_control: false } });
  const ack = await world.fake.sceneAction('set_hold', {
    device: deviceExternalId(world.gladys, 'ct50'),
    state: 'hold',
  });
  assert.equal(ack.success, false);
  assert.match(ack.error.es, /control está desactivado/);
  assert.deepEqual(world.thermostats[0].posts(), []);
});

test('adding the device in Gladys publishes all its states and refreshes the widget', async (t) => {
  const world = await createWorld();
  t.after(() => world.close());
  assert.equal(world.fake.states.length, 0, 'nothing before the device exists');
  await createAll(world);
  assert.equal(state(world, 'ct50', FEATURE_KEYS.TEMPERATURE), 20.3);
  assert.ok(world.fake.widgetRefreshes.includes('thermostat'));
});

test('a setpoint is built from the mode read now, not from the last poll', async (t) => {
  const world = await createdWorld(t);
  const [thermostat] = world.thermostats;
  // Switched off at the wall since the last read: refused, nothing sent.
  thermostat.tstat.tmode = 0;
  let ack = await setValue(world, 'ct50', FEATURE_KEYS.TARGET_HEAT, 21);
  assert.equal(ack.success, false);
  assert.match(ack.error.en, /off: choose a mode first/);
  // Switched to cool at the wall: a heat setpoint is refused, the mode stays.
  thermostat.tstat.tmode = 2;
  ack = await setValue(world, 'ct50', FEATURE_KEYS.TARGET_HEAT, 21);
  assert.equal(ack.success, false);
  assert.deepEqual(thermostat.posts(), []);
  assert.equal(thermostat.tstat.tmode, 2);
});

test('a mode change carries the setpoint read now, not an old one', async (t) => {
  const world = await createdWorld(t);
  const [thermostat] = world.thermostats;
  thermostat.tstat.t_cool = 80;
  assert.equal((await setValue(world, 'ct50', FEATURE_KEYS.MODE, 2)).success, true);
  assert.deepEqual(thermostat.posts().at(-1), { tmode: 2, t_cool: 80 });
});

test('another thermostat at a known address is identified again, never mixed up', async (t) => {
  const first = await createWorld();
  await createAll(first);
  const address = first.thermostats[0].address;
  const [host, port] = address.split(':');
  const ct50 = first.fake.discoveredDevices[0];
  await first.close();

  const other = await new FakeThermostat('ct80').start(Number(port), host);
  const world = await createWorld({
    thermostats: [other],
    config: { hosts: address },
    created: [ct50],
    dataDir: first.dataDir,
  });
  t.after(() => world.close());
  assert.deepEqual(
    world.fake.discoveredDevices.map((d) => d.name),
    ['Upstairs (CT80)'],
  );
  assert.equal(state(world, 'ct50', FEATURE_KEYS.TEMPERATURE), undefined);
  const ack = await world.fake.setValue(
    ct50,
    { external_id: featureId(world.gladys, 'ct50', FEATURE_KEYS.MODE) },
    0,
  );
  assert.equal(ack.success, false);
  assert.deepEqual(other.posts(), []);
});

test('widget nudge: refused, not clamped, from a setpoint outside the range', async (t) => {
  const world = await createdWorld(t, { config: { temperature_unit: 'fahrenheit' } });
  const [thermostat] = world.thermostats;
  thermostat.tstat.tmode = 2;
  thermostat.tstat.t_cool = 93;
  const ack = await world.fake.widgetAction(
    'thermostat',
    'cool_up',
    {},
    { settings: { device: deviceExternalId(world.gladys, 'ct50') } },
  );
  assert.equal(ack.success, false);
  assert.match(ack.error.en, /out of range: 40 to 90 °F/);
  assert.deepEqual(thermostat.posts(), []);
  const back = await world.fake.widgetAction(
    'thermostat',
    'cool_down',
    {},
    { settings: { device: deviceExternalId(world.gladys, 'ct50') } },
  );
  assert.equal(back.success, true, JSON.stringify(back.error));
  assert.deepEqual(thermostat.posts().at(-1), { tmode: 2, t_cool: 90 });
});

test('two quick nudges make a whole degree', async (t) => {
  const world = await createdWorld(t);
  const settings = { settings: { device: deviceExternalId(world.gladys, 'ct50') } };
  await Promise.all([
    world.fake.widgetAction('thermostat', 'heat_up', {}, settings),
    world.fake.widgetAction('thermostat', 'heat_up', {}, settings),
  ]);
  assert.equal(state(world, 'ct50', FEATURE_KEYS.TARGET_HEAT), 21);
});

test('a read still running is not queued again by the timer', async (t) => {
  const world = await createdWorld(t);
  const [thermostat] = world.thermostats;
  thermostat.delayMs = 100;
  const reads = t.mock.method(world.hub, 'read');
  await Promise.all([world.hub.pollAll(), world.hub.pollAll(), world.hub.pollAll()]);
  assert.equal(reads.mock.callCount(), 1);
});

test('a command never reaches another thermostat that took the address', async (t) => {
  const world = await createdWorld(t);
  const [ct50] = world.thermostats;
  const device = deviceOf(world, 'ct50');
  const [host, port] = ct50.address.split(':');
  ct50.online = false;
  for (let read = 0; read < 3; read += 1) {
    await world.hub.pollAll();
  }
  await ct50.stop();
  const ct80 = await new FakeThermostat('ct80').start(Number(port), host);
  t.after(() => ct80.stop());
  for (const [key, value] of [
    [FEATURE_KEYS.TARGET_HEAT, 25],
    [FEATURE_KEYS.FAN_MODE, 3],
  ]) {
    const ack = await world.fake.setValue(
      device,
      { external_id: featureId(world.gladys, 'ct50', key) },
      value,
    );
    assert.equal(ack.success, false, key);
  }
  assert.deepEqual(ct80.posts(), []);
});
