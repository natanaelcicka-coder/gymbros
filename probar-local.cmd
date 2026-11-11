@echo off
rem Doble clic: levanta GymBrOS en tu maquina (ver tools/dev/probar-local.ps1).
rem Con datos de prueba: probar-local.cmd -ConDatos   Para apagar: probar-local.cmd -Detener
where pwsh >nul 2>nul
if %errorlevel%==0 (
  pwsh -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\dev\probar-local.ps1" %*
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\dev\probar-local.ps1" %*
)
pause
