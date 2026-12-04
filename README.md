# Radio Thermostat for Gladys Assistant

A [Gladys Assistant](https://gladysassistant.com) integration for the **Radio Thermostat Wi-Fi thermostats**
(CT30, CT50, CT80, and the 3M Filtrete models built on them), over their **local HTTP API**: no account, no
cloud.

> **Developed without the hardware: feedback welcome.** Everything was built from the public "Radio Thermostat
> Wi-Fi API" documentation and the open-source libraries that use it, and tested against a simulated
> thermostat (`test/helpers/fakeThermostat.js`). Please report what your model does in the
> [issues](https://github.com/guim31/gladys-radio-thermostat/issues).
>
> Not affiliated with, endorsed by or connected to Radio Thermostat Company of America or 3M. Filtrete is a
> trademark of 3M.

## Features

One Gladys device per thermostat:

- **Readings**: room temperature, heating and cooling setpoints, mode (off, heat, cool, auto), what the HVAC
  does now (idle, heating, cooling), fan mode, and humidity on the CT80.
- **Controls**, once allowed in the configuration (off by default): setpoints to the half degree, mode, fan
  (auto, on, circulate on the CT80). Setpoints are sent with the current mode, temporary or held (option).
- Celsius or Fahrenheit: the thermostat speaks °F, the integration converts to the half degree.
- **Scene triggers** _Changed on the thermostat_ (mode, setpoint or fan changed by hand, not by Gladys nor the
  schedule) and _Thermostat not answering_.
- **Scene action** _Hold or resume the schedule_.
- **Dashboard widget**: temperature, humidity, what it does now, the setpoint of the mode, schedule state,
  half-degree buttons and a hold button.
- Four languages: English, French, German, Spanish.

## Requirements

- Gladys Assistant **5.3.0** or later (thermostat mode and running-state features since 5.2.0, catalog countries since 5.3.0).
- The thermostat on your Wi-Fi, on the same network as Gladys, with a fixed IP address.

## Installation

In Gladys: **Integrations → Install from GitHub**, `https://github.com/guim31/gladys-radio-thermostat` (or
install it from the store once listed). Then, in its **Configuration** tab, enter the IP address of each
thermostat, choose the unit, allow control if you want it, save, and add the devices from the **Discovery** tab.
Full guide: [English](docs/en.md), [Français](docs/fr.md), [Deutsch](docs/de.md), [Español](docs/es.md).

## How it works

- `src/radiotherm/client.js`: the HTTP client (`GET /sys`, `/sys/name`, `/tstat/model`, `/tstat`,
  `/tstat/ttemp`, `/tstat/humidity`, `POST /tstat`), one request at a time per thermostat, a pause between two,
  20 s time-out, no keep-alive; `-1` values mean busy.
- `src/hub.js`: reading timer (1 min by default), states (deduplicated, heartbeat), commands, unreachable
  detection, the two triggers.
- `src/units.js`: °F ↔ °C, setpoints to the half degree.

The Gladys sandbox runs integrations on a Docker bridge: no broadcast or SSDP, but unicast HTTP to a LAN address
goes through. Hence the IP addresses in the configuration. Gladys never polls the devices
(`should_poll: false`, see GladysAssistant/Gladys#3198): the container reads them itself.

## Checked, and what was not

Checked here: the tests (`npm test`) against the SDK's fake Gladys and fake thermostats over real HTTP (CT30,
CT50, CT80 fixtures); the Docker image under the Gladys sandbox constraints, against a fake thermostat in
another container.

Not checked: a real thermostat, a real Gladys instance. The fixtures are reconstructed from the API
documentation and the radiotherm library, not captured from a device.

## Limitations

- Local API only, HTTP without authentication (the thermostat's own design).
- No automatic discovery: the vendor discovery is a multicast exchange the container cannot see.
- Not exposed: weekly schedules, CT80 program modes, energy LED, remote temperature, CT80 humidifier and
  dehumidifier.

## Development

```bash
npm ci
npm run format:check
npm run lint
npm test
node tools/fake-thermostat.mjs ct80 8080 127.0.0.1   # a fake CT80 on port 8080
```

Releases go through **Actions → Release** (see `CLAUDE.md`).

## Credits

- [radiotherm](https://github.com/mhrivnak/radiotherm) by Michael Hrivnak and contributors (BSD-3-Clause): the
  API knowledge, model list, busy detection and the test values the fixtures start from.
- [Home Assistant radiotherm integration](https://github.com/home-assistant/core/tree/dev/homeassistant/components/radiotherm)
  (Apache-2.0): the mode, fan and setpoint behaviour, the time-outs.
- [openHAB Radio Thermostat binding](https://www.openhab.org/addons/bindings/radiothermostat/) (EPL-2.0):
  documentation of the slowness and of the CT80 specifics.
- Cover: the Radio Thermostat Company of America logo, from the company's website (radiothermostat.com,
  2019 archive). Trademark of its owner, used to identify the supported devices.

## License

[Apache-2.0](LICENSE)
