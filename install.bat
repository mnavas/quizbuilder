@echo off
rem Installs QuizBuilder on Windows. Double-click this file.
rem It needs Docker Desktop, and tells you where to get it if it is missing.
cd /d "%~dp0"
call quizbuilder.bat install
echo.
if not defined CI pause
