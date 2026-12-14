$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$plugin = Join-Path $repo 'server-plugin'
$provenancePath = Join-Path $PSScriptRoot 'provenance.json'
$provenance = Get-Content -LiteralPath $provenancePath -Raw | ConvertFrom-Json -AsHashtable
$package = Get-Content -LiteralPath (Join-Path $plugin 'package.json') -Raw | ConvertFrom-Json -AsHashtable
$allowed = @('server-plugin/package.json','server-plugin/index.cjs','server-plugin/route-diagnostics.cjs','server-plugin/diagnostic-build.json','server-plugin/plugin-update.cjs','server-plugin/update-installer.cjs')
$utf8 = [System.Text.UTF8Encoding]::new($false)
function Bytes($file) { return $utf8.GetBytes(([IO.File]::ReadAllText($file,$utf8) -replace "`r`n", "`n")) }
function Hash($bytes) { return [Convert]::ToHexString(([Security.Cryptography.SHA256]::Create().ComputeHash($bytes))).ToLowerInvariant() }
foreach ($entry in $provenance.sharedPluginFiles.GetEnumerator()) {
    if ($entry.Key -in $allowed) { continue }
    $file = Join-Path $repo ($entry.Key.Replace('/',[IO.Path]::DirectorySeparatorChar))
    if ((Hash (Bytes $file)) -ne $entry.Value) { throw "Unrelated plugin file changed: $($entry.Key)" }
}
$critical = @('index.cjs','package.json','100log-store.cjs','100log-connections.cjs','turn-routes.cjs','native-config.cjs','route-diagnostics.cjs')
$hashes = [ordered]@{}
foreach ($name in $critical) { $hashes[$name] = Hash (Bytes (Join-Path $plugin $name)) }
$build = @{ version = $package.version; files = $hashes }
[IO.File]::WriteAllText((Join-Path $plugin 'diagnostic-build.json'),(($build | ConvertTo-Json -Depth 20) + "`n"),$utf8)
$files = Get-ChildItem -LiteralPath $plugin -File -Recurse | Sort-Object FullName
$manifestFiles = @()
$provenanceFiles = [ordered]@{}
foreach ($file in $files) {
    $relative = [IO.Path]::GetRelativePath($plugin,$file.FullName).Replace('\','/')
    $data = Bytes $file.FullName
    $digest = Hash $data
    $manifestFiles += [ordered]@{ path = $relative; bytes = $data.Length; sha256 = $digest }
    $provenanceFiles["server-plugin/$relative"] = $digest
}
$provenance.sharedPluginVersion = $package.version
$provenance.sharedPluginFiles = $provenanceFiles
[IO.File]::WriteAllText($provenancePath,(($provenance | ConvertTo-Json -Depth 100) + "`n"),$utf8)
$manifest = [ordered]@{ name = $package.name; version = $package.version; files = $manifestFiles }
[IO.File]::WriteAllText((Join-Path $repo 'downloads/plugin-manifest.json'),(($manifest | ConvertTo-Json -Depth 20) + "`n"),$utf8)
$zipPath = Join-Path $repo "downloads/scenelog-server-plugin-v$($package.version).zip"
$stream = [IO.File]::Open($zipPath,[IO.FileMode]::Create)
try {
    $zip = [IO.Compression.ZipArchive]::new($stream,[IO.Compression.ZipArchiveMode]::Create,$false)
    try {
        foreach ($file in $files) {
            $relative = [IO.Path]::GetRelativePath($plugin,$file.FullName).Replace('\','/')
            $entry = $zip.CreateEntry("scene-reader-jev/$relative",[IO.Compression.CompressionLevel]::Optimal)
            $entryStream = $entry.Open()
            try { $data = Bytes $file.FullName; $entryStream.Write($data,0,$data.Length) }
            finally { $entryStream.Dispose() }
        }
    } finally { $zip.Dispose() }
} finally { $stream.Dispose() }
Write-Output "Packaged plugin $($package.version): $($files.Count) files"
