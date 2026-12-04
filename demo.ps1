# Starts a Cloudflare quick tunnel to the dev server, waits for the public
# hostname, then runs Next with that hostname in DEV_ALLOWED_ORIGINS. Without
# it, Next blocks the tunnel's dev assets and the page arrives unhydrated, so
# every button on it does nothing.
#
# Run it by double-clicking demo.cmd, or with `npm run demo`.
# Ctrl+C stops the dev server and the tunnel together. If the window is closed
# instead, the tunnel process can outlive it; the port message below explains
# how to clear that.

$ErrorActionPreference = "Stop"
$port = 3000
# This file sits in the project root next to demo.cmd.
Set-Location $PSScriptRoot

# Any listener on the port counts, including one bound only to 127.0.0.1 or
# IPv6: Next would then fail to bind and quit a second after it started.
$listening = netstat -ano | Select-String ":$port\s" | Select-String "LISTENING"
if ($listening) {
  Write-Output ""
  Write-Output "Port $port is already in use, so the demo cannot start."
  Write-Output "Close the other dev server first, or find it with:"
  Write-Output "  netstat -ano | findstr :$port"
  Write-Output ""
  exit 1
}

$stdout = Join-Path $env:TEMP "event-ticketing-tunnel.out.log"
$stderr = Join-Path $env:TEMP "event-ticketing-tunnel.err.log"
Remove-Item $stdout, $stderr -Force -ErrorAction SilentlyContinue

Write-Output ""
Write-Output "Starting the tunnel..."

$tunnel = Start-Process -FilePath "npx.cmd" `
  -ArgumentList "-y", "cloudflared", "tunnel", "--url", "http://localhost:$port", "--no-autoupdate"
  -RedirectStandardOutput $stdout -RedirectStandardError $stderr `
  -WindowStyle Hidden -PassThru

function Stop-Tunnel {
  if ($tunnel -and -not $tunnel.HasExited) {
    # The npx wrapper starts cloudflared as a child, so the tree goes together.
    taskkill /PID $tunnel.Id /T /F 2>&1 | Out-Null
  }
}

$hostname = $null
for ($i = 0; $i -lt 90; $i++) {
  Start-Sleep -Seconds 1
  foreach ($file in @($stdout, $stderr)) {
    if (-not (Test-Path $file)) { continue }
    $match = Select-String -Path $file -Pattern "https://([a-z0-9-]+)\.trycloudflare\.com" |
      Select-Object -First 1
    if ($match) {
      $hostname = $match.Matches[0].Groups[1].Value
      break
    }
  }
  if ($hostname) { break }
  if ($tunnel.HasExited) { break }
}

if (-not $hostname) {
  Stop-Tunnel
  Write-Output ""
  Write-Output "The tunnel did not come up. Check that Node is installed and that"
  Write-Output "this computer is online, then try again."
  Write-Output "Tunnel log: $stderr"
  exit 1
}

$domain = "$hostname.trycloudflare.com"

Write-Output ""
Write-Output "  Demo link: https://$domain"
Write-Output ""
Write-Output "  Open that address on the phone. It is public while this window is"
Write-Output "  open, and the address changes next time the demo starts."
Write-Output "  Press Ctrl+C to stop the app and the tunnel."
Write-Output ""

$env:DEV_ALLOWED_ORIGINS = $domain

$devExit = 0

try {
  npm run dev -- -p $port
  $devExit = $LASTEXITCODE
} finally {
  Stop-Tunnel
  Write-Output ""
  if ($devExit -ne 0) {
    # The tunnel and the dev server are gone, so say why before the window
    # closes: a silent close looks like the demo shutting itself down.
    Write-Output "The app did not start (exit code $devExit), so the demo link above"
    Write-Output "does not work. The tunnel has been stopped."
    Write-Output ""
    Write-Output "'npm run dev' runs 'prisma generate' first. That fails when another"
    Write-Output "program still has the database engine file open: a dev server left"
    Write-Output "running, Prisma Studio, or an earlier demo window that was closed"
    Write-Output "instead of stopped with Ctrl+C. Close it, then try again."
    Write-Output ""
    Write-Output "To see the exact error, run this in the project folder:"
    Write-Output "  npx prisma generate"
  } else {
    Write-Output "Demo stopped."
  }
}

if ($devExit -ne 0) {
  exit 1
}
