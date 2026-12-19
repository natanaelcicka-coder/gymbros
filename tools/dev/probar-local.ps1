# Levanta GymBrOS completo en tu máquina: Supabase local (Docker), la app y la Admin.
# Se usa con doble clic en probar-local.cmd (raíz del repo), o desde una terminal:
#   .\probar-local.cmd             → levanta todo y abre el navegador
#   .\probar-local.cmd -ConDatos   → además crea una cuenta y un gimnasio de prueba
#   .\probar-local.cmd -Detener    → apaga Supabase y Docker
#   .\probar-local.cmd -Codigo     → el código de 6 números de la cuenta de prueba
param([switch]$ConDatos, [switch]$Detener, [switch]$Codigo)
# Continue: en Windows PowerShell 5.1, con Stop, cualquier aviso por stderr (p. ej. "hay una versión nueva
# de Supabase") cortaría el script. Los errores reales se revisan con $LASTEXITCODE y throw.
$ErrorActionPreference = 'Continue'
$root = Resolve-Path "$PSScriptRoot\..\.."
Set-Location $root
$pnpm = 'npx -y pnpm@10.34.9'

function Paso($texto) { Write-Host "`n==> $texto" -ForegroundColor Green }

if ($Codigo) { node --conditions=react-server tools/dev/datos-demo.mjs codigo; exit $LASTEXITCODE }

if ($Detener) {
  Paso 'Apagando Supabase local'
  npx supabase stop
  Paso 'Apagando Docker'
  docker desktop stop 2>$null
  Write-Host 'Listo. La ventana de la app se cierra a mano (o Ctrl+C adentro).'
  exit 0
}

# 1. Docker: Supabase local corre adentro.
Paso 'Revisando Docker'
docker info *> $null
if ($LASTEXITCODE -ne 0) {
  $exe = @("$env:ProgramFiles\Docker\Docker\Docker Desktop.exe", "$env:LOCALAPPDATA\Programs\DockerDesktop\Docker Desktop.exe") |
    Where-Object { Test-Path $_ } | Select-Object -First 1
  if (-not $exe) { throw 'No encuentro Docker Desktop. Instalalo desde https://www.docker.com/products/docker-desktop/ y volvé a probar.' }
  Write-Host 'Abriendo Docker Desktop (puede tardar un minuto)...'
  Start-Process $exe
  $limite = (Get-Date).AddMinutes(4)
  do { Start-Sleep 3; docker info *> $null } until ($LASTEXITCODE -eq 0 -or (Get-Date) -gt $limite)
  if ($LASTEXITCODE -ne 0) { throw 'Docker no arrancó. Abrilo a mano, esperá que diga "Engine running" y volvé a probar.' }
}

# 2. Dependencias (solo la primera vez).
if (-not (Test-Path 'node_modules')) { Paso 'Instalando dependencias'; Invoke-Expression "$pnpm install" }

# 3. Supabase local. La primera vez baja las imágenes (varios minutos).
Paso 'Levantando Supabase local'
npx supabase start
if ($LASTEXITCODE -ne 0) { throw 'Supabase no arrancó. Mirá el mensaje de arriba.' }
$sb = @{}
npx supabase status -o env 2>$null | ForEach-Object { if ($_ -match '^(\w+)="?(.*?)"?$') { $sb[$matches[1]] = $matches[2] } }

# 4. Variables de entorno locales. Las claves de cifrado se generan una vez y se conservan,
#    si no, lo que ya se guardó cifrado no se podría leer.
function Leer($archivo) {
  $vars = [ordered]@{}
  if (Test-Path $archivo) { Get-Content $archivo | ForEach-Object { if ($_ -match '^([A-Z_]+)=(.*)$') { $vars[$matches[1]] = $matches[2] } } }
  return $vars
}
function Escribir($archivo, $vars, $titulo) {
  $texto = "# $titulo`n# Lo genera tools/dev/probar-local.ps1. Solo para tu máquina: nunca se sube a git.`n"
  foreach ($k in $vars.Keys) { $texto += "$k=$($vars[$k])`n" }
  $ruta = Join-Path $root $archivo
  [IO.File]::WriteAllText($ruta, $texto, (New-Object Text.UTF8Encoding $false))
  # Cifrado de Windows (EFS): solo tu usuario puede leer las claves del disco. Si el disco no es NTFS, sigue igual.
  cipher /e /a "$ruta" *> $null
}
function Clave() { $b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b) }

