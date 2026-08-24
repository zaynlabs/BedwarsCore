@echo off
setlocal enabledelayedexpansion

:: Use clean UTF-8 text
chcp 65001 >nul

echo =======================================================
echo   Bedwars Core -^> Minecraft Bedrock Installer
echo =======================================================
echo.

set "SCRIPT_DIR=%~dp0"
set "BP_SOURCE=%SCRIPT_DIR%behavior_pack"
set "RP_SOURCE=%SCRIPT_DIR%resource_pack"

set "MINECRAFT_GAMES=%APPDATA%\Minecraft Bedrock\users\shared\games\com.mojang"
set "DEV_BP=%MINECRAFT_GAMES%\development_behavior_packs"
set "DEV_RP=%MINECRAFT_GAMES%\development_resource_packs"

set "TARGET_BP=%DEV_BP%\Bedwars_BP"
set "TARGET_RP=%DEV_RP%\Bedwars_RP"

:: Check that our project folders are here
if not exist "%BP_SOURCE%" (
    echo [Error] Could not find the behavior_pack folder!
    echo Please make sure this file is inside your main Bedwars project folder.
    goto :finish_error
)

if not exist "%RP_SOURCE%" (
    echo [Error] Could not find the resource_pack folder!
    echo Please make sure this file is inside your main Bedwars project folder.
    goto :finish_error
)

:: Create Minecraft development folders if they don't exist yet
if not exist "%DEV_BP%" mkdir "%DEV_BP%"
if not exist "%DEV_RP%" mkdir "%DEV_RP%"

echo 1. Cleaning up old files...
if exist "%TARGET_BP%" (
    echo    - Removing old Behavior Pack...
    rmdir /s /q "%TARGET_BP%"
)
if exist "%DEV_BP%\behavior_pack" (
    rmdir /s /q "%DEV_BP%\behavior_pack"
)

if exist "%TARGET_RP%" (
    echo    - Removing old Resource Pack...
    rmdir /s /q "%TARGET_RP%"
)
if exist "%DEV_RP%\resource_pack" (
    rmdir /s /q "%DEV_RP%\resource_pack"
)
echo    - Cleanup complete!
echo.

echo 2. Installing Behavior Pack...
robocopy "%BP_SOURCE%" "%TARGET_BP%" /E /NFL /NDL /NJH /NJS /nc /ns /np >nul
if %ERRORLEVEL% GEQ 8 (
    echo [Error] Could not copy the Behavior Pack!
    goto :finish_error
)
echo    - Behavior Pack installed!
echo.

echo 3. Installing Resource Pack...
robocopy "%RP_SOURCE%" "%TARGET_RP%" /E /NFL /NDL /NJH /NJS /nc /ns /np >nul
if %ERRORLEVEL% GEQ 8 (
    echo [Error] Could not copy the Resource Pack!
    goto :finish_error
)
echo    - Resource Pack installed!
echo.

echo =======================================================
echo   All done! Open Minecraft Bedrock and test your packs.
echo =======================================================
echo.
pause
exit /b 0

:finish_error
echo.
echo [Failed] Installation stopped.
echo.
pause
exit /b 1
