// -----------------------------------------------------------------------------
// A fake Radio Thermostat on the network, for manual tests and for the test of
// the Docker image: `node tools/fake-thermostat.mjs [fixture] [port] [host]`
// (fixtures: ct30, ct50, ct80; port 80 by default; host 0.0.0.0).
// Every request is printed, so a test can see what the integration sent.
// -----------------------------------------------------------------------------

import { FakeThermostat } from '../test/helpers/fakeThermostat.js';

const [fixture = 'ct50', port = '80', host = '0.0.0.0'] = process.argv.slice(2);
const thermostat = new FakeThermostat(fixture);
const handle = thermostat.handle.bind(thermostat);
thermostat.handle = (req, res) => {
  res.on('finish', () => {
    const last = thermostat.requests.at(-1);
    console.log(`${last.method} ${last.path}${last.body ? ` ${JSON.stringify(last.body)}` : ''}`);
  });
  handle(req, res);
};
await thermostat.start(Number(port), host);
console.log(`Fake ${thermostat.model} listening on ${host}:${thermostat.port}`);
process.on('SIGTERM', () => thermostat.stop().then(() => process.exit(0)));
