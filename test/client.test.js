// -----------------------------------------------------------------------------
// The HTTP client against a fake thermostat and against raw servers that
// misbehave: errors of the API, non-JSON answers, silence, one request at a
// time.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  RadioThermClient,
  ThermostatBusy,
  ThermostatError,
  ThermostatUnreachable,
  validTemperature,
} from '../src/radiotherm/client.js';
import { FakeThermostat } from './helpers/world.js';

const FAST = { timeoutMs: 300, gapMs: 0 };

async function rawServer(t, handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  return new RadioThermClient({ host: '127.0.0.1', port: server.address().port, timings: FAST });
}

test('client: identity, status, setpoints and humidity of a CT80', async (t) => {
  const fake = await new FakeThermostat('ct80').start();
  t.after(() => fake.stop());
  const client = new RadioThermClient({ host: fake.host, port: fake.port, timings: FAST });
  assert.deepEqual(await client.readInfo(), {
    uuid: '5cdad4000b02',
    model: 'CT80 Rev B2 V1.03',
    name: 'Upstairs',
    firmware: '1.09.62',
    apiVersion: 113,
  });
  const status = await client.readStatus();
  assert.equal(status.temp, 75.5);
  assert.equal(status.t_heat, undefined, 'auto: no setpoint in /tstat');
  assert.deepEqual(await client.readTargets(), { t_heat: 66, t_cool: 76 });
  assert.equal(await client.readHumidity(), 41);
  await client.setStatus({ tmode: 1, t_heat: 68.5 });
  assert.deepEqual(fake.posts(), [{ tmode: 1, t_heat: 68.5 }]);
  const post = fake.requests.find((request) => request.method === 'POST');
  assert.equal(post.path, '/tstat');
});

test('client: a uuid with separators is normalized, an empty name is no name', async (t) => {
  const fake = await new FakeThermostat('ct30').start();
  t.after(() => fake.stop());
  fake.sys = { ...fake.sys, uuid: '5C:DA:D4:00:0C:03' };
  const client = new RadioThermClient({ host: fake.host, port: fake.port, timings: FAST });
  const info = await client.readInfo();
  assert.equal(info.uuid, '5cdad4000c03');
  assert.equal(info.name, null);
});

test('client: -1 values are a busy thermostat, error_msg a refusal', async (t) => {
  const fake = await new FakeThermostat('ct50').start();
  t.after(() => fake.stop());
  const client = new RadioThermClient({ host: fake.host, port: fake.port, timings: FAST });
  fake.busy = true;
  await assert.rejects(client.readStatus(), ThermostatBusy);
  await assert.rejects(client.setStatus({ tmode: 9 }), ThermostatError);
  await assert.rejects(client.setStatus({ t_heat: 120 }), /invalid t_heat/);
  await assert.rejects(client.setStatus({ fmode: 1 }), /invalid fmode/);
});

test('client: HTTP errors, non-JSON and silence', async (t) => {
  const notFound = await rawServer(t, (req, res) => {
    res.writeHead(404);
    res.end('Not Found');
  });
  await assert.rejects(
    notFound.get('/tstat'),
    (err) => err instanceof ThermostatError && /404/.test(err.message),
  );

  const html = await rawServer(t, (req, res) => {
    res.writeHead(200);
    res.end('<html>login</html>');
  });
  await assert.rejects(html.get('/tstat'), ThermostatUnreachable);

  const silent = await rawServer(t, () => {});
  await assert.rejects(silent.get('/tstat'), /no answer in time/);

  const closed = new RadioThermClient({ host: '127.0.0.1', port: 9, timings: FAST });
  await assert.rejects(closed.get('/tstat'), ThermostatUnreachable);
});

test('client: one request at a time per thermostat', async (t) => {
  let inFlight = 0;
  let most = 0;
  const client = await rawServer(t, (req, res) => {
    inFlight += 1;
    most = Math.max(most, inFlight);
    setTimeout(() => {
      inFlight -= 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"temp":70,"tmode":1}');
    }, 20);
  });
  await Promise.all([client.get('/tstat'), client.get('/tstat'), client.get('/tstat')]);
  assert.equal(most, 1);
});

test('validTemperature drops -1 and absurd values', () => {
  assert.equal(validTemperature(68.5), 68.5);
  assert.equal(validTemperature(-1), null);
  assert.equal(validTemperature(undefined), null);
  assert.equal(validTemperature(999), null);
});
