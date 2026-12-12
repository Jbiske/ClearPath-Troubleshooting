$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$rootPath = Split-Path $PSScriptRoot -Parent
[IO.Directory]::CreateDirectory((Join-Path $rootPath 'assets')) | Out-Null
$images = @()
foreach ($size in @(16,32,48,64,128,256)) {
    $bitmap = New-Object Drawing.Bitmap($size,$size)
    $graphic = [Drawing.Graphics]::FromImage($bitmap)
    $graphic.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $graphic.Clear([Drawing.Color]::Transparent)
    $rounded = New-Object Drawing.Drawing2D.GraphicsPath
    $radius = $size * 0.25
    $rounded.AddArc(0,0,$radius,$radius,180,90)
    $rounded.AddArc(($size-$radius),0,$radius,$radius,270,90)
    $rounded.AddArc(($size-$radius),($size-$radius),$radius,$radius,0,90)
    $rounded.AddArc(0,($size-$radius),$radius,$radius,90,90)
    $rounded.CloseFigure()
    $fill = New-Object Drawing.SolidBrush([Drawing.Color]::FromArgb(15,118,110))
    $graphic.FillPath($fill,$rounded)
    $pen = New-Object Drawing.Pen([Drawing.Color]::FromArgb(240,253,250),($size * 0.078125))
    $pen.StartCap = [Drawing.Drawing2D.LineCap]::Round
    $pen.EndCap = [Drawing.Drawing2D.LineCap]::Round
    $pen.LineJoin = [Drawing.Drawing2D.LineJoin]::Round
    $points = [Drawing.PointF[]]@([Drawing.PointF]::new(($size*15/64),($size*46/64)),[Drawing.PointF]::new(($size*29/64),($size*46/64)),[Drawing.PointF]::new(($size*29/64),($size*32/64)),[Drawing.PointF]::new(($size*42/64),($size*32/64)),[Drawing.PointF]::new(($size*42/64),($size*18/64)),[Drawing.PointF]::new(($size*49/64),($size*18/64)))
    $graphic.DrawLines($pen,$points)
    $node = New-Object Drawing.SolidBrush([Drawing.Color]::FromArgb(240,253,250))
    $graphic.FillEllipse($node,($size*10/64),($size*41/64),($size*10/64),($size*10/64))
    $graphic.FillEllipse($node,($size*44/64),($size*13/64),($size*10/64),($size*10/64))
    $node.Dispose()
    $memory = New-Object IO.MemoryStream
    $bitmap.Save($memory,[Drawing.Imaging.ImageFormat]::Png)
    $images += [pscustomobject]@{Size=$size; Bytes=$memory.ToArray()}
    if ($size -eq 256) { [IO.File]::WriteAllBytes((Join-Path $rootPath 'public/app-icon.png'),$memory.ToArray()) }
    $memory.Dispose(); $pen.Dispose(); $fill.Dispose(); $rounded.Dispose(); $graphic.Dispose(); $bitmap.Dispose()
}
$output = New-Object IO.MemoryStream
$writer = New-Object IO.BinaryWriter($output)
$writer.Write([uint16]0); $writer.Write([uint16]1); $writer.Write([uint16]$images.Count)
$offset = 6 + 16 * $images.Count
foreach ($image in $images) {
    $dimension = if ($image.Size -eq 256) { 0 } else { $image.Size }
    $writer.Write([byte]$dimension); $writer.Write([byte]$dimension); $writer.Write([byte]0); $writer.Write([byte]0)
    $writer.Write([uint16]1); $writer.Write([uint16]32); $writer.Write([uint32]$image.Bytes.Length); $writer.Write([uint32]$offset)
    $offset += $image.Bytes.Length
}
foreach ($image in $images) { $writer.Write([byte[]]$image.Bytes) }
$writer.Flush()
[IO.File]::WriteAllBytes((Join-Path $rootPath 'assets/clearpath.ico'),$output.ToArray())
$writer.Dispose(); $output.Dispose()
