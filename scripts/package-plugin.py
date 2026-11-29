"""Build the plugin ZIP and verified one-command updater manifest."""
from pathlib import Path
import hashlib
import json
import zipfile

root = Path(__file__).resolve().parents[1]
plugin = root / 'server-plugin'
package = json.loads((plugin / 'package.json').read_text(encoding='utf-8'))
# Package the same pure decision and memory rules used by the extension and headless runner.
import re
runtime = plugin / 'runtime'
runtime.mkdir(exist_ok=True)
(runtime / 'package.json').write_text('{"type":"module"}\n', encoding='utf-8')
src = root / 'src'
pending = [src / 'decision/classify.js', src / 'vendor/100log/memory-engine.js']
copied = set()
while pending:
    source = pending.pop().resolve()
    if source in copied:
        continue
    copied.add(source)
    target = runtime / source.relative_to(src)
    target.parent.mkdir(parents=True, exist_ok=True)
    code = source.read_text(encoding='utf-8')
    target.write_text(code, encoding='utf-8')
    for spec in re.findall(r"""(?:from\s+|import\s*)['"](\.[^'"]+)['"]""", code):
        pending.append(source.parent / spec.partition('?')[0])
provenance_path = root / 'scripts/provenance.json'
provenance = json.loads(provenance_path.read_text(encoding='utf-8'))
# Retire only files recorded as generated in the previous plugin manifest.
expected = {runtime / module.relative_to(src) for module in copied}
for old in runtime.rglob('*.js'):
    if old in expected:
        continue
    previous_hash = provenance['sharedPluginFiles'].get(old.relative_to(root).as_posix())
    if previous_hash != hashlib.sha256(old.read_bytes().replace(b'\r\n', b'\n')).hexdigest():
        raise ValueError(f'Unexpected file in generated plugin runtime: {old}')
    old.unlink()
files = sorted(p for p in plugin.rglob('*') if p.is_file())
contents = {p: p.read_bytes().replace(b'\r\n', b'\n') for p in files}
provenance['sharedPluginVersion'] = package['version']
provenance['sharedPluginFiles'] = {
    p.relative_to(root).as_posix(): hashlib.sha256(p.read_bytes().replace(b'\r\n', b'\n')).hexdigest()
    for p in files
}
provenance_path.write_text(json.dumps(provenance, indent=2) + '\n', encoding='utf-8')
manifest = {'name': package['name'], 'version': package['version'], 'files': [
    {'path': p.relative_to(plugin).as_posix(), 'bytes': len(contents[p]),
     'sha256': hashlib.sha256(contents[p]).hexdigest()} for p in files
]}
(root / 'downloads/plugin-manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
with zipfile.ZipFile(root / f"downloads/scenelog-server-plugin-v{package['version']}.zip", 'w', zipfile.ZIP_DEFLATED) as archive:
    for file in files:
        info = zipfile.ZipInfo('scene-reader-jev/' + file.relative_to(plugin).as_posix(), (2026, 1, 1, 0, 0, 0))
        info.compress_type = zipfile.ZIP_DEFLATED
        archive.writestr(info, contents[file])
print(f"Packaged plugin {package['version']}: {len(files)} files")
