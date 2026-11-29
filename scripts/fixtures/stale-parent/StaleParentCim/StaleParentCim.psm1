# Test fixture for scripts/dev.test.ts: a Get-CimInstance that shadows the real one (put this
# folder first on PSModulePath) and shows the process chain as the launcher sees it under Git
# Bash, where the MSYS shell that runs the `pnpm` shim names a parent that no longer exists. The
# second lookup is shown as that shell (`sh.exe`) with such a parent. Looking that parent up
# finds nothing and leaves this PowerShell's PID in `stale-parent-looked-up` in the current
# directory.
$script:lookups = 0
$script:stale = 2147483644
function Get-CimInstance {
  param([Parameter(Position = 0)] [string] $ClassName, [string] $Filter)
  if ($Filter -eq "ProcessId=$script:stale") {
    Set-Content 'stale-parent-looked-up' $PID
    return
  }
  $found = CimCmdlets\Get-CimInstance @PSBoundParameters
  $script:lookups++
  if ($script:lookups -ne 2 -or -not $found) { return $found }
  [pscustomobject]@{ Name = 'sh.exe'; CommandLine = $found.CommandLine; ParentProcessId = $script:stale }
}
