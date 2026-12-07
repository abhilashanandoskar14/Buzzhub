param(
    [Parameter(Mandatory = $true)]
    [ValidateSet(
        "MFA_REPLACEMENT_APPROVED",
        "MFA_GLOBAL_SIGN_OUT",
        "MFA_PREFERENCE_RESET",
        "MFA_POST_RESET_READ_BACK",
        "MFA_USER_REENROLLMENT_REPORTED",
        "MFA_REPLACEMENT_COMPLETED"
    )]
    [string]$EventType,

    [Parameter(Mandatory = $true)]
    [ValidateSet("PENDING", "SUCCEEDED", "FAILED", "UNKNOWN", "USER_REPORTED")]
    [string]$Outcome,

    [Parameter(Mandatory = $true)]
    [ValidatePattern("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")]
    [string]$TargetUserId,

    [Parameter(Mandatory = $true)]
    [ValidatePattern("^[A-Za-z0-9][A-Za-z0-9._:/-]{2,99}$")]
    [string]$ApprovalReference,

    [string]$AwsProfile = "buzzhub-admin",
    [string]$AwsRegion = "ap-south-1",
    [string]$AuditTableName = "buzzhub-dev-audit",
    [string]$ExpectedAccount = "598002034620"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$Actions = @{
    MFA_REPLACEMENT_APPROVED = "APPROVE_REPLACEMENT"
    MFA_GLOBAL_SIGN_OUT = "GLOBAL_SIGN_OUT"
    MFA_PREFERENCE_RESET = "RESET_MFA_PREFERENCE"
    MFA_POST_RESET_READ_BACK = "VERIFY_MFA_DISABLED"
    MFA_USER_REENROLLMENT_REPORTED = "RECORD_USER_REENROLLMENT_AND_SIGN_IN"
    MFA_REPLACEMENT_COMPLETED = "VERIFY_MFA_ENABLED_AND_COMPLETE"
}

function Invoke-AwsJson {
    param([Parameter(Mandatory = $true)][string[]]$Arguments)
    $Output = & aws @Arguments 2>&1
    if ($LASTEXITCODE -ne 0) {
        throw "AWS command failed. Inspect it locally without sharing sensitive output."
    }
    $Text = ($Output | Out-String).Trim()
    if ([string]::IsNullOrWhiteSpace($Text)) { return $null }
    return $Text | ConvertFrom-Json
}

$Caller = Invoke-AwsJson -Arguments @(
    "sts", "get-caller-identity", "--profile", $AwsProfile,
    "--region", $AwsRegion, "--output", "json"
)
if ([string]$Caller.Account -ne $ExpectedAccount) {
    throw "The AWS caller account does not match the approved BuzzHub account."
}

$Table = Invoke-AwsJson -Arguments @(
    "dynamodb", "describe-table", "--table-name", $AuditTableName,
    "--profile", $AwsProfile, "--region", $AwsRegion, "--output", "json"
)
if ($Table.Table.TableStatus -ne "ACTIVE" -or
    $Table.Table.DeletionProtectionEnabled -ne $true) {
    throw "The protected BuzzHub audit table is not active and deletion-protected."
}

$Now = [DateTimeOffset]::UtcNow
$Timestamp = $Now.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'+00:00'")
$EventId = [Guid]::NewGuid().ToString()
$Expiry = $Now.AddDays(365).ToUnixTimeSeconds().ToString()
$TemporaryFolder = Join-Path ([IO.Path]::GetTempPath()) "buzzhub-mfa-audit-$EventId"
$ItemPath = Join-Path $TemporaryFolder "item.json"

try {
    New-Item -ItemType Directory -Path $TemporaryFolder | Out-Null
    $Item = @{
        PK = @{ S = "AUDIT#ADMINISTRATION" }
        SK = @{ S = "EVENT#$Timestamp#$EventId" }
        GSI1PK = @{ S = "AUDIT" }
        GSI1SK = @{ S = "$Timestamp#$EventId" }
        entityType = @{ S = "AUDIT_EVENT" }
        eventId = @{ S = $EventId }
        eventType = @{ S = $EventType }
        feature = @{ S = "Authentication" }
        action = @{ S = $Actions[$EventType] }
        outcome = @{ S = $Outcome }
        actorArn = @{ S = [string]$Caller.Arn }
        targetUserId = @{ S = $TargetUserId.ToLowerInvariant() }
        approvalReference = @{ S = $ApprovalReference }
        occurredAt = @{ S = $Timestamp }
        expiresAt = @{ N = $Expiry }
    }
    $Json = $Item | ConvertTo-Json -Depth 8 -Compress
    [IO.File]::WriteAllText($ItemPath, $Json, [Text.UTF8Encoding]::new($false))

    & aws dynamodb put-item `
        --table-name $AuditTableName `
        --item "file://$ItemPath" `
        --condition-expression "attribute_not_exists(PK) AND attribute_not_exists(SK)" `
        --profile $AwsProfile `
        --region $AwsRegion `
        --output json | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "The conditional audit insert failed. Reconcile before retrying."
    }

    [pscustomobject]@{
        EventId = $EventId
        EventType = $EventType
        Outcome = $Outcome
        OccurredAt = $Timestamp
        ExpiresAt = $Expiry
    }
}
finally {
    if (Test-Path -LiteralPath $TemporaryFolder) {
        Remove-Item -LiteralPath $TemporaryFolder -Recurse -Force
    }
}
