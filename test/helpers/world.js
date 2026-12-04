// -----------------------------------------------------------------------------
// A complete test world: the SDK's fake Gladys, fake thermostats served over
// real HTTP on 127.0.0.1, and a temporary /data, with the integration wired on
// top through registerHandlers. No timer runs unless asked: the tests read
// the thermostats with `world.hub.pollAll()`.
// -----------------------------------------------------------------------------

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { Store } from '../../src/store.js';
import { FIXTURE_NAMES, FakeThermostat, loadFixture } from './fakeThermostat.js';

// The integration logs every thermostat found; keep the test output readable.
process.env.LOG_LEVEL ??= 'silent';

// Fast: a thermostat that does not answer fails in 300 ms.
export const FAST_CLIENT = { timeoutMs: 300, gapMs: 0 };

/** A settable clock. */
export function createClock(start = Date.UTC(2026, 0, 15, 12)) {
  let now = start;
  const clock = () => now;
  clock.advance = (ms) => {
    now += ms;
  };
  return clock;
}

/** One started fake thermostat per fixture. */
export async function allThermostats() {
  return Promise.all(FIXTURE_NAMES.map((name) => new FakeThermostat(name).start()));
}

export const hostsOf = (thermostats) => thermostats.map((t) => t.address).join(', ');

/**
 * @param {object} [options]
 * @param {FakeThermostat[]} [options.thermostats] started fake thermostats
 * @param {object} [options.config] raw integration config (hosts default to the thermostats)
 * @param {Array} [options.created] devices already created in Gladys
 */
export async function createWorld({
  thermostats,
  config = {},
  created = [],
  connect = true,
  dataDir = mkdtempSync(join(tmpdir(), 'gladys-radio-thermostat-')),
  timings = {},
  timers = false,
  clock = createClock(),
} = {}) {
  const fakes = thermostats ?? [await new FakeThermostat('ct50').start()];
  const gladys = createFakeGladys({
    config: { language: 'en', allow_control: true, hosts: hostsOf(fakes), ...config },
    devices: created,
  });
  const app = registerHandlers(gladys, {
    store: new Store(dataDir),
    timers,
    timings,
    clientTimings: FAST_CLIENT,
    now: clock,
  });
  const world = {
    gladys,
    fake: gladys.fake,
    app,
    hub: app.hub,
    dataDir,
    thermostats: fakes,
    clock,
  };
  world.close = async () => {
    await app.stop();
    await Promise.all(fakes.map((thermostat) => thermostat.stop()));
  };
  if (connect) {
    await gladys.connect();
    await app.ready;
    await app.hub.idle();
  }
  return world;
}

export const uuidOf = (fixture) => loadFixture(fixture).sys.uuid;
export const deviceExternalId = (gladys, fixture) =>
  gladys.externalIds('thermostat', uuidOf(fixture)).device;
export const featureId = (gladys, fixture, key) =>
  gladys.externalIds('thermostat', uuidOf(fixture)).feature(key);

/** Add every discovered device in Gladys, as the user would. */
export async function createAll(world) {
  for (const device of world.fake.discoveredDevices) {
    await world.fake.deviceCreated(device);
  }
  await world.hub.idle();
}

/** A world whose devices are created, closed at the end of the test. */
export async function createdWorld(t, options) {
  const world = await createWorld(options);
  t.after(() => world.close());
  await createAll(world);
  return world;
}

export { FakeThermostat, FIXTURE_NAMES };
