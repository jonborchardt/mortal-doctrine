# Test fixture for scripts/dev.test.ts: a Get-CimInstance that shadows the real one (put this
# folder first on PSModulePath) and behaves like WMI on a loaded machine. A listing of every
# process outlasts any test window: it returns only once the process that started this PowerShell
# (the launcher) has exited. The first six lookups in the current directory fail, more than a
# launcher that restarts its lookups only five times survives, with a non-terminating error as
# real CIM errors are; later lookups of one process by -Filter go to the real cmdlet.
function Get-CimInstance {
  param([Parameter(Position = 0)] [string] $ClassName, [string] $Filter)
  if (-not $Filter) {
    $launcher = (CimCmdlets\Get-CimInstance Win32_Process -Filter "ProcessId=$PID").ParentProcessId
    while (Get-Process -Id $launcher -ErrorAction Ignore) { Start-Sleep -Milliseconds 100 }
    throw 'listing every process timed out'
  }
  $failures = [int](Get-Content 'cim-failures' -ErrorAction Ignore)
  if ($failures -lt 6) {
    Set-Content 'cim-failures' ($failures + 1)
    Write-Error 'WMI is busy'
    return
  }
  CimCmdlets\Get-CimInstance @PSBoundParameters
}
