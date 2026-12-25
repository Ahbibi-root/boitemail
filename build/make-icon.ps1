# Generates build/icon.ico and build/icon.png from the app's embedded brand image
# (public/bureau-direction.png, the same picture used as public/petit-bureau.png
# at a higher resolution) framed in the app's navy/gold style.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$outDir = $PSScriptRoot
$projectDir = Split-Path -Parent $outDir
$sourcePath = Join-Path $projectDir 'public\bureau-direction.png'
if (-not (Test-Path $sourcePath)) { throw "Embedded image not found: $sourcePath" }

$src = 1024

function New-RoundedPath([single]$x, [single]$y, [single]$w, [single]$h, [single]$r) {
    $p = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = $r * 2
    $p.AddArc($x, $y, $d, $d, 180, 90)
    $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
    $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
    $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
    $p.CloseFigure()
    return $p
}

# Load the embedded brand image (4:3, 384x288 -> use it at its native resolution).
$sourceImage = [System.Drawing.Image]::FromFile($sourcePath)
$photoW = $sourceImage.Width
$photoH = $sourceImage.Height
$photo = New-Object System.Drawing.Bitmap($photoW, $photoH, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$pg = [System.Drawing.Graphics]::FromImage($photo)
$pg.DrawImage($sourceImage, (New-Object System.Drawing.Rectangle(0, 0, $photoW, $photoH)), (New-Object System.Drawing.Rectangle(0, 0, $photoW, $photoH)), [System.Drawing.GraphicsUnit]::Pixel)
$pg.Dispose()
$sourceImage.Dispose()

$master = New-Object System.Drawing.Bitmap($src, $src, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($master)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
$g.Clear([System.Drawing.Color]::Transparent)

# Background rounded square with navy gradient.
$bgPath = New-RoundedPath 24 24 ($src - 48) ($src - 48) 200
$bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    (New-Object System.Drawing.PointF(0, 0)),
    (New-Object System.Drawing.PointF($src, $src)),
    [System.Drawing.Color]::FromArgb(255, 13, 33, 58),
    [System.Drawing.Color]::FromArgb(255, 27, 61, 110))
$g.FillPath($bgBrush, $bgPath)

# Gold inner border.
$borderPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 212, 168, 79), 18)
$borderPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
$borderPath = New-RoundedPath 52 52 ($src - 104) ($src - 104) 174
$g.DrawPath($borderPen, $borderPath)

# Embedded brand image, centered and framed with a thin gold border.
$photoW = 840
$photoH = 630
$photoX = ($src - $photoW) / 2
$photoY = ($src - $photoH) / 2
$photoPath = New-RoundedPath $photoX $photoY $photoW $photoH 40
$g.SetClip($photoPath)
$attr = New-Object System.Drawing.Imaging.ImageAttributes
$attr.SetWrapMode([System.Drawing.Drawing2D.WrapMode]::TileFlipXY)
$destRect = New-Object System.Drawing.Rectangle($photoX, $photoY, $photoW, $photoH)
$g.DrawImage($photo, $destRect, 0, 0, $photoW, $photoH, [System.Drawing.GraphicsUnit]::Pixel, $attr)
$g.ResetClip()

$framePen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 212, 168, 79), 14)
$framePen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
$g.DrawPath($framePen, $photoPath)

$g.Dispose()
$photo.Dispose()

function Resize-Master([int]$size) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $gr = [System.Drawing.Graphics]::FromImage($bmp)
    $gr.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $gr.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $gr.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $gr.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    $attr = New-Object System.Drawing.Imaging.ImageAttributes
    $attr.SetWrapMode([System.Drawing.Drawing2D.WrapMode]::TileFlipXY)
    $rect = New-Object System.Drawing.Rectangle(0, 0, $size, $size)
    $gr.DrawImage($master, $rect, 0, 0, $src, $src, [System.Drawing.GraphicsUnit]::Pixel, $attr)
    $gr.Dispose()
    return $bmp
}

$png512 = Resize-Master 512
$png512.Save((Join-Path $outDir 'icon.png'), [System.Drawing.Imaging.ImageFormat]::Png)
$png512.Dispose()

$sizes = @(16, 24, 32, 48, 64, 128, 256)
$frames = @()
foreach ($s in $sizes) {
    $bmp = Resize-Master $s
    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $frames += [pscustomobject]@{ Size = $s; Bytes = $ms.ToArray() }
    $ms.Dispose()
    $bmp.Dispose()
}
$master.Dispose()

$outPath = Join-Path $outDir 'icon.ico'
$fs = [System.IO.File]::Create($outPath)
$bw = New-Object System.IO.BinaryWriter($fs)
$bw.Write([uint16]0)
$bw.Write([uint16]1)
$bw.Write([uint16]$frames.Count)
$offset = 6 + (16 * $frames.Count)
foreach ($f in $frames) {
    $dim = if ($f.Size -ge 256) { 0 } else { $f.Size }
    $bw.Write([byte]$dim)
    $bw.Write([byte]$dim)
    $bw.Write([byte]0)
    $bw.Write([byte]0)
    $bw.Write([uint16]1)
    $bw.Write([uint16]32)
    $bw.Write([uint32]$f.Bytes.Length)
    $bw.Write([uint32]$offset)
    $offset += $f.Bytes.Length
}
foreach ($f in $frames) { $bw.Write($f.Bytes) }
$bw.Flush()
$bw.Dispose()
$fs.Dispose()

Write-Host "icon.ico written from embedded image: $((Get-Item $outPath).Length) bytes ($($frames.Count) sizes)"
