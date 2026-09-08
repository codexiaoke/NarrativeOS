[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$ComfyRoot,
    [Alias('Profile')][ValidateSet('quality-bf16', 'preview-int8')][string]$ModelProfile = 'quality-bf16',
    [switch]$PlanOnly,
    [switch]$VerifyOnly
)

# Windows PowerShell 5.1 / PowerShell 7. No pip install, server restart or GPU submission.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($PlanOnly -and $VerifyOnly) { throw 'Choose either PlanOnly or VerifyOnly.' }
if (-not (Test-Path -LiteralPath (Join-Path $ComfyRoot 'main.py') -PathType Leaf)) {
    throw 'ComfyRoot must be the ComfyUI directory containing main.py, not its portable parent.'
}
$ComfyRoot = (Resolve-Path -LiteralPath $ComfyRoot).Path
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$catalog = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'qwen-character-models.json') -Raw | ConvertFrom-Json
$selection = @($catalog.profiles | Where-Object { $_.profile -eq $ModelProfile })
if ($selection.Count -ne 1) { throw 'Invalid profile catalog.' }
$selection = $selection[0]
foreach ($suffix in @('.json', '.api.json')) {
    if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot ($selection.workflow + $suffix)) -PathType Leaf)) {
        throw 'Workflow files are missing. Extract the entire installation bundle before running this script.'
    }
}
$receiptDirectory = Join-Path $ComfyRoot "NarrativeOS-installations\qwen2511\$ModelProfile"
$lockPath = Join-Path $receiptDirectory 'models.lock.json'
$lock = $null
if (Test-Path -LiteralPath $lockPath) {
    $lock = Get-Content -LiteralPath $lockPath -Raw | ConvertFrom-Json
    if ($lock.profile -ne $ModelProfile -or @($lock.models).Count -ne @($selection.models).Count) {
        throw 'Existing model lock does not match the selected profile.'
    }
} elseif ($VerifyOnly) {
    throw 'No installation lock found. Run PlanOnly, then install first.'
}

$metadataCache = @{}
$resolved = @()
foreach ($model in $selection.models) {
    if ($model.repository -notin @('Comfy-Org/Qwen-Image-Edit_ComfyUI', 'Comfy-Org/Qwen-Image_ComfyUI') -or
        $model.folder -notin @('diffusion_models', 'text_encoders', 'vae')) {
        throw 'Unexpected model repository or destination.'
    }
    $name = ($model.path -split '/')[-1]
    if ($name -notmatch '^[a-zA-Z0-9_.-]+\.safetensors$' -or $model.path -ne "split_files/$($model.folder)/$name") {
        throw 'Invalid model path.'
    }
    if ($null -ne $lock) {
        $lockedModels = @($lock.models | Where-Object { $_.repository -eq $model.repository -and $_.path -eq $model.path })
        if ($lockedModels.Count -ne 1) { throw "Model lock is missing $name." }
        $entry = $lockedModels[0]
    } else {
        if (-not $metadataCache.ContainsKey($model.repository)) {
            $metadataCache[$model.repository] = Invoke-RestMethod -Uri "https://huggingface.co/api/models/$($model.repository)?blobs=true" -TimeoutSec 60
        }
        $metadata = $metadataCache[$model.repository]
        $files = @($metadata.siblings | Where-Object { $_.rfilename -eq $model.path })
        if ($files.Count -ne 1 -or -not $files[0].lfs) { throw "Published LFS metadata missing for $name." }
        $entry = [PSCustomObject]@{
            repository = $model.repository; path = $model.path; revision = $metadata.sha
            sha256 = $files[0].lfs.sha256; size = [long]$files[0].lfs.size
        }
    }
    if ($entry.revision -notmatch '^[a-f0-9]{40}$' -or $entry.sha256 -notmatch '^[a-f0-9]{64}$' -or [long]$entry.size -le 0) {
        throw "Published revision, SHA256 or byte size invalid for $name. Nothing downloaded."
    }
    $resolved += $entry
    Write-Host ("{0}: {1:N2} GiB, revision {2}" -f $name, ([long]$entry.size / 1GB), $entry.revision)
}
Write-Host ("Total model size: {0:N2} GiB. Runtime RAM/VRAM needs are additional and unverified." -f (($resolved | Measure-Object -Property size -Sum).Sum / 1GB))
Write-Host 'quality-bf16 uses unquantized weights; preview-int8 uses quantized weights. Neither is GPU/quality-validated on this host.'
if ($PlanOnly) { Write-Host 'Plan only: no downloads or files written.'; return }

