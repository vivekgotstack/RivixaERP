@echo off
rem Launch the website, media processor and ERP on available local ports.
setlocal
cd /d "%~dp0"
if not exist "frontend\node_modules\.bin\next.cmd" (
    call npm.cmd --prefix frontend ci
    if errorlevel 1 exit /b 1
)
rem Pick ports before starting the apps so they all agree on the same URLs.
call :port 8180 ERP_PORT
if errorlevel 1 exit /b 1
call :port 8220 RIVIXA_MEDIA_PORT
if errorlevel 1 exit /b 1
call :port 3100 WEB_PORT
if errorlevel 1 exit /b 1
set "RIVIXA_API_URL=http://127.0.0.1:%ERP_PORT%"
echo Rivixa web  http://127.0.0.1:%WEB_PORT%
echo Rivixa API  %RIVIXA_API_URL%
rem Start the browser-facing app before generating the private token shared by the Java processes.
start "Rivixa web" /D "%~dp0frontend" cmd.exe /d /k node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port %WEB_PORT%
set "SERVER_PORT="
set "RIVIXA_MEDIA_URL=http://127.0.0.1:%RIVIXA_MEDIA_PORT%"
echo Rivixa media  %RIVIXA_MEDIA_URL%
for /f %%T in ('node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"') do set "RIVIXA_MEDIA_TOKEN=%%T"
if not defined RIVIXA_MEDIA_TOKEN exit /b 1
start "Rivixa media" /D "%~dp0backend" cmd.exe /d /k mvnw.cmd -f ../media-service/pom.xml spring-boot:run
set "SERVER_PORT=%ERP_PORT%"
cd backend
call mvnw.cmd spring-boot:run
exit /b %errorlevel%

rem Try nearby ports if the preferred one is already in use.
:port
set "%~2="
for /f %%P in ('node -e "const net=require('node:net');function pick(p){const s=net.createServer();s.once('error',function(e){if(e.code==='EADDRINUSE' && p < %~1+20) pick(p+1);else throw e});s.listen(p,'127.0.0.1',function(){console.log(p);s.close()})}pick(%~1)"') do set "%~2=%%P"
if not defined %~2 exit /b 1
exit /b 0
