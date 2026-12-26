param(
    [Parameter(Mandatory=$true)][string]$Launcher,
    [Parameter(Mandatory=$true)][string]$ProtectedKey,
    [string]$Notes = ''
)
$ErrorActionPreference='Stop'
$key = Get-Content -LiteralPath $ProtectedKey | ConvertTo-SecureString
$credential = [System.Management.Automation.PSCredential]::new('YTJ', $key)
$credential.GetNetworkCredential().Password | node "$PSScriptRoot/sign.cjs" $Launcher $Notes
if ($LASTEXITCODE) {throw 'Signing failed'}

