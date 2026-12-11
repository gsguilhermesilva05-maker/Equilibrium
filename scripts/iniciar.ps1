$ErrorActionPreference = 'Stop'
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$npmCommand = Get-Command npm.cmd -ErrorAction SilentlyContinue
$nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue

if (-not $nodeCommand) {
  Write-Error 'Node.js não foi encontrado no PATH. Instale ou repare o Node.js e abra um novo terminal.'
  exit 1
}
if (-not $npmCommand) {
  Write-Error 'npm.cmd não foi encontrado no PATH do Windows. Repare a instalação do Node.js.'
  exit 1
}

Push-Location $projectRoot
try {
  $viteEntry = Join-Path $projectRoot 'node_modules\vite\bin\vite.js'
  if (-not (Test-Path -LiteralPath $viteEntry)) {
    Write-Host 'As dependências necessárias do Equilibrium não estão instaladas.' -ForegroundColor Yellow
    Write-Host 'A recuperação segura usa npm.cmd install e não remove node_modules.'
    $answer = Read-Host 'Deseja instalar as dependências agora? [s/N]'
    if ($answer -notin @('s', 'S', 'sim', 'Sim', 'SIM')) {
      Write-Host 'Instalação cancelada. Para tentar mais tarde, execute npm.cmd install nesta pasta.'
      exit 2
    }
    & $npmCommand.Source install --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) {
      Write-Error "npm.cmd install falhou com código $LASTEXITCODE. A saída original do npm está acima."
      exit $LASTEXITCODE
    }
    if (-not (Test-Path -LiteralPath $viteEntry)) {
      Write-Error 'A instalação terminou, mas o Vite ainda não foi encontrado em node_modules.'
      exit 1
    }
  }

  Write-Host "Pasta do projeto: $projectRoot"
  & $npmCommand.Source run dev
  $serverExitCode = $LASTEXITCODE
  if ($serverExitCode -ne 0) {
    Write-Error "O inicializador do Equilibrium encerrou com código $serverExitCode. Consulte a saída original acima."
  }
  exit $serverExitCode
}
finally {
  Pop-Location
}
