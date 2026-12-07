[CmdletBinding()]
param(
    [string]$AwsProfile = "buzzhub-admin",

    [string]$AwsRegion = "ap-south-1",

    [string]$StackName = "BuzzHubHostingDevStack",

    [switch]$SkipBuild,

    [switch]$OpenBrowser
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepositoryRoot = (
    Resolve-Path (
        Join-Path $PSScriptRoot ".."
    )
).Path

$FrontendPath = Join-Path `
    $RepositoryRoot `
    "frontend"

$DistributionPath = Join-Path `
    $FrontendPath `
    "dist"

$IndexPath = Join-Path `
    $DistributionPath `
    "index.html"

$AssetsPath = Join-Path `
    $DistributionPath `
    "assets"

$Timestamp = Get-Date -Format "yyyyMMdd-HHmmss"

$DeploymentLog = Join-Path `
    $env:TEMP `
    "buzzhub-frontend-deploy-$Timestamp.log"

$TranscriptStarted = $false

try {
    Start-Transcript `
        -Path $DeploymentLog |
        Out-Null

    $TranscriptStarted = $true

    Write-Host ""
    Write-Host "BuzzHub frontend deployment" `
        -ForegroundColor Yellow

    Write-Host "Validating AWS session..." `
        -ForegroundColor Cyan

    $CallerAccount = aws sts get-caller-identity `
        --profile $AwsProfile `
        --region $AwsRegion `
        --query "Account" `
        --output text

    if ($LASTEXITCODE -ne 0) {
        throw (
            "AWS authentication failed. Run " +
            "'aws sso login --profile $AwsProfile' " +
            "and try again."
        )
    }

    Write-Host "AWS account: $CallerAccount"

    Write-Host "Retrieving hosting resources..." `
        -ForegroundColor Cyan

    $StackOutputText = aws cloudformation describe-stacks `
        --stack-name $StackName `
        --profile $AwsProfile `
        --region $AwsRegion `
        --query "Stacks[0].Outputs" `
        --output json

    if ($LASTEXITCODE -ne 0) {
        throw (
            "Unable to retrieve outputs from " +
            "$StackName."
        )
    }

    $StackOutputs = (
        $StackOutputText -join "`n"
    ) | ConvertFrom-Json

    $WebsiteBucket = (
        $StackOutputs |
            Where-Object {
                $_.OutputKey -eq "WebsiteBucketName"
            }
    ).OutputValue

    $DistributionId = (
        $StackOutputs |
            Where-Object {
                $_.OutputKey -eq "DistributionId"
            }
    ).OutputValue

    $WebsiteUrl = (
        $StackOutputs |
            Where-Object {
                $_.OutputKey -eq "WebsiteUrl"
            }
    ).OutputValue

    if (
        [string]::IsNullOrWhiteSpace(
            $WebsiteBucket
        ) -or
        [string]::IsNullOrWhiteSpace(
            $DistributionId
        ) -or
        [string]::IsNullOrWhiteSpace(
            $WebsiteUrl
        )
    ) {
        throw (
            "The hosting stack is missing one or " +
            "more required outputs."
        )
    }

    [PSCustomObject]@{
        WebsiteBucket = $WebsiteBucket
        DistributionId = $DistributionId
        WebsiteUrl = $WebsiteUrl
    } | Format-List

    Push-Location $FrontendPath

    try {
        if (-not $SkipBuild) {
            Write-Host "Building BuzzHub..." `
                -ForegroundColor Cyan

            npm run build

            if ($LASTEXITCODE -ne 0) {
                throw (
                    "The frontend build failed. " +
                    "Nothing was uploaded."
                )
            }
        }
        else {
            Write-Host (
                "Skipping frontend build."
            ) -ForegroundColor Yellow
        }

        if (
            -not (
                Test-Path `
                    -LiteralPath $IndexPath `
                    -PathType Leaf
            )
        ) {
            throw (
                "The production index.html file " +
                "does not exist. Run npm run build."
            )
        }

        Write-Host "Uploading BuzzHub files..." `
            -ForegroundColor Cyan

        aws s3 sync `
            $DistributionPath `
            "s3://$WebsiteBucket" `
            --delete `
            --cache-control `
            "public,max-age=300,must-revalidate" `
            --profile $AwsProfile `
            --region $AwsRegion

        if ($LASTEXITCODE -ne 0) {
            throw "The S3 website upload failed."
        }

        if (
            Test-Path `
                -LiteralPath $AssetsPath `
                -PathType Container
        ) {
            Write-Host (
                "Applying long-term caching to " +
                "versioned assets..."
            ) -ForegroundColor Cyan

            aws s3 cp `
                $AssetsPath `
                "s3://$WebsiteBucket/assets" `
                --recursive `
                --cache-control `
                "public,max-age=31536000,immutable" `
                --profile $AwsProfile `
                --region $AwsRegion

            if ($LASTEXITCODE -ne 0) {
                throw (
                    "The optimized asset upload failed."
                )
            }
        }

        Write-Host (
            "Applying no-cache protection to index.html..."
        ) -ForegroundColor Cyan

        aws s3 cp `
            $IndexPath `
            "s3://$WebsiteBucket/index.html" `
            --content-type "text/html" `
            --cache-control `
            "no-cache,no-store,must-revalidate" `
            --profile $AwsProfile `
            --region $AwsRegion

        if ($LASTEXITCODE -ne 0) {
            throw (
                "The index.html upload failed."
            )
        }
    }
    finally {
        Pop-Location
    }

    Write-Host "Creating CloudFront invalidation..." `
        -ForegroundColor Cyan

    $InvalidationId = aws cloudfront create-invalidation `
        --distribution-id $DistributionId `
        --paths "/*" `
        --profile $AwsProfile `
        --query "Invalidation.Id" `
        --output text

    if ($LASTEXITCODE -ne 0) {
        throw (
            "CloudFront invalidation creation failed."
        )
    }

    $InvalidationId = (
        $InvalidationId |
            Out-String
    ).Trim()

    Write-Host (
        "Waiting for invalidation " +
        "$InvalidationId..."
    ) -ForegroundColor Cyan

    aws cloudfront wait invalidation-completed `
        --distribution-id $DistributionId `
        --id $InvalidationId `
        --profile $AwsProfile

    if ($LASTEXITCODE -ne 0) {
        throw (
            "CloudFront invalidation did not complete."
        )
    }

    Write-Host "Verifying the live website..." `
        -ForegroundColor Cyan

    $Response = Invoke-WebRequest `
        -Uri $WebsiteUrl `
        -UseBasicParsing

    if ($Response.StatusCode -ne 200) {
        throw (
            "The live website returned HTTP " +
            "$($Response.StatusCode)."
        )
    }

    Write-Host ""
    Write-Host (
        "BuzzHub deployed successfully."
    ) -ForegroundColor Green

    [PSCustomObject]@{
        WebsiteUrl = $WebsiteUrl
        StatusCode = $Response.StatusCode
        ContentType = (
            $Response.Headers["Content-Type"]
        )
        HstsEnabled = (
            $Response.Headers[
                "Strict-Transport-Security"
            ]
        )
        FrameProtection = (
            $Response.Headers[
                "X-Frame-Options"
            ]
        )
        InvalidationId = $InvalidationId
        DeploymentLog = $DeploymentLog
    } | Format-List

    if ($OpenBrowser) {
        Start-Process $WebsiteUrl
    }
}
finally {
    if ($TranscriptStarted) {
        Stop-Transcript | Out-Null
    }
}