rem Stops any listener on port 3001, starts the app, waits, and opens it.
@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -Command "$listenerPids = (Get-NetTCPConnection -LocalPort 3001 -State Listen -ErrorAction SilentlyContinue).OwningProcess; if ($listenerPids) { Stop-Process -Id $listenerPids -Force -ErrorAction SilentlyContinue }; Start-Process -FilePath 'cmd.exe' -ArgumentList '/k npm.cmd run dev -- --hostname 0.0.0.0 --port 3001' -WorkingDirectory '%~dp0' -WindowStyle Normal; Start-Sleep -Seconds 8; Start-Process 'http://localhost:3001'"
