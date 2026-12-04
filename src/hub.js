// -----------------------------------------------------------------------------
// The thermostats of the configuration: identification, reads by the hub's own
// timer, states, commands, scene triggers.
//
// - Devices are published with should_poll: false and read by a timer here
//   (Gladys#3198: a device created without should_poll is never polled, and
//   a thermostat is too slow for the fastest Gladys rates anyway). The
//   fallback onPoll of src/app.js skips a thermostat read less than half a
//   period ago.
// - Everything that talks to one thermostat (a read is 2 to 4 requests, a
//   command 1) runs under one lock per thermostat, and the client queues and
//   spaces the requests themselves: these Wi-Fi modules serve one at a time.
// - Commands are refused unless the user allowed them in the configuration
//   (heating and cooling: nothing is controllable by default).
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import {
  FEATURE_KEYS,
  FMODE,
  TMODE,
  buildDevice,
  deviceIds,
  gladysToFan,
  isCT80,
  shortModel,
  statesOf,
} from './devices.js';
import { ProblemLog } from './problems.js';
import {
  RadioThermClient,
  ThermostatBusy,
  ThermostatUnreachable,
  validTemperature,
} from './radiotherm/client.js';
import {
  ActionFailure,
  CONNECTION_TEXT,
  ERRORS,
  OFFLINE_TEXT,
  changeMessage,
  outOfRange,
} from './texts.js';
import {
  CELSIUS,
  FAHRENHEIT,
  SETPOINT_RANGE,
  UNITS,
  sensorValue,
  setpointValue,
  toFahrenheit,
} from './units.js';

const logger = createLogger({ name: 'radio-thermostat' });

export const TRIGGERS = {
  CHANGED: 'changed_on_thermostat',
  OFFLINE: 'thermostat_offline',
};
export const HOLD_ACTION = 'set_hold';
export const WIDGET_KEY = 'thermostat';

const DEFAULT_TIMINGS = {
  // Consecutive failed reads before a thermostat is said gone.
  offlineAfter: 3,
  // A change read within this delay after a command of Gladys is Gladys' own.
  ownChangeMs: 3 * 60_000,
  // /tstat gives only the setpoint of the running mode: both are read from
  // /tstat/ttemp at most this often (and after a mode change).
  targetsMs: 5 * 60_000,
  // Humidity (CT80) is read at most this often.
  humidityMs: 5 * 60_000,
  // An unchanged value is sent again this often ("no recent value" otherwise).
  heartbeatMs: 6 * 3600_000,
};

const SYMBOL = { [CELSIUS]: '°C', [FAHRENHEIT]: '°F' };

const CHANGE_SOURCES = [
  { item: 'mode', field: 'tmode' },
  { item: 'heat-setpoint', field: 'heat' },
  { item: 'cool-setpoint', field: 'cool' },
  { item: 'fan', field: 'fmode' },
];
const MODE_KEYS = { 0: 'off', 1: 'heat', 2: 'cool', 3: 'auto' };
const FAN_KEYS = { 0: 'auto', 1: 'circulate', 2: 'on' };

const keyOf = ({ host, port }) => `${host}:${port}`;
const hostText = ({ host, port }) => (port === 80 ? host : `${host}:${port}`);

