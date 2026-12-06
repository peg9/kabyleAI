<#
 Installe le serveur de pointage sur Windows Server : il démarre avec la machine, sans session ouverte.
 À lancer dans PowerShell en administrateur, depuis le dossier "pointage" :
   .\windows\installer-serveur.ps1 -MotDePasseAdmin "un-mot-de-passe-long"
 Prérequis : Node.js 20 ou plus (https://nodejs.org), accessible dans le PATH.
#>
param(
  [Parameter(Mandatory)][string]$MotDePasseAdmin,
  [int]$Port = 3000
)
$ErrorActionPreference = 'Stop'
if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole('Administrators')) {
  throw "Lancez PowerShell en tant qu'administrateur."
}
$dossier = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$node = (Get-Command node -ErrorAction Stop).Source
if ([int](& $node -p "process.versions.node.split('.')[0]") -lt 20) { throw "Node.js 20 ou plus est requis." }

# Configuration lue par server.js (le mot de passe n'est pas dans la tâche planifiée)
$envFile = Join-Path $dossier '.env'
@("ADMIN_PASSWORD=$MotDePasseAdmin", "PORT=$Port", "TZ=Europe/Paris") | Set-Content -Path $envFile -Encoding ascii
icacls $envFile /inheritance:r /grant:r "SYSTEM:(R)" "Administrators:(F)" | Out-Null   # lisible par SYSTEM et les administrateurs seulement

# Ouverture du port pour le réseau local
Remove-NetFirewallRule -DisplayName 'Pointage' -ErrorAction SilentlyContinue
New-NetFirewallRule -DisplayName 'Pointage' -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow -Profile Domain,Private | Out-Null

# Tâche planifiée : démarrage avec Windows, relance en cas d'arrêt
$action    = New-ScheduledTaskAction -Execute $node -Argument 'server.js' -WorkingDirectory $dossier
$declencheur = New-ScheduledTaskTrigger -AtStartup
$compte    = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$reglages  = New-ScheduledTaskSettingsSet -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) `
             -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Unregister-ScheduledTask -TaskName 'Pointage' -Confirm:$false -ErrorAction SilentlyContinue
Register-ScheduledTask -TaskName 'Pointage' -Action $action -Trigger $declencheur -Principal $compte -Settings $reglages | Out-Null
Start-ScheduledTask -TaskName 'Pointage'

Start-Sleep -Seconds 3
try {
  Invoke-WebRequest "http://localhost:$Port/" -UseBasicParsing | Out-Null
  Write-Host "Serveur démarré : http://$($env:COMPUTERNAME):$Port/   Administration : /admin"
} catch {
  Write-Warning "Le serveur ne répond pas encore. Vérifiez : Get-ScheduledTaskInfo -TaskName Pointage"
}
