param(
    [Parameter(Mandatory = $true)]
    [string]$ComfyRoot
)

$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath (Join-Path $ComfyRoot 'main.py'))) {
    throw 'ComfyRoot must contain main.py.'
}

$models = @(
    @{
        Repository = 'alibaba-pai/Z-Image-Turbo-Fun-Controlnet-Union-2.1'
        RemotePath = 'Z-Image-Turbo-Fun-Controlnet-Union-2.1-lite-2602-8steps.safetensors'
        Folder = 'model_patches'
    },
    @{
        Repository = 'Comfy-Org/MoGe'
        RemotePath = 'geometry_estimation/moge_1_vitl_fp16.safetensors'
        Folder = 'geometry_estimation'
    },
    @{
        Repository = 'Comfy-Org/SDPose'
        RemotePath = 'checkpoints/sdpose_wholebody_fp16.safetensors'
        Folder = 'checkpoints'
    }
)

foreach ($model in $models) {
    $name = ($model.RemotePath -split '/')[-1]
    $directory = Join-Path (Join-Path $ComfyRoot 'models') $model.Folder
    $destination = Join-Path $directory $name
    if (Test-Path -LiteralPath $destination) {
        Write-Host "Already exists; left unchanged: $destination"
        continue
    }
    # Obtain the published LFS hash before installing the downloaded file.
    $metadataUrl = 'https://huggingface.co/api/models/' + $model.Repository + '?blobs=true'
    $metadata = Invoke-RestMethod -Uri $metadataUrl
    $file = $metadata.siblings | Where-Object { $_.rfilename -eq $model.RemotePath } | Select-Object -First 1
    if (-not $file.lfs.sha256 -or -not $file.lfs.size) {
        throw "Published SHA256 and size unavailable for $name. Nothing installed."
    }
    New-Item -ItemType Directory -Force -Path $directory | Out-Null
    $partial = "$destination.download"
    $url = 'https://huggingface.co/' + $model.Repository + '/resolve/main/' + $model.RemotePath
    & curl.exe --fail --location --retry 3 --connect-timeout 30 --continue-at - --output $partial $url
    if ($LASTEXITCODE -ne 0) {
        throw 'Download incomplete. Run again to resume.'
    }
    if ((Get-Item -LiteralPath $partial).Length -ne $file.lfs.size) {
        throw "File size mismatch: $partial"
    }
    if ((Get-FileHash -LiteralPath $partial -Algorithm SHA256).Hash.ToLowerInvariant() -ne $file.lfs.sha256.ToLowerInvariant()) {
        throw "SHA256 mismatch: $partial. Remove this partial file before retrying."
    }
    Move-Item -LiteralPath $partial -Destination $destination
    Write-Host "Installed and verified: $destination"
}
Write-Host 'Refresh node definitions or restart ComfyUI before opening the Pose/Depth/Canny workflows.'