Paso 'Escribiendo las variables locales'
$app = Leer 'apps\app\.env.local'
$app['NEXT_PUBLIC_SUPABASE_URL'] = $sb['API_URL']
$app['NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'] = $sb['PUBLISHABLE_KEY']
$app['SUPABASE_SECRET_KEY'] = $sb['SECRET_KEY']
$app['NEXT_PUBLIC_APP_URL'] = 'http://localhost:3000'
if (-not $app['FIELD_ENC_KEYS']) { $app['FIELD_ENC_KEYS'] = "{`"klocal`":`"$(Clave)`"}"; $app['FIELD_ENC_ACTIVE_KEY'] = 'klocal' }
if (-not $app['BLIND_INDEX_KEY']) { $app['BLIND_INDEX_KEY'] = Clave }
if (-not $app['TERMS_VERSION']) { $app['TERMS_VERSION'] = '1'; $app['PRIVACY_VERSION'] = '1' }
Escribir 'apps\app\.env.local' $app 'GymBrOS App en local'

$adm = Leer 'apps\admin\.env.local'
$adm['NEXT_PUBLIC_SUPABASE_URL'] = $sb['API_URL']
$adm['NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'] = $sb['PUBLISHABLE_KEY']
$adm['ADMIN_DEV_BYPASS_ACCESS'] = '1'  # salta Cloudflare Access, solo en localhost y en desarrollo
$adm['CF_ACCESS_TEAM_DOMAIN'] = 'https://local.cloudflareaccess.com'
$adm['CF_ACCESS_AUD'] = 'local'
foreach ($k in 'FIELD_ENC_KEYS', 'FIELD_ENC_ACTIVE_KEY', 'BLIND_INDEX_KEY') { $adm[$k] = $app[$k] }
Escribir 'apps\admin\.env.local' $adm 'GymBrOS Admin en local'

# 5. Datos de prueba (opcional).
if ($ConDatos) {
  Paso 'Creando la cuenta y el gimnasio de prueba'
  foreach ($k in 'FIELD_ENC_KEYS', 'FIELD_ENC_ACTIVE_KEY', 'BLIND_INDEX_KEY') { Set-Item "env:$k" $app[$k] }
  node --conditions=react-server tools/dev/datos-demo.mjs $sb['API_URL'] $sb['PUBLISHABLE_KEY'] $sb['SECRET_KEY']
  if ($LASTEXITCODE -ne 0) { throw 'No se pudieron crear los datos de prueba.' }
}

# 6. La app y la Admin en otra ventana (cerrala para apagarlas).
Paso 'Arrancando la app (:3000) y la Admin (:3001) en otra ventana'
$shell = if (Get-Command pwsh -ErrorAction SilentlyContinue) { 'pwsh' } else { 'powershell' }
Start-Process $shell -ArgumentList '-NoExit', '-Command', "Set-Location '$root'; `$host.UI.RawUI.WindowTitle = 'GymBrOS (cerrá esta ventana para apagar)'; $pnpm dev"
$limite = (Get-Date).AddMinutes(3)
do { Start-Sleep 2; try { Invoke-WebRequest 'http://localhost:3000' -UseBasicParsing -TimeoutSec 5 *> $null; $ok = $true } catch { $ok = $false } } until ($ok -or (Get-Date) -gt $limite)

Start-Process 'http://localhost:3000'
Start-Process 'http://localhost:3001'
Write-Host @"

Listo. Quedó abierto:
  App (landing, socio y panel del gimnasio):  http://localhost:3000
  Admin (gimnasios, planes, landing):         http://localhost:3001
  Correos de prueba (confirmar cuenta, etc.): $($sb['MAILPIT_URL'])
  Base de datos (Supabase Studio):            $($sb['STUDIO_URL'])

Para crear tu propia cuenta: Registrate en la app, confirmá el mail en "Correos de prueba"
y activá el segundo factor con Google Authenticator. Para apagar: .\probar-local.cmd -Detener
"@ -ForegroundColor Cyan
