<#
  アプリアイコンの PNG を生成する（Windows PowerShell 5.1 の System.Drawing を使用）。

    powershell -ExecutionPolicy Bypass -File scripts/make-icons.ps1

  生成物は assets/icons/ に置かれ、リポジトリにコミットされている。
  デザインを変えたいときだけ実行すればよい。

  作るもの:
    icon-180.png            iPad の「ホーム画面に追加」用（apple-touch-icon）
    icon-192.png            manifest / favicon
    icon-512.png            manifest
    icon-maskable-512.png   Android の丸/角丸切り抜き用（余白を広く取る）
#>

Add-Type -AssemblyName System.Drawing

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$outDir = Join-Path $root 'assets\icons'
if (-not (Test-Path $outDir)) { New-Item -ItemType Directory -Force $outDir | Out-Null }

# app.css のトークンと同じ色
$bg        = [System.Drawing.ColorTranslator]::FromHtml('#EFE7DE')
$frame     = [System.Drawing.ColorTranslator]::FromHtml('#E6E0D8')
$board     = [System.Drawing.ColorTranslator]::FromHtml('#FDFCFA')
$line      = [System.Drawing.ColorTranslator]::FromHtml('#E3DDD5')
$dotColors = @('#E8B4B8', '#B7C9A8', '#A9C3D6', '#E9D8A6') |
    ForEach-Object { [System.Drawing.ColorTranslator]::FromHtml($_) }

function New-RoundedPath([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = $r * 2
    $path.AddArc($x, $y, $d, $d, 180, 90)
    $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
    $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
    $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
    $path.CloseFigure()
    return $path
}

function New-Icon([int]$size, [string]$file, [double]$padRatio) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic

    # 背景
    $bgBrush = New-Object System.Drawing.SolidBrush($bg)
    $g.FillRectangle($bgBrush, 0, 0, $size, $size)

    # ホワイトボード本体
    $pad = [float]($size * $padRatio)
    $w = [float]($size - $pad * 2)
    $h = [float]($w * 0.76)
    $top = [float](($size - $h) / 2)
    $radius = [float]($size * 0.09)

    $framePath = New-RoundedPath $pad $top $w $h $radius
    $frameBrush = New-Object System.Drawing.SolidBrush($frame)
    $g.FillPath($frameBrush, $framePath)

    $inset = [float]($size * 0.035)
    $boardPath = New-RoundedPath ($pad + $inset) ($top + $inset) ($w - $inset * 2) ($h - $inset * 2) ($radius * 0.65)
    $boardBrush = New-Object System.Drawing.SolidBrush($board)
    $g.FillPath($boardBrush, $boardPath)

    # 日付の線（ボードの上のほう）
    $linePen = New-Object System.Drawing.Pen($line, [float]($size * 0.016))
    $lineY = [float]($top + $h * 0.34)
    $g.DrawLine($linePen, [float]($pad + $inset * 2.2), $lineY, [float]($pad + $w - $inset * 2.2), $lineY)

    # 丸いマグネット 4 つ
    $dotR = [float]($w * 0.082)
    $gap = [float]($w * 0.052)
    $totalW = $dotR * 2 * 4 + $gap * 3
    $startX = [float]($pad + ($w - $totalW) / 2)
    $dotY = [float]($top + $h * 0.64 - $dotR)
    for ($i = 0; $i -lt 4; $i++) {
        $brush = New-Object System.Drawing.SolidBrush($dotColors[$i])
        $x = $startX + ($dotR * 2 + $gap) * $i
        $g.FillEllipse($brush, $x, $dotY, $dotR * 2, $dotR * 2)
        $brush.Dispose()
    }

    $g.Dispose()
    $path = Join-Path $outDir $file
    $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
    Write-Host "作成: $path"
}

New-Icon 180 'icon-180.png' 0.08
New-Icon 192 'icon-192.png' 0.08
New-Icon 512 'icon-512.png' 0.08
# maskable は外周 20% が切り落とされる前提で内側に寄せる
New-Icon 512 'icon-maskable-512.png' 0.20

Write-Host 'アイコンを生成しました。'
