@echo off
setlocal
cd /d "%~dp0" || goto missing
if not exist "site\index.html" goto missing
if not exist "routes.txt" goto missing
set "openBrowser=yes"
if "%~1"=="--no-browser" set "openBrowser=no"
if not exist "%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" goto unavailable
echo Starting NodeToRobot on this computer...
rem Serve only listed site files. No installation or changes to PowerShell settings.
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -Command ^
  "$ErrorActionPreference = 'Stop';" ^
  "$routes = @{};" ^
  "foreach ($line in [IO.File]::ReadAllLines('routes.txt')) {" ^
  "  $path,$name,$mime = $line.Split('|'); $routes[$path] = @($name,$mime);" ^
  "}" ^
  "$url = 'http://127.0.0.1:4318/';" ^
  "$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,4318);" ^
  "try { $listener.Start() } catch { Write-Host 'Cannot open port 4318. Close any other copy and try again.'; exit 1 }" ^
  "try {" ^
  "  Write-Host ('Open ' + $url + '  Keep this window open. Press Ctrl+C here to stop.');" ^
  "  if ($env:openBrowser -eq 'yes') { Start-Process $url -ErrorAction SilentlyContinue } else { Write-Host ('Test process ' + $PID) }" ^
  "  while ($true) {" ^
  "    if (!$listener.Pending()) { Start-Sleep -Milliseconds 10; continue }" ^
  "    $client = $listener.AcceptTcpClient();" ^
  "    try {" ^
  "      $client.ReceiveTimeout = 1500; $client.SendTimeout = 10000;" ^
  "      $stream = $client.GetStream();" ^
  "      $reader = [IO.StreamReader]::new($stream,[Text.Encoding]::ASCII);" ^
  "      $request = $reader.ReadLine();" ^
  "      if ($request -notmatch '^(GET|HEAD) (/[^ ]*) HTTP/1\.[01]$') { continue }" ^
  "      $method = $Matches[1]; $path = $Matches[2].Split('?')[0];" ^
  "      $local = $false; $count = 0;" ^
  "      while ($header = $reader.ReadLine()) {" ^
  "        $count++; if ($count -gt 100) { break }" ^
  "        if ($header -match '^Host: *127\.0\.0\.1:4318$') { $local = $true }" ^
  "      }" ^
  "      $status = '404 Not Found'; $mime = 'text/plain'; $size = 0; $file = $null;" ^
  "      if (!$local -or $count -gt 100) { $status = '403 Forbidden' }" ^
  "      elseif ($routes.ContainsKey($path)) {" ^
  "        $name,$mime = $routes[$path];" ^
  "        if ([IO.File]::Exists($name)) {" ^
  "          $file = [IO.File]::OpenRead($name); $size = $file.Length; $status = '200 OK';" ^
  "        }" ^
  "      }" ^
  "      $head = @(('HTTP/1.1 ' + $status), ('Content-Type: ' + $mime), ('Content-Length: ' + $size)," ^
  "        'Content-Security-Policy: connect-src ''self''', 'X-Content-Type-Options: nosniff'," ^
  "        'Cache-Control: no-store', 'Connection: close', '', '');" ^
  "      $bytes = [Text.Encoding]::ASCII.GetBytes(($head -join [Environment]::NewLine));" ^
  "      $stream.Write($bytes,0,$bytes.Length);" ^
  "      if ($file -and $method -eq 'GET') { $file.CopyTo($stream) }" ^
  "    } catch [IO.IOException] { } finally {" ^
  "      if ($file) { $file.Dispose(); $file = $null }; $client.Dispose();" ^
  "    }" ^
  "  }" ^
  "} finally { $listener.Stop() }"
if errorlevel 1 goto unavailable
exit /b 0
:missing
echo Files are missing. Extract the whole ZIP before starting.
goto failed
:unavailable
echo Could not start. Check that Windows PowerShell 5.1 is available and allowed by your lab.
:failed
if not "%~1"=="--no-browser" pause
exit /b 1
