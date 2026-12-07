param(
    [Parameter(Mandatory = $true)]
    [string]$Email,

    [string]$AwsProfile = "buzzhub-admin",

    [string]$AwsRegion = "ap-south-1",

    [string]$UserPoolId = "ap-south-1_edtqVWzZ4",

    [string]$AccessTableName = "buzzhub-dev-access",

    [string]$AuditTableName = "buzzhub-dev-audit"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$AdministratorGroup = "Administrators"
$AssistantManagerGroup = "AssistantManagers"

$NormalizedEmail = $Email.Trim().ToLowerInvariant()

if (
    $NormalizedEmail -notmatch
    "^[A-Z0-9._%+-]+@forbesadvisor\.com$"
) {
    throw "Enter a valid @forbesadvisor.com email address."
}

function Invoke-AwsJson {
    param(
        [Parameter(Mandatory = $true)]
        [string[]]$Arguments,

        [Parameter(Mandatory = $true)]
        [string]$FailureMessage
    )

    $CommandOutput = & aws @Arguments 2>&1
    $CommandExitCode = $LASTEXITCODE
    $OutputText = ($CommandOutput | Out-String).Trim()

    if ($CommandExitCode -ne 0) {
        throw "$FailureMessage`n$OutputText"
    }

    if ([string]::IsNullOrWhiteSpace($OutputText)) {
        return $null
    }

    return ($OutputText | ConvertFrom-Json)
}

function Invoke-AwsCommand {
    param(
        [Parameter(Mandatory = $true)]
        [string[]]$Arguments,

        [Parameter(Mandatory = $true)]
        [string]$FailureMessage
    )

    $CommandOutput = & aws @Arguments 2>&1
    $CommandExitCode = $LASTEXITCODE
    $OutputText = ($CommandOutput | Out-String).Trim()

    if ($CommandExitCode -ne 0) {
        throw "$FailureMessage`n$OutputText"
    }
}

function Write-Utf8Json {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Path,

        [Parameter(Mandatory = $true)]
        [object]$Value
    )

    $Json = $Value |
        ConvertTo-Json -Depth 20 -Compress

    $Utf8WithoutBom =
        [System.Text.UTF8Encoding]::new($false)

    [System.IO.File]::WriteAllText(
        $Path,
        $Json,
        $Utf8WithoutBom
    )
}

$TemporaryFolder = Join-Path `
    ([System.IO.Path]::GetTempPath()) `
    "buzzhub-admin-$([Guid]::NewGuid())"

