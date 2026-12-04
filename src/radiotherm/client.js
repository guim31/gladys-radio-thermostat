// -----------------------------------------------------------------------------
// HTTP client of one Radio Thermostat (CT30, CT50, CT80, 3M Filtrete), through
// the local "Radio Thermostat Wi-Fi API": JSON over plain HTTP, port 80, no
// authentication.
//
// These thermostats run a tiny web server on a Wi-Fi module: slow (several
// seconds per answer while the HVAC switches), one request at a time, and
// they answer -1 in some fields when busy. So: every request of a thermostat
// goes through one queue, with a short pause between two, generous time-outs,
// a fresh connection each time (no keep-alive), and a busy answer is an error
// of its own kind, retried at the next read.
// -----------------------------------------------------------------------------

import http from 'node:http';

export const DEFAULT_PORT = 80;

export const CLIENT_TIMINGS = {
  // Home Assistant waits up to 25 s; a read rarely needs more than 5 s.
  timeoutMs: 20_000,
  // Pause between two requests to the same thermostat.
  gapMs: 300,
};

const MAX_BODY = 64 * 1024;

// Fields of /tstat that hold -1 while the thermostat is busy (radiotherm).
const BUSY_FIELDS = [
  'temp',
  'tmode',
  'fmode',
  'override',
  'hold',
  't_heat',
  't_cool',
  'tstate',
  'fstate',
  'program_mode',
];

/** The thermostat did not answer, or not in HTTP/JSON. */
export class ThermostatUnreachable extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = 'ThermostatUnreachable';
  }
}

/** The thermostat answered, but with an error or a value it marks as invalid. */
export class ThermostatError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ThermostatError';
  }
}

/** The thermostat answered -1 in its status: busy, try again later. */
export class ThermostatBusy extends ThermostatError {
  constructor() {
    super('The thermostat is busy (invalid values returned)');
    this.name = 'ThermostatBusy';
  }
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class RadioThermClient {
  /**
   * @param {object} options
   * @param {string} options.host IPv4 address
   * @param {number} [options.port]
   * @param {object} [options.timings] { timeoutMs, gapMs }
   */
  constructor({ host, port = DEFAULT_PORT, timings = {} }) {
    this.host = host;
    this.port = port;
    this.timings = { ...CLIENT_TIMINGS, ...timings };
    this.queue = Promise.resolve();
  }

  /** Runs `fn` after every request queued before it, then pauses. */
  enqueue(fn) {
    const run = this.queue.then(fn);
    this.queue = run.catch(() => {}).then(() => wait(this.timings.gapMs));
    return run;
  }

  request(method, path, body) {
    return this.enqueue(() => this.send(method, path, body));
  }

  send(method, path, body) {
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
    return new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: this.host,
          port: this.port,
          path,
          method,
          agent: false,
          timeout: this.timings.timeoutMs,
          headers: {
            Accept: 'application/json',
            Connection: 'close',
            ...(payload
              ? { 'Content-Type': 'application/json', 'Content-Length': payload.length }
              : {}),
          },
        },
        (res) => {
          const chunks = [];
          let size = 0;
          res.on('data', (chunk) => {
            size += chunk.length;
            if (size > MAX_BODY) {
              req.destroy(new ThermostatUnreachable(`${method} ${path}: answer too large`));
              return;
            }
            chunks.push(chunk);
          });
          res.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8');
            if (res.statusCode !== 200) {
              reject(new ThermostatError(`${method} ${path}: HTTP ${res.statusCode}`));
              return;
            }
            let json;
            try {
              json = JSON.parse(text);
            } catch {
              reject(new ThermostatUnreachable(`${method} ${path}: the answer is not JSON`));
              return;
            }
            if (json && typeof json === 'object') {
              for (const field of ['error_msg', 'error']) {
                if (field in json) {
                  reject(new ThermostatError(`${method} ${path}: ${String(json[field])}`));
                  return;
                }
              }
            }
            resolve(json);
          });
          res.on('error', (err) => reject(new ThermostatUnreachable(err.message, { cause: err })));
        },
      );
      req.on('timeout', () =>
        req.destroy(new ThermostatUnreachable(`${method} ${path}: no answer in time`)),
      );
      req.on('error', (err) =>
        reject(
          err instanceof ThermostatUnreachable
            ? err
            : new ThermostatUnreachable(`${method} ${path}: ${err.code ?? err.message}`, {
                cause: err,
              }),
        ),
      );
      if (payload) {
        req.write(payload);
      }
      req.end();
    });
  }

  get(path) {
    return this.request('GET', path);
  }

  post(path, body) {
    return this.request('POST', path, body);
  }

  /** uuid (the MAC), firmware, API version, name and model. */
  async readInfo() {
    const sys = await this.get('/sys');
    const uuid =
      typeof sys?.uuid === 'string' ? sys.uuid.toLowerCase().replace(/[^0-9a-f]/g, '') : '';
    if (!uuid) {
      throw new ThermostatError('GET /sys: no uuid');
    }
    const model = await this.get('/tstat/model');
    let name = null;
    try {
      const answer = await this.get('/sys/name');
      name = typeof answer?.name === 'string' && answer.name.trim() ? answer.name.trim() : null;
    } catch (err) {
      if (err instanceof ThermostatUnreachable) {
        throw err;
      }
      // Some firmwares have no name: the model names the device.
    }
    return {
      uuid,
      model: typeof model?.model === 'string' ? model.model.trim() : '',
      name,
      firmware: typeof sys.fw_version === 'string' ? sys.fw_version : null,
      apiVersion: Number.isFinite(sys.api_version) ? sys.api_version : null,
    };
  }

  /** The /tstat status; ThermostatBusy when it holds -1 values. */
  async readStatus() {
    const status = await this.get('/tstat');
    if (!status || typeof status !== 'object' || typeof status.temp !== 'number') {
      throw new ThermostatError('GET /tstat: no temperature');
    }
    if (BUSY_FIELDS.some((field) => status[field] === -1)) {
      throw new ThermostatBusy();
    }
    return status;
  }

  /** Both setpoints, whatever the mode: { t_heat, t_cool }. */
  async readTargets() {
    const targets = await this.get('/tstat/ttemp');
    return {
      t_heat: validTemperature(targets?.t_heat),
      t_cool: validTemperature(targets?.t_cool),
    };
  }

  /** Relative humidity in %, or null (no sensor: -1). CT80 only. */
  async readHumidity() {
    const answer = await this.get('/tstat/humidity');
    const humidity = Number(answer?.humidity);
    return Number.isFinite(humidity) && humidity >= 0 && humidity <= 100 ? humidity : null;
  }

  /** POST /tstat with the given fields; resolves once the thermostat said success. */
  async setStatus(fields) {
    const answer = await this.post('/tstat', fields);
    if (answer && typeof answer === 'object' && 'success' in answer && answer.success !== 0) {
      throw new ThermostatError(`POST /tstat: success ${answer.success}`);
    }
  }
}

/** A temperature in °F the thermostat really holds (not -1, not absent). */
export function validTemperature(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value < 200
    ? value
    : null;
}
