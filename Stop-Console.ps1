# Beendet Host, Koordinator und Charaktere der Eagle Console und raeumt verwaiste Lock-Dateien auf.
$procs = Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'hosting.start.mts|EagleConsole|adventureland-party-console' }
$hostP = $procs | Where-Object { $_.CommandLine -match 'hosting.start.mts' }
$rest = $procs | Where-Object { $_.CommandLine -notmatch 'hosting.start.mts' }
foreach($p in $hostP){ Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep 2
foreach($p in $rest){ Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep 2
Remove-Item 'F:\Hermescoding\EagleConsole\data\localStorage\*.writer.lock' -Force -ErrorAction SilentlyContinue
"Eagle Console beendet."
