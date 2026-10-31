@echo off
rem Eagle XP-Optimizer: waehlt alle 10 Minuten das Ziel mit der besten XP/h (nur sichere Ziele). Strg+C beendet.
set AL_DATA_DIR=%~dp0data
"D:\Bots\adventureland-party-console\runtime\node-v26.12.1-win-x64\node.exe" "%~dp0tools\eagle\xp-auto.mts" --apply %*
pause
