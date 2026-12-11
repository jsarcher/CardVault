param(
  [int]$StartPort = 8080
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

$mimeTypes = @{
  ".html"        = "text/html; charset=utf-8"
  ".css"         = "text/css; charset=utf-8"
  ".js"          = "application/javascript; charset=utf-8"
  ".webmanifest" = "application/manifest+json; charset=utf-8"
  ".json"        = "application/json; charset=utf-8"
  ".svg"         = "image/svg+xml"
  ".png"         = "image/png"
}

$listener = $null
$boundUrl = $null

try {
  for ($port = $StartPort; $port -lt ($StartPort + 20); $port++) {
    $candidate = New-Object System.Net.HttpListener
    $prefix = "http://localhost:$port/"
    $candidate.Prefixes.Add($prefix)
    try {
      $candidate.Start()
      $listener = $candidate
      $boundUrl = $prefix
      break
    } catch {
      $candidate.Close()
    }
  }

  if (-not $listener) {
    throw "Could not bind any port between $StartPort and $($StartPort + 19)."
  }

  Write-Host ""
  Write-Host "CardVault is running at: $boundUrl" -ForegroundColor Green
  Write-Host "Leave this window open while using the app. Press Ctrl+C to stop." -ForegroundColor Yellow
  Write-Host ""

  Start-Process $boundUrl

  while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    try {
      $reqPath = $ctx.Request.Url.AbsolutePath.TrimStart('/')
      if ([string]::IsNullOrWhiteSpace($reqPath)) { $reqPath = "index.html" }

      $safeRel = $reqPath -replace '/', '\'
      $filePath = [System.IO.Path]::GetFullPath((Join-Path $root $safeRel))

      if (-not $filePath.StartsWith($root) -or -not (Test-Path $filePath -PathType Leaf)) {
        $ctx.Response.StatusCode = 404
        $ctx.Response.Close()
        continue
      }

      $ext = [System.IO.Path]::GetExtension($filePath).ToLowerInvariant()
      $ctx.Response.ContentType = if ($mimeTypes.ContainsKey($ext)) { $mimeTypes[$ext] } else { "application/octet-stream" }
      $bytes = [System.IO.File]::ReadAllBytes($filePath)
      $ctx.Response.ContentLength64 = $bytes.Length
      $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
      $ctx.Response.Close()
    } catch {
      try { $ctx.Response.Abort() } catch {}
    }
  }
} catch {
  Write-Host ""
  Write-Host "Failed to start CardVault server: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host ""
  Read-Host "Press Enter to close"
  exit 1
} finally {
  if ($listener) {
    try { $listener.Stop() } catch {}
    try { $listener.Close() } catch {}
  }
}
