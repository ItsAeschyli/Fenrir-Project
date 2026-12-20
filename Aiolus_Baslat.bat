@echo off
chcp 65001 >nul
title Aiolus
cd /d "%~dp0"
where py >nul 2>nul && (py -3 aiolus_server.py & goto son)
where python >nul 2>nul && (python aiolus_server.py & goto son)
echo Python bulunamadi. https://www.python.org/downloads/ adresinden Python 3.10 veya ustunu kurun.
:son
pause
