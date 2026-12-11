@echo off
setlocal
cd /d "%~dp0"

powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\iniciar.ps1"
set "equilibriumExitCode=%errorlevel%"

if not "%equilibriumExitCode%"=="0" (
  echo.
  echo A inicializacao do Equilibrium falhou. Leia a mensagem acima e tente novamente.
  pause
)

exit /b %equilibriumExitCode%
