<#
 À exécuter une fois sur le poste de chaque salarié, dans sa session (pas besoin d'être administrateur) :
   .\installer-poste.ps1 -Serveur http://NOM-DU-SERVEUR:3000 -Jeton "jeton-affiche-dans-l-administration"
 Crée une tâche qui signale l'arrivée à chaque ouverture de session.
#>
param([Parameter(Mandatory)][string]$Serveur, [Parameter(Mandatory)][string]$Jeton)
$ErrorActionPreference = 'Stop'
$cible = Join-Path $env:LOCALAPPDATA 'Pointage'
New-Item -ItemType Directory -Force -Path $cible | Out-Null
Copy-Item (Join-Path $PSScriptRoot 'arrivee-auto.ps1') $cible -Force
$script = Join-Path $cible 'arrivee-auto.ps1'

$arguments = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`" -Serveur `"$Serveur`" -Jeton `"$Jeton`""
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arguments
$declencheur = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$reglages = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
Unregister-ScheduledTask -TaskName 'Pointage arrivée' -Confirm:$false -ErrorAction SilentlyContinue
Register-ScheduledTask -TaskName 'Pointage arrivée' -Action $action -Trigger $declencheur -Settings $reglages | Out-Null
Write-Host "Installé. L'arrivée sera signalée à la prochaine ouverture de session. Test immédiat : Start-ScheduledTask -TaskName 'Pointage arrivée'"
