@echo off
chcp 65001 >nul
REM ClassMaze: Windows брандмауэринде 3000-портту ачуу (телефондор туташа алышы үчүн).
REM Бул файлды оң баскыч → "Администратор катары иштетүү" менен ачыңыз.
net session >nul 2>&1
if %errorlevel% neq 0 (
  echo.
  echo  [!] Администратор укугу керек.
  echo      Файлды оң баскыч менен басып, "Запуск от имени администратора" тандаңыз.
  echo.
  pause
  exit /b 1
)
netsh advfirewall firewall delete rule name="ClassMaze 3000" >nul 2>&1
netsh advfirewall firewall add rule name="ClassMaze 3000" dir=in action=allow protocol=TCP localport=3000 profile=any
if %errorlevel% equ 0 (
  echo.
  echo  [OK] 3000-порт ачылды. Эми телефондор туташа алат.
) else (
  echo.
  echo  [X] Эреже кошулган жок.
)
echo.
pause
