// -----------------------------------------------------------------------------
// What the container writes at the default level (info): the life of the
// thermostats and of Gladys, never one line per reading, and a repeated
// failure once. Also: the hub reads the thermostats by its own timer, without
// onPoll.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GladysApiError } from '@gladysassistant/integration-sdk';
import { FEATURE_KEYS } from '../src/devices.js';
import { FakeThermostat, createWorld, createdWorld, featureId } from './helpers/world.js';

/** Everything written on stdout and stderr while `fn` runs, at `level`. */
async function capture(t, fn, level = 'info') {
  const lines = [];
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = level;
  // Only the logger's lines ("[2026-...Z] [INFO] ..."); the rest (the test
  // reporter writes on stdout too) goes through.
  const original = { stdout: process.stdout.write, stderr: process.stderr.write };
  const writer = (stream) =>
    function write(chunk, ...rest) {
      const text = String(chunk);
      if (/^\[\d{4}-/.test(text)) {
        lines.push(...text.split('\n').filter(Boolean));
        return true;
      }
      return original[stream].call(process[stream], chunk, ...rest);
    };
  const stdout = t.mock.method(process.stdout, 'write', writer('stdout'));
  const stderr = t.mock.method(process.stderr, 'write', writer('stderr'));
  try {
    await fn();
  } finally {
    stdout.mock.restore();
    stderr.mock.restore();
    process.env.LOG_LEVEL = previous;
  }
  return lines;
}

const lastState = (world, key) => world.fake.lastState(featureId(world.gladys, 'ct50', key));

test('logs: normal reads, with changes, write nothing at the info level', async (t) => {
  const world = await createdWorld(t);
  const [thermostat] = world.thermostats;
  const lines = await capture(t, async () => {
    for (const temp of [68, 68.5, 69, 69]) {
      thermostat.tstat.temp = temp;
      await world.hub.pollAll();
    }
    thermostat.busy = true;
    await world.hub.pollAll();
  });
  assert.equal(lastState(world, FEATURE_KEYS.TEMPERATURE), 20.6);
  assert.deepEqual(lines, []);
});

test('logs: a command from the user is one line', async (t) => {
  const world = await createdWorld(t, { config: { language: 'de' } });
  const device = world.fake.discoveredDevices[0];
  const lines = await capture(t, async () => {
    await world.fake.setValue(
      device,
      { external_id: featureId(world.gladys, 'ct50', FEATURE_KEYS.TARGET_HEAT) },
      21.5,
    );
  });
  assert.equal(lines.length, 1, lines.join('\n'));
  assert.match(lines[0], /\[INFO\].*Living room \(CT50\): heating setpoint set to 21.5 °C/);
});

test('logs: Gladys refusing the states is said once, and its return once', async (t) => {
  const world = await createdWorld(t);
  const [thermostat] = world.thermostats;
  const refusal = t.mock.method(world.gladys, 'publishChangedStates', async () => {
    throw new GladysApiError(503, 'SERVICE_UNAVAILABLE', 'Gladys is restarting');
  });
  const failing = await capture(t, async () => {
    for (const temp of [70, 71, 72, 73]) {
      thermostat.tstat.temp = temp;
      await world.hub.pollAll();
    }
  });
  assert.equal(failing.length, 1, failing.join('\n'));
  assert.match(failing[0], /\[WARN\].*Gladys does not take the thermostat updates/);

  refusal.mock.restore();
  const back = await capture(t, async () => {
    await world.hub.pollAll();
    await world.hub.pollAll();
  });
  assert.equal(back.length, 1, back.join('\n'));
  assert.match(back[0], /\[INFO\].*Gladys takes the thermostat updates again/);
  assert.equal(lastState(world, FEATURE_KEYS.TEMPERATURE), 22.8);
});

test('logs: a thermostat going away and coming back is one line each way', async (t) => {
  const world = await createdWorld(t);
  const [thermostat] = world.thermostats;
  thermostat.online = false;
  const away = await capture(t, async () => {
    for (let read = 0; read < 6; read += 1) {
      await world.hub.pollAll();
    }
    await world.hub.idle();
  });
  assert.equal(away.length, 1, away.join('\n'));
  assert.match(away[0], /\[INFO\].*Living room \(CT50\) no longer answers at 127\.0\.0\.1/);
  thermostat.online = true;
  const back = await capture(t, () => world.hub.pollAll());
  assert.equal(back.length, 1, back.join('\n'));
  assert.match(back[0], /\[INFO\].*answers again/);
});

test('logs: an address where nothing answers is said once', async (t) => {
  const thermostat = await new FakeThermostat('ct50').start();
  thermostat.online = false;
  const lines = await capture(t, async () => {
    const world = await createWorld({ thermostats: [thermostat] });
    t.after(() => world.close());
    for (let read = 0; read < 4; read += 1) {
      await world.hub.pollAll();
    }
  });
  const warnings = lines.filter((line) => line.includes('No Radio Thermostat answers'));
  assert.equal(warnings.length, 1, lines.join('\n'));
});

test('polling: the hub reads by its own timer, without any onPoll', async (t) => {
  const world = await createdWorld(t, { timers: true });
  t.mock.timers.enable({ apis: ['setInterval'] });
  // The timer started before the mock: start it again under the mock.
  world.hub.startTimer();
  assert.ok(world.fake.discoveredDevices.every((device) => device.should_poll === false));
  const reads = t.mock.method(world.hub, 'refresh');
  world.clock.advance(60_000);
  t.mock.timers.tick(59_000);
  await world.hub.idle();
  assert.equal(reads.mock.callCount(), 0, 'not before the interval (1 min by default)');
  t.mock.timers.tick(1_000);
  await world.hub.idle();
  assert.equal(reads.mock.callCount(), 1);
});

test('polling: the fallback onPoll skips a thermostat read less than half a period ago', async (t) => {
  const world = await createdWorld(t);
  const reads = t.mock.method(world.hub, 'refresh');
  const device = world.fake.discoveredDevices[0];
  assert.deepEqual(await world.fake.poll(device), { success: true });
  assert.equal(reads.mock.callCount(), 0);
  world.clock.advance(31_000);
  await world.fake.poll(device);
  assert.equal(reads.mock.callCount(), 1);
});
