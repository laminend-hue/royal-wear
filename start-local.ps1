# Lancement LOCAL de ROYAL WEAR (http://localhost:4177). Le mot de passe n'est jamais ecrit sur disque.
$node = if (Get-Command node -ErrorAction SilentlyContinue) { "node" } else { "C:\Program Files\nodejs\node.exe" }
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $env:ROYAL_ADMIN_EMAIL) { $env:ROYAL_ADMIN_EMAIL = Read-Host "Email administrateur" }
if (-not (Test-Path "$root\work\royalwear.sqlite") -and -not $env:ROYAL_ADMIN_PASSWORD) {
  $s = Read-Host "Mot de passe administrateur (12+ caracteres)" -AsSecureString
  $env:ROYAL_ADMIN_PASSWORD = [System.Net.NetworkCredential]::new("", $s).Password
}
Write-Host "Boutique: http://localhost:4177/  |  Admin: http://localhost:4177/admin/login"
& $node "$root\outputs\royalwear-admin\server.mjs"