export class ThermostatHub {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake)
   * @param {object} options.store persistence under /data (src/store.js)
   * @param {boolean} [options.timers] run the read timer (off in most tests)
   * @param {object} [options.timings] overrides of DEFAULT_TIMINGS
   * @param {object} [options.clientTimings] overrides of the client's timings
   * @param {() => number} [options.now] clock
   */
  constructor({ gladys, store, timers = true, timings = {}, clientTimings = {}, now }) {
    this.gladys = gladys;
    this.store = store;
    this.timers = timers;
    this.timings = { ...DEFAULT_TIMINGS, ...timings };
    this.clientTimings = clientTimings;
    this.now = now ?? (() => Date.now());
    this.config = null;
    /** @type {Map<string, object>} records by "host:port" */
    this.records = new Map();
    this.known = {};
    this.timer = null;
    this.pending = new Set();
    this.problems = new ProblemLog(logger);
    this.lastConnection = null;
  }

  // --- Lifecycle ---------------------------------------------------------------

  async start(config) {
    const saved = await this.store.load();
    this.known =
      saved?.thermostats && typeof saved.thermostats === 'object' ? saved.thermostats : {};
    this.config = config;
    this.syncRecords();
    if (config.invalidHosts.length > 0) {
      logger.warn(`Ignored addresses: ${config.invalidHosts.join(', ')}`);
    }
    logger.info(
      `${this.records.size} thermostat address(es), read every ${config.pollSeconds} s, control ${
        config.allowControl ? 'allowed' : 'off'
      }`,
    );
    // The thermostats already seen are in Gladys' Discovery tab before their
    // first (slow) answer.
    await this.publishDevices();
    await this.updateConnection();
    this.startTimer();
    this.track(this.pollAll());
  }

  /** Gladys came back (reconnection): it may have lost the devices and states. */
  async resync(config) {
    await this.reconfigure(config);
  }

  async reconfigure(config) {
    const previous = this.config;
    this.config = config;
    this.syncRecords();
    if (previous?.pollSeconds !== config.pollSeconds) {
      this.startTimer();
    }
    this.gladys.forgetPublishedStates();
    await this.publishDevices();
    await this.updateConnection();
    await this.pollAll();
  }

  async stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    await this.idle();
    await this.store.flush();
  }

  /** Resolves once the background work started so far is over. */
  async idle() {
    while (this.pending.size > 0) {
      await Promise.allSettled([...this.pending]);
    }
  }

  track(promise) {
    const tracked = Promise.resolve(promise)
      .catch((err) => logger.error('Unexpected error', err))
      .finally(() => this.pending.delete(tracked));
    this.pending.add(tracked);
    return tracked;
  }

  startTimer() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (!this.timers) {
      return;
    }
    this.timer = setInterval(
      () => this.track(this.pollAll({ skipRecent: true })),
      this.config.pollSeconds * 1000,
    );
    this.timer.unref?.();
  }

  /** One record per configured address; the known identities come back from /data. */
  syncRecords() {
    const wanted = new Map(this.config.hosts.map((entry) => [keyOf(entry), entry]));
    for (const key of [...this.records.keys()]) {
      if (!wanted.has(key)) {
        this.records.delete(key);
      }
    }
    for (const [key, entry] of wanted) {
      if (this.records.has(key)) {
        continue;
      }
      const known = this.known[key];
      this.records.set(key, {
        key,
        host: entry.host,
        port: entry.port,
        client: new RadioThermClient({ ...entry, timings: this.clientTimings }),
        info: known?.uuid ? { ...known, host: entry.host } : null,
        readings: {},
        reachable: null,
        failures: 0,
        offlineFired: false,
        lastReadAt: 0,
        lastTargetsAt: 0,
        lastHumidityAt: 0,
        expected: new Map(),
        lock: Promise.resolve(),
      });
    }
  }

  /** Runs `fn` alone on the thermostat of `record`. */
  exclusive(record, fn) {
    const run = record.lock.then(fn);
    record.lock = run.catch(() => {});
    return run;
  }

  async save() {
    const thermostats = {};
    for (const record of this.records.values()) {
      if (record.info) {
        const { uuid, model, name, hasHumidity } = record.info;
        thermostats[record.key] = { uuid, model, name, hasHumidity };
      }
    }
    this.known = thermostats;
    await this.store.save({ thermostats });
  }

  // --- Devices -----------------------------------------------------------------

  identified() {
    return [...this.records.values()].filter((record) => record.info);
  }

  async publishDevices() {
    // A device already created keeps its unit: a unit change in the
    // configuration must not offer an "Update" mixing °C and °F.
    const devices = this.identified().map((record) =>
      buildDevice(
        this.gladys,
        { ...record.info, host: record.host },
        { ...this.config, unit: this.unitOf(record, FEATURE_KEYS.TEMPERATURE) },
      ),
    );
    await this.gladys.publishDiscoveredDevices(devices);
  }

  /** The record of a device external id (or null). */
  resolveDevice(externalId) {
    if (typeof externalId !== 'string') {
      return null;
    }
    return (
      this.identified().find(
        (record) => deviceIds(this.gladys, record.info.uuid).device === externalId,
      ) ?? null
    );
  }

  /** The record of a device external id, or an ActionFailure. */
  require(externalId) {
    if (!externalId) {
      throw new ActionFailure(ERRORS.noDevice);
    }
    const record = this.resolveDevice(externalId);
    if (!record) {
      throw new ActionFailure(ERRORS.unknownDevice);
    }
    return record;
  }

  createdDevice(record) {
    if (!record.info) {
      return null;
    }
    const id = deviceIds(this.gladys, record.info.uuid).device;
    return (this.gladys.devices ?? []).find((device) => device.external_id === id) ?? null;
  }

  /** The name the user gave in Gladys, else the published one. */
  label(record) {
    const created = this.createdDevice(record);
    if (created?.name) {
      return created.name;
    }
    if (record.info) {
      return `${record.info.name ?? 'Radio Thermostat'} (${shortModel(record.info.model)})`;
    }
    return `Radio Thermostat ${hostText(record)}`;
  }

  /**
   * The unit of a temperature feature: the one it was created with (a later
   * change of the configuration does not convert what Gladys stores), else
   * the configured one.
   */
  unitOf(record, key) {
    const created = this.createdDevice(record);
    const id = deviceIds(this.gladys, record.info.uuid).feature(key);
    const unit = created?.features?.find((feature) => feature.external_id === id)?.unit;
    return UNITS.includes(unit) ? unit : this.config.unit;
  }

  formatSetpoint(record, fahrenheit, key = FEATURE_KEYS.TARGET_HEAT) {
    const unit = this.unitOf(record, key);
    return `${setpointValue(fahrenheit, unit)} ${SYMBOL[unit]}`;
  }

  formatTemperature(record, fahrenheit) {
    const unit = this.unitOf(record, FEATURE_KEYS.TEMPERATURE);
    return `${sensorValue(fahrenheit, unit)} ${SYMBOL[unit]}`;
  }

  // --- Reads -------------------------------------------------------------------

  async pollAll({ skipRecent = false } = {}) {
    const halfPeriod = (this.config.pollSeconds * 1000) / 2;
    await Promise.all(
      [...this.records.values()]
        // A read still queued or running (slow thermostat) is not doubled.
        .filter((record) => !(record.reading > 0))
        .filter((record) => !skipRecent || this.now() - record.lastReadAt >= halfPeriod)
        .map((record) => this.refresh(record)),
    );
    await this.updateConnection();
  }

  /** Reads one thermostat and publishes what changed. Never throws. */
  refresh(record, { forceTargets = false } = {}) {
    record.reading = (record.reading ?? 0) + 1;
    return this.exclusive(record, () => this.read(record, { forceTargets })).finally(() => {
      record.reading -= 1;
    });
  }

  async read(record, { forceTargets }) {
    record.lastReadAt = this.now();
    const { client } = record;
    try {
      // The address may now be another thermostat (DHCP): its identity is
      // checked at the first read and after every outage.
      if (!record.info || !record.verified) {
        await this.identify(record);
      }
      const status = await client.readStatus();
      const previous = record.readings;
      const readings = {
        temp: validTemperature(status.temp),
        tmode: status.tmode,
        tstate: status.tstate,
        fmode: status.fmode,
        fstate: status.fstate,
        hold: status.hold,
        override: status.override,
        programMode: status.program_mode,
        heat: validTemperature(status.t_heat) ?? previous.heat ?? null,
        cool: validTemperature(status.t_cool) ?? previous.cool ?? null,
        humidity: previous.humidity ?? null,
      };
      const missing =
        validTemperature(status.t_heat) === null || validTemperature(status.t_cool) === null;
      if (
        missing &&
        (forceTargets ||
          readings.heat === null ||
          readings.cool === null ||
          readings.tmode !== previous.tmode ||
          this.now() - record.lastTargetsAt >= this.timings.targetsMs)
      ) {
        const targets = await client.readTargets();
        record.lastTargetsAt = this.now();
        // The setpoint of the running mode comes from /tstat, the fresher one.
        readings.heat = validTemperature(status.t_heat) ?? targets.t_heat ?? readings.heat;
        readings.cool = validTemperature(status.t_cool) ?? targets.t_cool ?? readings.cool;
      }
      if (
        record.info.hasHumidity &&
        this.now() - record.lastHumidityAt >= this.timings.humidityMs
      ) {
        readings.humidity = await client.readHumidity();
        record.lastHumidityAt = this.now();
      }
      this.reachableAgain(record);
      record.lastReadOk = true;
      record.readings = readings;
      await this.detectChanges(record, previous, readings);
      await this.publishStates(record);
      return true;
    } catch (err) {
      this.failed(record, err);
      return false;
    }
  }

  async identify(record) {
    const info = await record.client.readInfo();
    let hasHumidity = false;
    if (isCT80(info.model)) {
      try {
        hasHumidity = (await record.client.readHumidity()) !== null;
      } catch (err) {
        if (err instanceof ThermostatUnreachable) {
          throw err;
        }
      }
    }
    const before = record.info;
    record.info = { uuid: info.uuid, model: info.model, name: info.name, hasHumidity };
    record.verified = true;
    const changed =
      !before ||
      before.uuid !== info.uuid ||
      before.model !== info.model ||
      before.name !== info.name ||
      before.hasHumidity !== hasHumidity;
    if (before && before.uuid !== info.uuid) {
      // Another thermostat at this address: nothing of the old one carries over.
      logger.info(`Another thermostat answers at ${hostText(record)} now`);
      record.readings = {};
      record.expected.clear();
      record.offlineFired = false;
    }
    if (changed) {
      logger.info(
        `Found ${this.label(record)} at ${hostText(record)} (firmware ${info.firmware ?? '?'}, API ${
          info.apiVersion ?? '?'
        })`,
      );
      await this.save();
      await this.publishDevices();
    }
  }

  reachableAgain(record) {
    if (record.reachable === false) {
      logger.info(`${this.label(record)} answers again at ${hostText(record)}`);
      this.requestWidgetRefresh();
    }
    record.reachable = true;
    record.failures = 0;
    record.offlineFired = false;
    record.busy = false;
  }

  failed(record, err) {
    record.lastReadOk = false;
    if (err instanceof ThermostatBusy) {
      // Busy while switching the HVAC: the next read gets the values.
      logger.debug(`${this.label(record)}: ${err.message}`);
      return;
    }
    record.failures += 1;
    logger.debug(`${this.label(record)} at ${hostText(record)}: ${err.message}`);
    const neverSeen = record.reachable === null && !record.info;
    if (record.reachable !== false && (neverSeen || record.failures >= this.timings.offlineAfter)) {
      if (neverSeen) {
        logger.warn(`No Radio Thermostat answers at ${hostText(record)}: ${err.message}`);
      } else {
        logger.info(
          `${this.label(record)} no longer answers at ${hostText(record)}: ${err.message}`,
        );
      }
      record.reachable = false;
      record.verified = false;
      this.requestWidgetRefresh();
      if (record.info && !record.offlineFired && this.createdDevice(record)) {
        record.offlineFired = true;
        this.fire(TRIGGERS.OFFLINE, {
          device: deviceIds(this.gladys, record.info.uuid).device,
          host: hostText(record),
          message: OFFLINE_TEXT[this.config.language](this.label(record), hostText(record)),
        });
      }
    }
  }

  async updateConnection() {
    let status;
    if (this.records.size === 0) {
      status = { connected: false, message: CONNECTION_TEXT.noHost };
    } else if ([...this.records.values()].every((record) => record.reachable === false)) {
      status = { connected: false, message: CONNECTION_TEXT.noAnswer };
    } else {
      status = { connected: true };
    }
    const key = JSON.stringify(status);
    if (key === this.lastConnection) {
      return;
    }
    try {
      await this.gladys.setConnectionStatus(status.connected, status.message);
      this.lastConnection = key;
    } catch (err) {
      logger.debug(`Cannot set the connection status: ${err.message}`);
    }
  }

  // --- States ------------------------------------------------------------------

  async publishStates(record, { force = false } = {}) {
    if (!record.info || !this.createdDevice(record)) {
      return;
    }
    const ids = deviceIds(this.gladys, record.info.uuid);
    if (force) {
      this.gladys.forgetPublishedStates(ids.device);
    }
    const states = statesOf(ids, record.readings, (key) => this.unitOf(record, key));
    if (states.length === 0) {
      return;
    }
    try {
      const result = await this.gladys.publishChangedStates(states, {
        heartbeat: this.timings.heartbeatMs,
      });
      this.problems.recover('publish', 'Gladys takes the thermostat updates again');
      if (result?.count > 0) {
        this.requestWidgetRefresh();
      }
    } catch (err) {
      this.problems.fail('publish', `Gladys does not take the thermostat updates: ${err.message}`);
    }
  }

  async onDeviceCreated(device) {
    const record = this.resolveDevice(device?.external_id);
    if (!record) {
      return;
    }
    await this.publishStates(record, { force: true });
    this.requestWidgetRefresh();
  }

  requestWidgetRefresh() {
    try {
      this.gladys.requestWidgetRefresh(WIDGET_KEY);
    } catch (err) {
      logger.debug(`Widget refresh not sent: ${err.message}`);
    }
  }

  // --- Scene triggers ----------------------------------------------------------

  fire(key, data) {
    this.track(
      this.gladys.publishSceneEvent(key, data).catch((err) => {
        logger.warn(`Scene trigger ${key} not sent: ${err.message}`);
      }),
    );
  }

  /** Changes made at the thermostat itself (its buttons, its app). */
  async detectChanges(record, previous, readings) {
    if (previous.tmode === undefined || !this.createdDevice(record)) {
      return;
    }
    const now = this.now();
    for (const { item, field } of CHANGE_SOURCES) {
      const before = previous[field];
      const after = readings[field];
      if (before === null || before === undefined || after === null || after === undefined) {
        continue;
      }
      if (before === after) {
        continue;
      }
      const expected = record.expected.get(item);
      if (expected && expected.until > now) {
        // Gladys' own command, possibly still being applied.
        continue;
      }
      record.expected.delete(item);
      if (
        (item === 'heat-setpoint' || item === 'cool-setpoint') &&
        readings.override !== 1 &&
        readings.hold !== 1
      ) {
        // Neither a temporary override nor a hold: the schedule moved it.
        continue;
      }
      if (item === 'heat-setpoint' && readings.tmode === TMODE.COOL) {
        continue;
      }
      if (item === 'cool-setpoint' && readings.tmode === TMODE.HEAT) {
        continue;
      }
      const key = item === 'cool-setpoint' ? FEATURE_KEYS.TARGET_COOL : FEATURE_KEYS.TARGET_HEAT;
      const show = (value) =>
        item === 'mode'
          ? MODE_KEYS[value]
          : item === 'fan'
            ? FAN_KEYS[value]
            : String(setpointValue(value, this.unitOf(record, key)));
      logger.info(`${this.label(record)}: ${item} changed at the thermostat`);
      this.fire(TRIGGERS.CHANGED, {
        device: deviceIds(this.gladys, record.info.uuid).device,
        changed: item,
        previous: show(before) ?? String(before),
        current: show(after) ?? String(after),
        message: changeMessage(this.label(record), item, before, after, this.config.language, (f) =>
          this.formatSetpoint(record, f, key),
        ),
      });
    }
  }

  // --- Commands ----------------------------------------------------------------

  assertControl() {
    if (!this.config.allowControl) {
      throw new ActionFailure(ERRORS.controlDisabled);
    }
  }

  /** Sends `fields` to /tstat; the thermostat errors become ActionFailures. */
  async send(record, fields) {
    try {
      await record.client.setStatus(fields);
    } catch (err) {
      logger.warn(`${this.label(record)}: command refused or lost (${err.message})`);
      throw new ActionFailure(
        err instanceof ThermostatUnreachable ? ERRORS.unreachable : ERRORS.refused,
      );
    }
  }

  /** onSetValue: a feature of a device changed in Gladys. */
  async setValue(device, feature, value) {
    const record = this.require(device?.external_id);
    const ids = deviceIds(this.gladys, record.info.uuid);
    const key = Object.values(FEATURE_KEYS).find(
      (candidate) => ids.feature(candidate) === feature?.external_id,
    );
    try {
      this.assertControl();
      if (key === FEATURE_KEYS.TARGET_HEAT || key === FEATURE_KEYS.TARGET_COOL) {
        await this.setSetpoint(record, key, Number(value));
      } else if (key === FEATURE_KEYS.MODE) {
        await this.setMode(record, Number(value));
      } else if (key === FEATURE_KEYS.FAN_MODE) {
        await this.setFan(record, Number(value));
      } else {
        throw new ActionFailure(ERRORS.invalidValue);
      }
    } catch (err) {
      // Put the real value back on the screen of the user.
      await this.publishStates(record, { force: true });
      throw err;
    }
  }

  /**
   * Reads the thermostat now, inside the lock of a command: the mode and
   * setpoints the command is built from are never older than the command.
   */
  async freshRead(record, { forceTargets = false } = {}) {
    const uuid = record.info?.uuid;
    if (!(await this.read(record, { forceTargets }))) {
      throw new ActionFailure(ERRORS.unreachable);
    }
    if (record.info?.uuid !== uuid) {
      // Another thermostat answers at this address: the command was for the old one.
      throw new ActionFailure(ERRORS.unknownDevice);
    }
  }

  setSetpoint(record, key, value) {
    return this.exclusive(record, async () => {
      this.checkRange(record, key, value);
      await this.freshRead(record);
      await this.applySetpoint(record, key, value);
    });
  }

  checkRange(record, key, value) {
    const unit = this.unitOf(record, key);
    const range = SETPOINT_RANGE[unit];
    if (!Number.isFinite(value) || value < range.min || value > range.max) {
      throw new ActionFailure(outOfRange(range.min, range.max, SYMBOL[unit]));
    }
  }

  /** Sends a setpoint, from readings just read under the lock. */
  async applySetpoint(record, key, value) {
    const unit = this.unitOf(record, key);
    const { tmode } = record.readings;
    if (tmode === TMODE.OFF) {
      throw new ActionFailure(ERRORS.thermostatOff);
    }
    const heat = key === FEATURE_KEYS.TARGET_HEAT;
    if ((heat && tmode === TMODE.COOL) || (!heat && tmode === TMODE.HEAT)) {
      throw new ActionFailure(ERRORS.notInAuto);
    }
    const fahrenheit = toFahrenheit(value, unit);
    // The mode is sent along: a lone t_heat switches some firmwares to heat.
    const fields = { tmode, [heat ? 't_heat' : 't_cool']: fahrenheit };
    if (this.config.hold) {
      fields.hold = 1;
    }
    await this.send(record, fields);
    this.applied(record, heat ? 'heat-setpoint' : 'cool-setpoint', {
      [heat ? 'heat' : 'cool']: fahrenheit,
      ...(this.config.hold ? { hold: 1 } : { override: 1 }),
    });
    logger.info(
      `${this.label(record)}: ${heat ? 'heating' : 'cooling'} setpoint set to ${setpointValue(
        fahrenheit,
        unit,
      )} ${SYMBOL[unit]}${this.config.hold ? ' (hold)' : ''}`,
    );
    await this.publishStates(record);
  }

  setMode(record, value) {
    return this.exclusive(record, async () => {
      if (!Object.values(TMODE).includes(value)) {
        throw new ActionFailure(ERRORS.invalidValue);
      }
      // Both setpoints fresh: the one sent along must not undo a wall change.
      await this.freshRead(record, { forceTargets: true });
      const fields = { tmode: value };
      // Switching to heat or cool clears the setpoint on some firmwares
      // (openHAB): the known one is sent along, as Home Assistant does.
      if (value === TMODE.HEAT && record.readings.heat) {
        fields.t_heat = record.readings.heat;
      }
      if (value === TMODE.COOL && record.readings.cool) {
        fields.t_cool = record.readings.cool;
      }
      await this.send(record, fields);
      this.applied(record, 'mode', { tmode: value });
      if (value === TMODE.OFF) {
        record.readings.tstate = 0;
      }
      logger.info(`${this.label(record)}: mode set to ${MODE_KEYS[value]}`);
      await this.publishStates(record);
    });
  }

  setFan(record, value) {
    return this.exclusive(record, async () => {
      const fmode = gladysToFan(value);
      if (fmode === undefined || (fmode === FMODE.CIRCULATE && !isCT80(record.info.model))) {
        throw new ActionFailure(ERRORS.invalidValue);
      }
      await this.freshRead(record);
      await this.send(record, { fmode });
      this.applied(record, 'fan', { fmode });
      logger.info(`${this.label(record)}: fan set to ${FAN_KEYS[fmode]}`);
      await this.publishStates(record);
    });
  }

  /** Scene action / widget: hold the setpoint, or go back to the schedule. */
  async setHold(deviceExternalId, hold) {
    this.assertControl();
    const record = this.require(deviceExternalId);
    await this.exclusive(record, async () => {
      await this.freshRead(record);
      await this.send(record, { hold: hold ? 1 : 0 });
      record.readings.hold = hold ? 1 : 0;
      logger.info(`${this.label(record)}: ${hold ? 'setpoint held' : 'back to the schedule'}`);
    });
    // Leaving the hold makes the schedule set its own setpoint: read it.
    if (!hold) {
      await this.refresh(record, { forceTargets: true });
    }
    this.requestWidgetRefresh();
  }

  /**
   * Widget: moves the setpoint of the running mode (or `which` in auto) by
   * `steps` half degrees of the unit.
   */
  async nudgeSetpoint(deviceExternalId, which, steps) {
    this.assertControl();
    const record = this.require(deviceExternalId);
    const key = which === 'cool' ? FEATURE_KEYS.TARGET_COOL : FEATURE_KEYS.TARGET_HEAT;
    const unit = this.unitOf(record, key);
    // Read and computed under the lock: two quick taps make a whole degree.
    const target = await this.exclusive(record, async () => {
      await this.freshRead(record);
      const current = record.readings[which === 'cool' ? 'cool' : 'heat'];
      if (typeof current !== 'number') {
        throw new ActionFailure(ERRORS.unreachable);
      }
      const range = SETPOINT_RANGE[unit];
      let value = setpointValue(current, unit) + steps * 0.5;
      // Set outside the range Gladys writes (at the thermostat): a step back
      // towards the range goes to its bound, a step further away is refused.
      if (steps < 0 && value > range.max) {
        value = range.max;
      } else if (steps > 0 && value < range.min) {
        value = range.min;
      }
      this.checkRange(record, key, value);
      await this.applySetpoint(record, key, value);
      return value;
    });
    return { record, key, target, unit, symbol: SYMBOL[unit] };
  }

  /** Records a value Gladys set, so the next read does not see a change at the thermostat. */
  applied(record, item, values) {
    Object.assign(record.readings, values);
    record.expected.set(item, { until: this.now() + this.timings.ownChangeMs });
  }

  // --- Check -------------------------------------------------------------------

  /** Reads every address now; the summary of the "Check" action. */
  async check() {
    await Promise.all(
      [...this.records.values()].map((record) => this.refresh(record, { forceTargets: true })),
    );
    await this.updateConnection();
    return {
      hosts: [...this.records.values()].map((record) => ({
        host: hostText(record),
        label: record.info ? this.label(record) : null,
        // This very read, not the availability (three failures in a row).
        reachable: record.lastReadOk === true,
        temperature:
          record.lastReadOk === true && typeof record.readings.temp === 'number'
            ? this.formatTemperature(record, record.readings.temp)
            : null,
      })),
      invalidHosts: this.config.invalidHosts,
      allowControl: this.config.allowControl,
    };
  }
}
