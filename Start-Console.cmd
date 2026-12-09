@echo off
rem Startet den Party Console Host (Dashboard http://localhost:3010).
rem Laeuft schon etwas auf Port 3010, passiert nichts.
netstat -ano | findstr LISTENING | findstr ":3010 " >nul && exit /b 0
cd /d F:\Hermescoding\EagleConsole
set "PATH=D:\Bots\adventureland-party-console\runtime\node-v26.12.1-win-x64;%PATH%"
set "AL_DATA_DIR=F:\Hermescoding\EagleConsole\data"
set "AL_SKIP_DEP_VERIFY=1"
set "AL_BUILD_POLL_MS=60000"
node tools\hosting\start.mts --development >> data\host.log 2>&1
