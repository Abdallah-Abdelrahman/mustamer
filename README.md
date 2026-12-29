# Mustamer (مستمر)

Personal iPhone app based on the *Make Time* method (Highlight, Reflect): a daily Highlight, timed tasks with custom-sound alerts, an evening Reflect, streaks and badges. Expo / React Native, offline, single user, installed from the laptop with iloader (Import IPA, over USB).

- Spec (approved v3): [`docs/spec.md`](docs/spec.md)
- Picked mockups and sound samples: [`docs/mockups/`](docs/mockups/)
- Work is tracked as GitHub issues T1-T19 (spike → core → adapters → UI).
- Install: the `Mustamer.ipa` asset of the latest release, installed from the laptop with iloader (Import IPA, over USB). Each release's notes are the manual test script ([`docs/manual-test.md`](docs/manual-test.md)).

## Branches
- `dev` is the default branch. Every PR targets `dev`.
- `main` gets releases only.

## Code layout
- `src/core`: pure TypeScript rules, no platform imports (lint-enforced). Time comes in through an injected `Clock`.
- `src/adapters`: thin platform shells (SQLite, notifications, files).
- `src/ui`: React Native screens.

`npm run lint`, `npm run typecheck`, `npm test` run on every PR (Linux). The unsigned IPA is built on macOS only for `v*` tags or a manual run of the **IPA** workflow, and published as a release asset.

## License

MIT, see [LICENSE](LICENSE).

The adhan in `assets/sounds/a1-adhan.caf` is a 29.5 s cut of "The Adhan - Muslim Call to Prayer" by Aaqib Azeez (Wikimedia Commons, CC0). The other alert sounds are generated for this project and fall under the MIT license.
