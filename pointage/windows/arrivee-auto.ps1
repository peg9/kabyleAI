# Appelé à l'ouverture de session : signale l'arrivée au serveur. Sans effet si le salarié a déjà pointé aujourd'hui.
param([Parameter(Mandatory)][string]$Serveur, [Parameter(Mandatory)][string]$Jeton)
$corps = @{ token = $Jeton } | ConvertTo-Json
# Le réseau peut ne pas être prêt juste après l'ouverture de session : 10 essais espacés de 15 secondes.
for ($i = 0; $i -lt 10; $i++) {
  try {
    Invoke-RestMethod -Method Post -Uri "$($Serveur.TrimEnd('/'))/api/auto-arrival" -ContentType 'application/json' -Body $corps -TimeoutSec 10 | Out-Null
    exit 0
  } catch {
    if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 403) { exit 1 }  # jeton refusé : inutile de réessayer
    Start-Sleep -Seconds 15
  }
}
exit 1
