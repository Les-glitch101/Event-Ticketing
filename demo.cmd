@echo off
rem Double-click this file for a phone-ready demo link.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\demo.ps1"
if errorlevel 1 pause
