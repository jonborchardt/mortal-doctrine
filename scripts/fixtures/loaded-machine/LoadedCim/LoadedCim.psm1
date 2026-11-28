# Test fixture for scripts/dev.test.ts: a Get-CimInstance that shadows the real one (put this
# folder first on PSModulePath) and behaves like WMI on a loaded machine. A listing of every
# process outlasts any test window: it returns only once the process that started this PowerShell
# (the launcher) has exited. The first lookup in the current directory fails; later lookups of one
# process by -Filter go to the real cmdlet.
function Get-CimInstance {
  param([Parameter(Position = 0)] [string] $ClassName, [string] $Filter)
  if (-not $Filter) {
    $launcher = (CimCmdlets\Get-CimInstance Win32_Process -Filter "ProcessId=$PID").ParentProcessId
    while (Get-Process -Id $launcher -ErrorAction Ignore) { Start-Sleep -Milliseconds 100 }
    throw 'listing every process timed out'
  }
  if (-not (Test-Path 'failed-once')) {
    New-Item 'failed-once' | Out-Null
    throw 'WMI is busy'
  }
  CimCmdlets\Get-CimInstance @PSBoundParameters
}
