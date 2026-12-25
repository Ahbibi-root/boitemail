# Generates build/icon.ico and build/icon.png (navy envelope with gold border and wax seal).
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$outDir = $PSScriptRoot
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

$master = New-Object System.Drawing.Bitmap($src, $src, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($master)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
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
$borderPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 212, 168, 79), 22)
$borderPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
$borderPath = New-RoundedPath 50 50 ($src - 100) ($src - 100) 176
$g.DrawPath($borderPen, $borderPath)

# Envelope body.
$envX = 222; $envY = 318; $envW = 580; $envH = 384
$envPath = New-RoundedPath $envX $envY $envW $envH 44
$envBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 249, 244, 232))
$g.FillPath($envBrush, $envPath)

$envPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 190, 145, 62), 16)
$envPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
$g.DrawPath($envPen, $envPath)

# Flap lines.
$flapPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 30, 62, 108), 26)
$flapPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
$flapPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
$flapPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
$pts = @(
    (New-Object System.Drawing.PointF(236, 342)),
    (New-Object System.Drawing.PointF(512, 540)),
    (New-Object System.Drawing.PointF(788, 342))
)
$g.DrawLines($flapPen, [System.Drawing.PointF[]]$pts)

# Bottom fold lines (subtle).
$foldPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(150, 190, 145, 62), 14)
$foldPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
$foldPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
$g.DrawLine($foldPen, 250, 676, 430, 548)
$g.DrawLine($foldPen, 774, 676, 594, 548)

# Red wax seal over the flap tip.
$sealBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 185, 28, 28))
$g.FillEllipse($sealBrush, 430, 476, 164, 164)
$sealPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 244, 200, 105), 16)
$g.DrawEllipse($sealPen, 444, 490, 136, 136)

# Gold check mark inside the seal.
$checkPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 255, 248, 225), 24)
$checkPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
$checkPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
$checkPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
$checkPts = @(
    (New-Object System.Drawing.PointF(476, 560)),
    (New-Object System.Drawing.PointF(506, 590)),
    (New-Object System.Drawing.PointF(556, 532))
)
$g.DrawLines($checkPen, [System.Drawing.PointF[]]$checkPts)

$g.Dispose()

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

Write-Host "icon.ico written: $((Get-Item $outPath).Length) bytes ($($frames.Count) sizes)"
