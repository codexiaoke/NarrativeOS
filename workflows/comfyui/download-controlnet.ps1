param(
    [Parameter(Mandatory = $true)]
    [string]$ComfyRoot
)

$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath (Join-Path $ComfyRoot 'main.py'))) {
    throw 'ComfyRoot must point to the ComfyUI directory containing main.py.'
}

$modelName = 'Z-Image-Turbo-Fun-Controlnet-Union-2.1-lite-2602-8steps.safetensors'
$modelDirectory = Join-Path $ComfyRoot 'models\model_patches'
$destination = Join-Path $modelDirectory $modelName
$partial = "$destination.download"
$modelUrl = "https://huggingface.co/alibaba-pai/Z-Image-Turbo-Fun-Controlnet-Union-2.1/resolve/main/$modelName"

if (Test-Path -LiteralPath $destination) {
    Write-Host "Already exists; left unchanged: $destination"
    exit 0
}

New-Item -ItemType Directory -Force -Path $modelDirectory | Out-Null
& curl.exe --fail --location --retry 3 --connect-timeout 30 --continue-at - --output $partial $modelUrl
if ($LASTEXITCODE -ne 0) {
    throw 'Download incomplete. Run this script again to resume.'
}

if ((Get-Item -LiteralPath $partial).Length -lt 1GB) {
    throw 'Downloaded file is unexpectedly small. The incomplete file was not installed.'
}

Move-Item -LiteralPath $partial -Destination $destination
Write-Host "Installed: $destination"
Write-Host 'Refresh node definitions or restart ComfyUI, then select this model in ModelPatchLoader.'
