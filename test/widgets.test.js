// -----------------------------------------------------------------------------
// The dashboard widget: content valid for the core (budget, vocabulary), live
// tiles bound to features the device really has, buttons only with control,
// half-degree steps, the hold button, refusals in red.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { WIDGET_KEY } from '../src/hub.js';
import { FakeThermostat, allThermostats, createdWorld, deviceExternalId } from './helpers/world.js';

const content = async (world, settings, language = 'en') => {
  const ack = await world.fake.widgetGet(WIDGET_KEY, { settings, language, units: 'metric' });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  return ack.data.content;
};

const buttons = (body) => body.components.filter((c) => c.type === 'button');
const status = (body) =>
  body.components.find((c) => c.type === 'status').items.map((item) => [item.label, item.value]);

test('widget: valid for every thermostat and language, tiles bound to real features', async (t) => {
  const world = await createdWorld(t, { thermostats: await allThermostats() });
  for (const thermostat of world.fake.discoveredDevices) {
    const features = new Set(thermostat.features.map((feature) => feature.external_id));
    for (const language of ['en', 'fr', 'de', 'es']) {
      for (const settings of [
        { device: thermostat.external_id },
        { device: thermostat.external_id, show_hold_button: true },
      ]) {
        const body = await content(world, settings, language);
        assert.deepEqual(validateWidgetContent(body), [], `${thermostat.name} ${language}`);
        for (const component of body.components.filter((c) => c.device_feature)) {
          assert.ok(features.has(component.device_feature), component.device_feature);
        }
        const keys = body.components.filter((c) => c.action).map((c) => c.action.key);
        assert.equal(new Set(keys).size, keys.length, 'action keys are unique');
        assert.ok(body.components.length <= 8);
        assert.ok(buttons(body).length <= 4);
      }
    }
  }
});

test('widget: without a device, or an unknown one, says what to do', async (t) => {
  const world = await createdWorld(t);
  const empty = await content(world, {}, 'fr');
  assert.match(empty.components[0].text, /Choisissez un thermostat/);
  const unknown = await content(world, { device: 'ext:test-integration:thermostat:ffff' });
  assert.match(unknown.components[0].text, /not known yet/);
});

test('widget: what it does now, the setpoint of the mode, the schedule, the fan', async (t) => {
  const world = await createdWorld(t, { config: { language: 'fr' } });
  const body = await content(world, { device: deviceExternalId(world.gladys, 'ct50') }, 'fr');
  assert.deepEqual(status(body), [
    ['Mode', 'Chauffage'],
    ['Fonctionnement', 'Chauffe'],
    ['Consigne de chauffage', '20 °C'],
    ['Programme', 'Suivi'],
    ['Ventilation', 'Auto'],
  ]);
  assert.deepEqual(
    buttons(body).map((b) => b.label),
    ['−0,5 °C', '+0,5 °C'],
  );
});

test('widget: in auto, a pair of buttons per setpoint; humidity can be hidden', async (t) => {
  const world = await createdWorld(t, { thermostats: [await new FakeThermostat('ct80').start()] });
  const device = deviceExternalId(world.gladys, 'ct80');
  const body = await content(world, { device });
  assert.deepEqual(
    buttons(body).map((b) => b.action.key),
    ['heat_down', 'heat_up', 'cool_down', 'cool_up'],
  );
  assert.equal(body.components.filter((c) => c.type === 'value').length, 2);
  const hidden = await content(world, {
    device,
    show_humidity: false,
    show_setpoint_buttons: false,
  });
  assert.equal(hidden.components.filter((c) => c.type === 'value').length, 1);
  assert.deepEqual(buttons(hidden), []);
});

test('widget: no button while control is off', async (t) => {
  const world = await createdWorld(t, { config: { allow_control: false } });
  const body = await content(world, {
    device: deviceExternalId(world.gladys, 'ct50'),
    show_hold_button: true,
  });
  assert.deepEqual(buttons(body), []);
});

test('widget buttons: half a degree, then hold and resume', async (t) => {
  const world = await createdWorld(t);
  const [thermostat] = world.thermostats;
  const settings = { device: deviceExternalId(world.gladys, 'ct50'), show_hold_button: true };
  let ack = await world.fake.widgetAction(WIDGET_KEY, 'heat_up', {}, { settings });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.equal(ack.data.message.fr, 'Consigne : 20,5 °C');
  assert.deepEqual(thermostat.posts().at(-1), { tmode: 1, t_heat: 69 });

  ack = await world.fake.widgetAction(WIDGET_KEY, 'hold', {}, { settings });
  assert.equal(ack.success, true);
  assert.deepEqual(thermostat.posts().at(-1), { hold: 1 });
  const body = await content(world, settings);
  assert.ok(status(body).some(([label, value]) => label === 'Schedule' && value === 'Hold'));
  assert.equal(buttons(body).at(-1).label, 'Resume schedule');
  ack = await world.fake.widgetAction(WIDGET_KEY, 'hold', {}, { settings });
  assert.equal(ack.data.message.en, 'Back to the schedule of the thermostat.');
  assert.deepEqual(thermostat.posts().at(-1), { hold: 0 });
});

test('widget buttons: refusals are errors (red), never a green message', async (t) => {
  const world = await createdWorld(t);
  const [thermostat] = world.thermostats;
  const settings = { device: deviceExternalId(world.gladys, 'ct50') };
  thermostat.online = false;
  let ack = await world.fake.widgetAction(WIDGET_KEY, 'heat_down', {}, { settings });
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /ne répond pas/);
  ack = await world.fake.widgetAction(WIDGET_KEY, 'heat_down', {}, { settings: {} });
  assert.equal(ack.success, false);
  assert.ok(ack.error.es);
  await world.fake.configUpdated({ ...world.fake.config, allow_control: false });
  thermostat.online = true;
  ack = await world.fake.widgetAction(WIDGET_KEY, 'cool_up', {}, { settings });
  assert.equal(ack.success, false);
  assert.match(ack.error.en, /Control is off/);
});