New-Item `
    -ItemType Directory `
    -Path $TemporaryFolder `
    -Force | Out-Null

$AdministratorAdded = $false
$AssistantManagerRemoved = $false
$ProfileUpdated = $false

try {
    Write-Host ""
    Write-Host "Validating AWS session..." `
        -ForegroundColor Cyan

    $CallerIdentity = Invoke-AwsJson `
        -Arguments @(
            "sts",
            "get-caller-identity",
            "--profile",
            $AwsProfile,
            "--region",
            $AwsRegion,
            "--output",
            "json"
        ) `
        -FailureMessage (
            "AWS authentication failed. Run " +
            "'aws sso login --profile $AwsProfile' and retry."
        )

    $ActorArn = [string]$CallerIdentity.Arn

    Write-Host "Validating audit table..." `
        -ForegroundColor Cyan

    $AuditTable = Invoke-AwsJson `
        -Arguments @(
            "dynamodb",
            "describe-table",
            "--table-name",
            $AuditTableName,
            "--profile",
            $AwsProfile,
            "--region",
            $AwsRegion,
            "--output",
            "json"
        ) `
        -FailureMessage "Unable to inspect the audit table."

    $AuditKeyNames = @(
        $AuditTable.Table.KeySchema |
            ForEach-Object {
                $_.AttributeName
            }
    )

    if (
        $AuditKeyNames -notcontains "PK" -or
        $AuditKeyNames -notcontains "SK"
    ) {
        throw (
            "The audit table does not use the expected " +
            "PK and SK key structure."
        )
    }

    Write-Host "Validating Cognito account..." `
        -ForegroundColor Cyan

    $CognitoUser = Invoke-AwsJson `
        -Arguments @(
            "cognito-idp",
            "admin-get-user",
            "--user-pool-id",
            $UserPoolId,
            "--username",
            $NormalizedEmail,
            "--profile",
            $AwsProfile,
            "--region",
            $AwsRegion,
            "--output",
            "json"
        ) `
        -FailureMessage "Unable to retrieve the Cognito user."

    if ($CognitoUser.UserStatus -ne "CONFIRMED") {
        throw "The Cognito account is not confirmed."
    }

    if ($CognitoUser.Enabled -ne $true) {
        throw "The Cognito account is disabled."
    }

    $UserSub = [string](
        $CognitoUser.UserAttributes |
            Where-Object {
                $_.Name -eq "sub"
            }
    ).Value

    $EmailVerified = [string](
        $CognitoUser.UserAttributes |
            Where-Object {
                $_.Name -eq "email_verified"
            }
    ).Value

    $TeamId = [string](
        $CognitoUser.UserAttributes |
            Where-Object {
                $_.Name -eq "custom:team_id"
            }
    ).Value

    if ([string]::IsNullOrWhiteSpace($UserSub)) {
        throw "The Cognito account has no user identifier."
    }

    if ($EmailVerified -ne "true") {
        throw "The Cognito email address is not verified."
    }

    if ([string]::IsNullOrWhiteSpace($TeamId)) {
        throw "The Cognito account has no team assignment."
    }

    $CurrentGroupsResponse = Invoke-AwsJson `
        -Arguments @(
            "cognito-idp",
            "admin-list-groups-for-user",
            "--user-pool-id",
            $UserPoolId,
            "--username",
            $NormalizedEmail,
            "--profile",
            $AwsProfile,
            "--region",
            $AwsRegion,
            "--output",
            "json"
        ) `
        -FailureMessage "Unable to retrieve Cognito groups."

    $CurrentGroups = @(
        $CurrentGroupsResponse.Groups |
            ForEach-Object {
                $_.GroupName
            }
    )

    if (
        $CurrentGroups -contains
        $AdministratorGroup
    ) {
        throw (
            "The account is already in the " +
            "Administrators group. No changes were made."
        )
    }

    if (
        $CurrentGroups -notcontains
        $AssistantManagerGroup
    ) {
        throw (
            "The account is not in the expected " +
            "AssistantManagers group. No changes were made."
        )
    }

    Write-Host "Validating BuzzHub profile..." `
        -ForegroundColor Cyan

    $ProfileKeyPath = Join-Path `
        $TemporaryFolder `
        "profile-key.json"

    Write-Utf8Json `
        -Path $ProfileKeyPath `
        -Value @{
            PK = @{
                S = "USER#$UserSub"
            }
            SK = @{
                S = "PROFILE"
            }
        }

    $ProfileResponse = Invoke-AwsJson `
        -Arguments @(
            "dynamodb",
            "get-item",
            "--table-name",
            $AccessTableName,
            "--key",
            "file://$ProfileKeyPath",
            "--consistent-read",
            "--profile",
            $AwsProfile,
            "--region",
            $AwsRegion,
            "--output",
            "json"
        ) `
        -FailureMessage (
            "Unable to retrieve the BuzzHub profile."
        )

    if ($null -eq $ProfileResponse.Item) {
        throw "The BuzzHub user profile does not exist."
    }

    $OriginalRole = [string](
        $ProfileResponse.Item.role.S
    )

    $ProfileStatus = [string](
        $ProfileResponse.Item.status.S
    )

    if ($OriginalRole -ne "AssistantManager") {
        throw (
            "Expected the current DynamoDB role to be " +
            "AssistantManager, but found '$OriginalRole'."
        )
    }

    if ($ProfileStatus -ne "ACTIVE") {
        throw "The BuzzHub profile is not active."
    }

    Write-Host ""
    Write-Host "Promotion summary" `
        -ForegroundColor Yellow

    [PSCustomObject]@{
        TargetEmail = $NormalizedEmail
        Team = $TeamId
        CurrentRole = $OriginalRole
        NewRole = "Administrator"
        AWSActor = $ActorArn
    } | Format-List

    $Confirmation = Read-Host (
        "Type PROMOTE to grant Administrator access"
    )

    if ($Confirmation -cne "PROMOTE") {
        Write-Host "Promotion cancelled. No changes were made." `
            -ForegroundColor Yellow
        exit 0
    }

    $Timestamp = [DateTime]::UtcNow.ToString("o")

    Write-Host ""
    Write-Host "Adding Administrator access..." `
        -ForegroundColor Cyan

    Invoke-AwsCommand `
        -Arguments @(
            "cognito-idp",
            "admin-add-user-to-group",
            "--user-pool-id",
            $UserPoolId,
            "--username",
            $NormalizedEmail,
            "--group-name",
            $AdministratorGroup,
            "--profile",
            $AwsProfile,
            "--region",
            $AwsRegion
        ) `
        -FailureMessage (
            "Unable to add the Administrators group."
        )

    $AdministratorAdded = $true

    Write-Host "Updating the BuzzHub profile..." `
        -ForegroundColor Cyan

    $UpdateNamesPath = Join-Path `
        $TemporaryFolder `
        "update-names.json"

    $UpdateValuesPath = Join-Path `
        $TemporaryFolder `
        "update-values.json"

    Write-Utf8Json `
        -Path $UpdateNamesPath `
        -Value @{
            "#role" = "role"
            "#status" = "status"
            "#updatedAt" = "updatedAt"
        }

    Write-Utf8Json `
        -Path $UpdateValuesPath `
        -Value @{
            ":administratorRole" = @{
                S = "Administrator"
            }
            ":activeStatus" = @{
                S = "ACTIVE"
            }
            ":updatedAt" = @{
                S = $Timestamp
            }
        }

    $UpdatedProfileResponse = Invoke-AwsJson `
        -Arguments @(
            "dynamodb",
            "update-item",
            "--table-name",
            $AccessTableName,
            "--key",
            "file://$ProfileKeyPath",
            "--update-expression",
            "SET #role = :administratorRole, #updatedAt = :updatedAt",
            "--condition-expression",
            (
                "attribute_exists(PK) AND " +
                "attribute_exists(SK) AND " +
                "#status = :activeStatus"
            ),
            "--expression-attribute-names",
            "file://$UpdateNamesPath",
            "--expression-attribute-values",
            "file://$UpdateValuesPath",
            "--return-values",
            "ALL_NEW",
            "--profile",
            $AwsProfile,
            "--region",
            $AwsRegion,
            "--output",
            "json"
        ) `
        -FailureMessage (
            "Unable to update the BuzzHub role."
        )

    if (
        $UpdatedProfileResponse.Attributes.role.S -ne
        "Administrator"
    ) {
        throw (
            "The BuzzHub profile did not return the " +
            "Administrator role."
        )
    }

    $ProfileUpdated = $true

    Write-Host "Removing the previous role group..." `
        -ForegroundColor Cyan

    Invoke-AwsCommand `
        -Arguments @(
            "cognito-idp",
            "admin-remove-user-from-group",
            "--user-pool-id",
            $UserPoolId,
            "--username",
            $NormalizedEmail,
            "--group-name",
            $AssistantManagerGroup,
            "--profile",
            $AwsProfile,
            "--region",
            $AwsRegion
        ) `
        -FailureMessage (
            "Unable to remove the AssistantManagers group."
        )

    $AssistantManagerRemoved = $true

    Write-Host "Verifying the final access state..." `
        -ForegroundColor Cyan

    $FinalGroupsResponse = Invoke-AwsJson `
        -Arguments @(
            "cognito-idp",
            "admin-list-groups-for-user",
            "--user-pool-id",
            $UserPoolId,
            "--username",
            $NormalizedEmail,
            "--profile",
            $AwsProfile,
            "--region",
            $AwsRegion,
            "--output",
            "json"
        ) `
        -FailureMessage (
            "Unable to verify the final Cognito groups."
        )

    $FinalGroups = @(
        $FinalGroupsResponse.Groups |
            ForEach-Object {
                $_.GroupName
            }
    )

    if (
        $FinalGroups -notcontains
        $AdministratorGroup
    ) {
        throw (
            "Final verification did not find the " +
            "Administrators group."
        )
    }

    if (
        $FinalGroups -contains
        $AssistantManagerGroup
    ) {
        throw (
            "Final verification still found the " +
            "AssistantManagers group."
        )
    }

    $FinalProfileResponse = Invoke-AwsJson `
        -Arguments @(
            "dynamodb",
            "get-item",
            "--table-name",
            $AccessTableName,
            "--key",
            "file://$ProfileKeyPath",
            "--consistent-read",
            "--profile",
            $AwsProfile,
            "--region",
            $AwsRegion,
            "--output",
            "json"
        ) `
        -FailureMessage (
            "Unable to verify the final BuzzHub profile."
        )

    if (
        $FinalProfileResponse.Item.role.S -ne
        "Administrator"
    ) {
        throw (
            "Final verification did not find the " +
            "Administrator profile role."
        )
    }

    Write-Host "Recording the promotion audit..." `
        -ForegroundColor Cyan

    $AuditEventId = [Guid]::NewGuid().ToString()
    $AuditTimestamp = [DateTime]::UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'+00:00'")

    $AuditExpiry = (
        [DateTimeOffset]::UtcNow.AddDays(365)
    ).ToUnixTimeSeconds().ToString()

    $AuditItemPath = Join-Path `
        $TemporaryFolder `
        "audit-item.json"

    Write-Utf8Json `
        -Path $AuditItemPath `
        -Value @{
            PK = @{
                S = "AUDIT#ADMINISTRATION"
            }
            SK = @{
                S = "EVENT#$AuditTimestamp#$AuditEventId"
            }
            GSI1PK = @{
                S = "AUDIT"
            }
            GSI1SK = @{
                S = "$AuditTimestamp#$AuditEventId"
            }
            entityType = @{
                S = "AUDIT_EVENT"
            }
            eventId = @{
                S = $AuditEventId
            }
            eventType = @{
                S = "ADMIN_PROMOTION"
            }
            status = @{
                S = "SUCCEEDED"
            }
            actorArn = @{
                S = $ActorArn
            }
            targetUserId = @{
                S = $UserSub
            }
            targetEmail = @{
                S = $NormalizedEmail
            }
            teamId = @{
                S = $TeamId
            }
            previousRole = @{
                S = $OriginalRole
            }
            newRole = @{
                S = "Administrator"
            }
            occurredAt = @{
                S = $AuditTimestamp
            }
            expiresAt = @{
                N = $AuditExpiry
            }
        }

    Invoke-AwsCommand `
        -Arguments @(
            "dynamodb",
            "put-item",
            "--table-name",
            $AuditTableName,
            "--item",
            "file://$AuditItemPath",
            "--condition-expression",
            "attribute_not_exists(PK) AND attribute_not_exists(SK)",
            "--profile",
            $AwsProfile,
            "--region",
            $AwsRegion
        ) `
        -FailureMessage (
            "Unable to write the administrator audit event."
        )

    Write-Host ""
    Write-Host (
        "Administrator promotion completed successfully."
    ) -ForegroundColor Green

    [PSCustomObject]@{
        CognitoStatus = $CognitoUser.UserStatus
        EmailVerified = $EmailVerified
        TeamId = $TeamId
        CognitoGroups = $FinalGroups -join ", "
        DynamoRole = $FinalProfileResponse.Item.role.S
        DynamoStatus = $FinalProfileResponse.Item.status.S
        AuditEvent = "ADMIN_PROMOTION"
        AuditRetentionDays = 365
    } | Format-List
}
catch {
    $OriginalError = $_

    Write-Host ""
    Write-Host (
        "Promotion failed. Attempting rollback..."
    ) -ForegroundColor Red

    if ($AssistantManagerRemoved) {
        try {
            Invoke-AwsCommand `
                -Arguments @(
                    "cognito-idp",
                    "admin-add-user-to-group",
                    "--user-pool-id",
                    $UserPoolId,
                    "--username",
                    $NormalizedEmail,
                    "--group-name",
                    $AssistantManagerGroup,
                    "--profile",
                    $AwsProfile,
                    "--region",
                    $AwsRegion
                ) `
                -FailureMessage (
                    "Unable to restore AssistantManagers."
                )
        }
        catch {
            Write-Warning (
                "Could not restore AssistantManagers: " +
                $_.Exception.Message
            )
        }
    }

    if ($ProfileUpdated) {
        try {
            $RollbackValuesPath = Join-Path `
                $TemporaryFolder `
                "rollback-values.json"

            Write-Utf8Json `
                -Path $RollbackValuesPath `
                -Value @{
                    ":originalRole" = @{
                        S = $OriginalRole
                    }
                    ":updatedAt" = @{
                        S = [DateTime]::UtcNow.ToString("o")
                    }
                }

            Invoke-AwsCommand `
                -Arguments @(
                    "dynamodb",
                    "update-item",
                    "--table-name",
                    $AccessTableName,
                    "--key",
                    "file://$ProfileKeyPath",
                    "--update-expression",
                    (
                        "SET #role = :originalRole, " +
                        "#updatedAt = :updatedAt"
                    ),
                    "--expression-attribute-names",
                    "file://$UpdateNamesPath",
                    "--expression-attribute-values",
                    "file://$RollbackValuesPath",
                    "--profile",
                    $AwsProfile,
                    "--region",
                    $AwsRegion
                ) `
                -FailureMessage (
                    "Unable to restore the original role."
                )
        }
        catch {
            Write-Warning (
                "Could not restore the DynamoDB role: " +
                $_.Exception.Message
            )
        }
    }

    if ($AdministratorAdded) {
        try {
            Invoke-AwsCommand `
                -Arguments @(
                    "cognito-idp",
                    "admin-remove-user-from-group",
                    "--user-pool-id",
                    $UserPoolId,
                    "--username",
                    $NormalizedEmail,
                    "--group-name",
                    $AdministratorGroup,
                    "--profile",
                    $AwsProfile,
                    "--region",
                    $AwsRegion
                ) `
                -FailureMessage (
                    "Unable to remove Administrators during rollback."
                )
        }
        catch {
            Write-Warning (
                "Could not remove Administrators: " +
                $_.Exception.Message
            )
        }
    }

    throw $OriginalError
}
finally {
    if (Test-Path -LiteralPath $TemporaryFolder) {
        Remove-Item `
            -LiteralPath $TemporaryFolder `
            -Recurse `
            -Force `
            -ErrorAction SilentlyContinue
    }
}
