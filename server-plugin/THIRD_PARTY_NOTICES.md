# Native runtime sources

The native SillyTavern computation in `vendor/sillytavern` is derived from
SillyTavern 1.19.1, https://github.com/SillyTavern/SillyTavern, under the GNU
Affero General Public License version 3. The complete license is included in
`vendor/sillytavern/LICENSE`. Adaptations and their generation script are provided
in the SceneLog source repository, https://github.com/chatsi-svg/Scenelog.
`vendor/sillytavern/source.json` records the original files and SHA-256 hashes;
`scripts/package-native-runtime.cjs` reproduces the extracted computation and
explicit Node host bindings. No browser executable or browser automation library
is included or installed.

Chevrotain is included with its Apache 2.0 license at
`vendor/sillytavern/chevrotain-LICENSE.txt`; its version is recorded in source.json.
Other Node dependencies are resolved from the host SillyTavern installation and
retain their respective licenses.

The Knowledge Vault integration is derived from bongbong11/Knowledge-isolation
0.1.14, https://github.com/bongbong11/Knowledge-isolation. Its source hashes and
adaptation are recorded in `vendor/knowledge-vault/source.json`. The original
selection, injection, storage and analysis rules are retained; browser UI setup is
replaced by explicit native initialization. Reproduce it using
`scripts/package-vault-runtime.cjs` in the SceneLog repository.

The packaged `runtime` modules are generated from SceneLog's `src` modules by
`scripts/package-plugin.py`; `scripts/provenance.json` records their package hashes.
