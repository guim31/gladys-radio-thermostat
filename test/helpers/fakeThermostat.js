// -----------------------------------------------------------------------------
// A fake Radio Thermostat: the local HTTP API of a CT30, CT50 or CT80, served
// on 127.0.0.1 from the fixtures of test/fixtures/radiotherm, with the habits
// of the real ones (from the API documentation, the radiotherm library, Home
// Assistant and openHAB):
//   - /tstat gives the setpoint of the running mode only (t_heat in heat,
//     t_cool in cool, none in off and auto); /tstat/ttemp gives both;
//   - a POST of t_heat / t_cool sets a temporary override (or keeps the hold),
//     a lone t_heat switches the mode to heat;
//   - busy: -1 values; offline: the connection is dropped;
//   - humidity on the CT80 only.
// Also used by tools/fake-thermostat.mjs for the test of the Docker image.
// -----------------------------------------------------------------------------

import http from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';

const FIXTURES = new URL('../fixtures/radiotherm/', import.meta.url);

export const FIXTURE_NAMES = readdirSync(FIXTURES)
  .filter((name) => name.endsWith('.json'))
  .map((name) => name.replace(/\.json$/, ''))
  .sort();

export function loadFixture(name) {
  return JSON.parse(readFileSync(new URL(`${name}.json`, FIXTURES), 'utf8'));
}

export class FakeThermostat {
  constructor(fixture = 'ct50') {
    const data = loadFixture(fixture);
    this.fixture = fixture;
    this.sys = data.sys;
    this.name = data.name.name;
    this.model = data.model.model;
    this.humidity = data.humidity?.humidity ?? null;
    this.tstat = structuredClone(data.tstat);
    this.online = true;
    this.busy = false;
    // Answers with HTTP 500 to the next N POSTs.
    this.refuse = 0;
    this.delayMs = 0;
    /** @type {Array<{ method: string, path: string, body: object|null }>} */
    this.requests = [];
    this.server = null;
    this.port = null;
    this.host = '127.0.0.1';
  }

  get isCT80() {
    return this.model.startsWith('CT80');
  }

  async start(port = 0, host = '127.0.0.1') {
    this.server = http.createServer((req, res) => this.handle(req, res));
    await new Promise((resolve) => this.server.listen(port, host, resolve));
    this.host = host;
    this.port = this.server.address().port;
    return this;
  }

  async stop() {
    if (this.server) {
      this.server.closeAllConnections?.();
      await new Promise((resolve) => this.server.close(resolve));
      this.server = null;
    }
  }

  /** The `hosts` configuration entry of this thermostat. */
  get address() {
    return `${this.host}:${this.port}`;
  }

  posts() {
    return this.requests.filter((request) => request.method === 'POST').map((r) => r.body);
  }

  /** What /tstat shows: only the setpoint of the running mode. */
  status() {
    const { t_heat: heat, t_cool: cool, ...rest } = this.tstat;
    const status = { ...rest };
    if (this.tstat.tmode === 1) {
      status.t_heat = heat;
    }
    if (this.tstat.tmode === 2) {
      status.t_cool = cool;
    }
    if (!this.isCT80) {
      delete status.program_mode;
    }
    if (this.busy) {
      status.temp = -1;
      status.tmode = -1;
    }
    return status;
  }

  handle(req, res) {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', async () => {
      let body = null;
      if (chunks.length > 0) {
        try {
          body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        } catch {
          body = { invalid: true };
        }
      }
      this.requests.push({ method: req.method, path: req.url, body });
      if (!this.online) {
        req.socket.destroy();
        return;
      }
      if (this.delayMs) {
        await new Promise((resolve) => setTimeout(resolve, this.delayMs));
      }
      const answer = this.route(req.method, req.url, body);
      if (!answer) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not Found');
        return;
      }
      res.writeHead(answer.status ?? 200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(answer.json));
    });
  }

  route(method, path, body) {
    if (method === 'GET') {
      switch (path) {
        case '/sys':
          return { json: this.sys };
        case '/sys/name':
          return { json: { name: this.name } };
        case '/tstat/model':
          return { json: { model: this.model } };
        case '/tstat':
          return { json: this.status() };
        case '/tstat/ttemp':
          return { json: { t_cool: this.tstat.t_cool, t_heat: this.tstat.t_heat } };
        case '/tstat/humidity':
          return this.isCT80 ? { json: { humidity: this.humidity ?? -1 } } : null;
        default:
          return null;
      }
    }
    if (method === 'POST' && path === '/tstat') {
      if (this.refuse > 0) {
        this.refuse -= 1;
        return { status: 500, json: { error_msg: 'internal error' } };
      }
      return { json: this.apply(body ?? {}) };
    }
    return null;
  }

  apply(fields) {
    const known = ['tmode', 'fmode', 'hold', 't_heat', 't_cool', 'it_heat', 'it_cool'];
    if (Object.keys(fields).some((key) => !known.includes(key))) {
      return { error_msg: 'unknown field' };
    }
    if ('tmode' in fields) {
      if (![0, 1, 2, 3].includes(fields.tmode)) {
        return { error_msg: 'invalid tmode' };
      }
      this.tstat.tmode = fields.tmode;
      if (fields.tmode === 0) {
        this.tstat.tstate = 0;
      }
    }
    for (const field of ['t_heat', 't_cool']) {
      if (field in fields) {
        const value = fields[field];
        if (typeof value !== 'number' || value < 35 || value > 95) {
          return { error_msg: `invalid ${field}` };
        }
        this.tstat[field] = value;
        if (!('tmode' in fields)) {
          // A lone temporary setpoint switches the mode (Home Assistant).
          this.tstat.tmode = field === 't_heat' ? 1 : 2;
        }
        if (!('hold' in fields) && this.tstat.hold !== 1) {
          this.tstat.override = 1;
        }
      }
    }
    if ('fmode' in fields) {
      if (![0, 1, 2].includes(fields.fmode) || (fields.fmode === 1 && !this.isCT80)) {
        return { error_msg: 'invalid fmode' };
      }
      this.tstat.fmode = fields.fmode;
    }
    if ('hold' in fields) {
      this.tstat.hold = fields.hold ? 1 : 0;
      if (!fields.hold) {
        this.tstat.override = 0;
      }
    }
    return { success: 0 };
  }
}