function Test-ModelFile([string]$FilePath, $Entry) {
    if (-not (Test-Path -LiteralPath $FilePath -PathType Leaf)) { return $false }
    if ((Get-Item -LiteralPath $FilePath).Length -ne [long]$Entry.size) { return $false }
    return (Get-FileHash -LiteralPath $FilePath -Algorithm SHA256).Hash.ToLowerInvariant() -eq $Entry.sha256
}

if (-not $VerifyOnly) {
    # Lock before downloading; retries always resolve the same immutable model revisions.
    New-Item -ItemType Directory -Force -Path $receiptDirectory | Out-Null
    if ($null -eq $lock) {
        @{ schemaVersion = 1; profile = $ModelProfile; models = $resolved } | ConvertTo-Json -Depth 12 |
            Set-Content -LiteralPath $lockPath -Encoding UTF8
    }
    Get-Command curl.exe -ErrorAction Stop | Out-Null
}
foreach ($entry in $resolved) {
    $name = ($entry.path -split '/')[-1]
    $folder = ($entry.path -split '/')[1]
    $directory = Join-Path (Join-Path $ComfyRoot 'models') $folder
    $destination = Join-Path $directory $name
    if (Test-Path -LiteralPath $destination) {
        if (-not (Test-ModelFile $destination $entry)) {
            throw "Existing file failed size/SHA256 verification; left unchanged: $destination. Move it aside explicitly before retrying."
        }
        Write-Host "Verified existing model: $name"
        continue
    }
    if ($VerifyOnly) { throw "Model is missing: $destination" }
    New-Item -ItemType Directory -Force -Path $directory | Out-Null
    $partial = "$destination.$($entry.sha256.Substring(0,12)).download"
    $remaining = [long]$entry.size
    if (Test-Path -LiteralPath $partial) { $remaining -= (Get-Item -LiteralPath $partial).Length }
    if ($remaining -lt 0) { throw "Partial file is too large; remove it explicitly: $partial" }
    $drive = (Get-Item -LiteralPath $directory).PSDrive
    if ($null -ne $drive.Free -and $drive.Free -lt ($remaining + 1GB)) {
        throw "Insufficient free space for $name. Download not started."
    }
    if ($remaining -gt 0) {
        $url = "https://huggingface.co/$($entry.repository)/resolve/$($entry.revision)/$($entry.path)"
        & curl.exe --fail --location --retry 3 --connect-timeout 30 --continue-at - --output $partial $url
        if ($LASTEXITCODE -ne 0) { throw 'Download incomplete. Run the same command again to resume.' }
    }
    if (-not (Test-ModelFile $partial $entry)) { throw "Downloaded file failed verification; remove it explicitly before retrying: $partial" }
    Move-Item -LiteralPath $partial -Destination $destination
    Write-Host "Installed and SHA256 verified: $name"
}
if ($VerifyOnly) { Write-Host 'All three installed model files verified. No server or GPU task was started.'; return }

$workflowDirectory = Join-Path $ComfyRoot 'user\default\workflows\NarrativeOS'
New-Item -ItemType Directory -Force -Path $workflowDirectory | Out-Null
foreach ($suffix in @('.json', '.api.json')) {
    $source = Join-Path $PSScriptRoot ($selection.workflow + $suffix)
    $targetDirectory = if ($suffix -eq '.json') { $workflowDirectory } else { $receiptDirectory }
    $target = Join-Path $targetDirectory ($selection.workflow + $suffix)
    if (Test-Path -LiteralPath $target) {
        if ((Get-FileHash -LiteralPath $target).Hash -ne (Get-FileHash -LiteralPath $source).Hash) {
            throw "Existing workflow differs and was preserved: $target"
        }
    } else { Copy-Item -LiteralPath $source -Destination $target }
}
Write-Host "Installation complete. Lock and API graph: $receiptDirectory"
Write-Host 'Refresh/restart ComfyUI yourself after active tasks finish. Check model loaders and native Qwen nodes.'
Write-Host 'Choose a real reference image. NarrativeOS still requires dependency review, real validation and publication before production use.'
