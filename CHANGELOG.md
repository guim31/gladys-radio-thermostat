# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

### Changed

- Declared for the United States only (`countries: ["US"]`): the Gladys catalog
  of an instance located elsewhere no longer lists it in its browse views (the
  search still finds it). Requires Gladys 5.3.0 or later.

## [1.0.0] - 2026-12-04

### Added

- Radio Thermostat Wi-Fi thermostats (CT30, CT50, CT80, 3M Filtrete) on the local network, by their IP
  address: room temperature, heating and cooling setpoints, mode, running state, fan mode, and humidity on the
  CT80.
- Control of the setpoints (to the half degree), the mode and the fan, once allowed in the configuration (off
  by default). Setpoints are temporary, or held with an option.
- Celsius or Fahrenheit; the integration converts the thermostat's Fahrenheit to the half degree.
- Scene triggers "Changed on the thermostat" and "Thermostat not answering", scene action "Hold or resume the
  schedule", and a "Radio Thermostat" dashboard widget.
- "Check the thermostats" button in the configuration.
- Documentation in English, French, German and Spanish.

[Unreleased]: https://github.com/guim31/gladys-radio-thermostat/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-radio-thermostat/releases/tag/v1.0.0
