# Meta Ads review draft

App: Postflyr (`1401279338528045`)

Status at verification: `ads_read`, `ads_management`, and `leads_retrieval` are in the draft and have not been submitted. The descriptions below are prepared for the reviewer questionnaire. Confirm them against the live experience before submission.

## ads_read

Postflyr lets a workspace member connect a Meta account and view the ad accounts they have access to. The Ads dashboard reads campaign information and performance metrics for the selected account so the member can monitor results in the workspace.

## ads_management

Postflyr uses this permission when an authorized workspace member creates a campaign in a connected Meta ad account or changes its name or status. New campaigns are created paused. The member selects the account, objective and applicable special ad categories before creation.

## leads_retrieval

Postflyr retrieves submissions from lead forms on Pages accessible to the connected account. Authorized workspace members can import and review submissions in Ad Leads, track their status and notes, and optionally enable daily sync. Imported submissions and notes are encrypted in storage. Daily sync requires production cron configuration.

## Demonstration checklist

Use an authorized test account and test leads. Record the actual working flow for each permission. Avoid exposing access tokens or real customer data.

1. Connect Meta Ads from Postflyr and show the selected ad account and campaign metrics.
2. Create a paused campaign with the applicable special ad categories, then show it in Meta Ads Manager.
3. Show an authorized Page and lead form, import a test submission in Ad Leads, and show the resulting record.
4. Supply the required reviewer access and evidence through Meta's approved process. Verify business verification and privacy policy requirements in the dashboard.

Live campaign creation and lead retrieval have not yet been verified with an eligible Meta account. Do not present the checklist as completed evidence.
