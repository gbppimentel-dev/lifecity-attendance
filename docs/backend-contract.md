# Backend contract

The frontend depends on the functions below. This inventory is not a migration; it does not establish database permissions or cover dynamic calls.

The SQL in `supabase/` contains targeted directory-deletion and attendance-Undo updates, not a complete schema. Obtain the deployed schema and migrations before creating a new backend.

`install-service-end-times.sql` updates seven existing service/report functions to honor an explicit end time, retaining the three-hour fallback for services without one. It requires the reviewed function hashes, aborts on an unexpected definition, supports safe reruns, and verifies that ownership, execution grants, security mode and configuration stay unchanged. Reports continue to use their immutable historical `service_end`, rather than the current service row.

## Devotions

`supabase/install-devotions.sql` adds daily devotion tracking to an existing backend. It requires the existing `members`, `app_accounts`, `auth.users`, `auth.uid()` and `lc_has_admin_access()` contracts. It creates no coaches, assignments or completion marks automatically.

- `lc_devotion_overview(p_year, p_month)` returns a scoped roster, selected-month marks and annual totals. Active members see their own progress; Life Coaches also see their currently assigned members; admins and the Owner see the whole roster. Only member names, numbers, status and coaching details are returned, without journal text, QR tokens or private contact information.
- `lc_devotion_manage(p_action, p_member_id, p_coach_id, p_expected_coach)` lets active admins and the Owner designate coaches and assign one coach per member. Reassignments require the expected previous coach. Coaches with assigned members must have their members reassigned before their status can be removed.
- `lc_devotion_save(p_member_id, p_date, p_reading, p_journal, p_expected_revision)` records manual Bible-reading and journal completion marks. Only an active admin/Owner or the currently assigned, linked Life Coach may write. Future dates and stale revisions are rejected. Reading and journal must both be complete for a day to count as complete.

The four new tables have RLS enabled and no direct access for browser roles. Validated functions provide access; `devotion_audit` retains before/after values and the actor. Reassignment preserves existing marks and their original recorder and coach. No entry means **not checked**, rather than a confirmed failure. Statistics use the current roster and elapsed Manila calendar days, including elapsed days without entries; they do not measure journal content or spiritual growth. Members can view their marks but cannot self-certify completion.

| RPC                                | Frontend callers                                                                                                                                                 |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `attendance_catalog_v4`            | [src/components/AttendanceRecords.tsx](../src/components/AttendanceRecords.tsx)                                                                                  |
| `attendance_report_v4`             | [src/components/AttendanceRecords.tsx](../src/components/AttendanceRecords.tsx)                                                                                  |
| `lc_delete_empty_ministry`         | [src/lib/directoryActions.ts](../src/lib/directoryActions.ts) · [one-time installer](../supabase/install-directory-delete-undo.sql)                              |
| `lc_remove_attendance_with_undo`   | [src/lib/attendanceActions.ts](../src/lib/attendanceActions.ts) · [one-time installer](../supabase/install-attendance-delete-undo.sql)                           |
| `lc_restore_attendance`            | [src/lib/attendanceActions.ts](../src/lib/attendanceActions.ts) · [one-time installer](../supabase/install-attendance-delete-undo.sql)                           |
| `lc_cancel_member_request`         | [src/components/MemberLinkRequests.tsx](../src/components/MemberLinkRequests.tsx)                                                                                |
| `lc_cancel_profile_request`        | [src/components/ProfileChanges.tsx](../src/components/ProfileChanges.tsx)                                                                                        |
| `lc_dashboard_snapshot`            | [src/components/Dashboard.tsx](../src/components/Dashboard.tsx)                                                                                                  |
| `lc_export_activity`               | [src/components/ActivityHistory.tsx](../src/components/ActivityHistory.tsx)                                                                                      |
| `lc_export_members_v2`             | [src/components/MemberManager.tsx](../src/components/MemberManager.tsx)                                                                                          |
| `lc_export_services_v2`            | [src/components/ServiceExport.tsx](../src/components/ServiceExport.tsx)                                                                                          |
| `lc_feedback_identity`             | [src/components/FeedbackInbox.tsx](../src/components/FeedbackInbox.tsx)                                                                                          |
| `lc_feedback_page`                 | [src/components/FeedbackInbox.tsx](../src/components/FeedbackInbox.tsx)                                                                                          |
| `lc_feedback_set_status`           | [src/components/FeedbackInbox.tsx](../src/components/FeedbackInbox.tsx)                                                                                          |
| `lc_get_appearance`                | [src/lib/appearance.ts](../src/lib/appearance.ts)                                                                                                                |
| `lc_get_appearance_v2`             | [src/lib/appearance.ts](../src/lib/appearance.ts)                                                                                                                |
| `lc_guest_services`                | [src/components/GuestPreview.tsx](../src/components/GuestPreview.tsx)                                                                                            |
| `lc_import_contacts`               | [src/components/MemberImport.tsx](../src/components/MemberImport.tsx)                                                                                            |
| `lc_import_members`                | [src/components/MemberImport.tsx](../src/components/MemberImport.tsx)                                                                                            |
| `lc_members_page`                  | [src/components/MemberManager.tsx](../src/components/MemberManager.tsx)                                                                                          |
| `lc_my_account`                    | [src/App.tsx](../src/App.tsx)                                                                                                                                    |
| `lc_my_attendance_history`         | [src/components/MemberAttendanceHistory.tsx](../src/components/MemberAttendanceHistory.tsx)                                                                      |
| `lc_my_feedback`                   | [src/components/MyFeedback.tsx](../src/components/MyFeedback.tsx)                                                                                                |
| `lc_my_member_portal`              | [src/components/MemberPortal.tsx](../src/components/MemberPortal.tsx)                                                                                            |
| `lc_my_member_requests`            | [src/components/MemberLinkRequests.tsx](../src/components/MemberLinkRequests.tsx)                                                                                |
| `lc_owner_accounts_page`           | [src/components/AccountsSettings.tsx](../src/components/AccountsSettings.tsx)                                                                                    |
| `lc_owner_activity`                | [src/components/ActivityHistory.tsx](../src/components/ActivityHistory.tsx)                                                                                      |
| `lc_owner_change_access`           | [src/components/AccountsSettings.tsx](../src/components/AccountsSettings.tsx)                                                                                    |
| `lc_owner_member_candidates`       | [src/components/MemberLinkRequests.tsx](../src/components/MemberLinkRequests.tsx), [src/components/AccountsSettings.tsx](../src/components/AccountsSettings.tsx) |
| `lc_owner_member_requests_search`  | [src/components/MemberLinkRequests.tsx](../src/components/MemberLinkRequests.tsx)                                                                                |
| `lc_owner_profile_requests_search` | [src/components/ProfileChanges.tsx](../src/components/ProfileChanges.tsx)                                                                                        |
| `lc_owner_set_member_link`         | [src/components/AccountsSettings.tsx](../src/components/AccountsSettings.tsx)                                                                                    |
| `lc_profile_editor`                | [src/components/ProfileChanges.tsx](../src/components/ProfileChanges.tsx)                                                                                        |
| `lc_read_feedback`                 | [src/components/MyFeedback.tsx](../src/components/MyFeedback.tsx)                                                                                                |
| `lc_request_profile_changes`       | [src/components/ProfileChanges.tsx](../src/components/ProfileChanges.tsx)                                                                                        |
| `lc_review_member_request`         | [src/components/MemberLinkRequests.tsx](../src/components/MemberLinkRequests.tsx)                                                                                |
| `lc_review_profile_request`        | [src/components/ProfileChanges.tsx](../src/components/ProfileChanges.tsx)                                                                                        |
| `lc_save_appearance_v2`            | [src/components/AppearanceSettings.tsx](../src/components/AppearanceSettings.tsx)                                                                                |
| `lc_scanner_member_search`         | [src/components/AttendanceScanner.tsx](../src/components/AttendanceScanner.tsx)                                                                                  |
| `lc_scanner_services`              | [src/App.tsx](../src/App.tsx)                                                                                                                                    |
| `lc_services_page`                 | [src/App.tsx](../src/App.tsx)                                                                                                                                    |
| `lc_submit_feedback`               | [src/components/FeedbackWidget.tsx](../src/components/FeedbackWidget.tsx)                                                                                        |
| `lc_submit_member_request`         | [src/components/MemberLinkRequests.tsx](../src/components/MemberLinkRequests.tsx)                                                                                |
| `lc_update_my_mobile`              | [src/components/ProfileChanges.tsx](../src/components/ProfileChanges.tsx)                                                                                        |

## Direct table access

The frontend also queries or mutates `members`, `events`, `attendance`, `branches`, `ministries`, `member_branches`, and `member_ministries`. These operations require appropriate deployed RLS policies.

## Reproducing a backend

Export and review the deployed schema, functions, triggers, grants, policies, and required configuration. Exclude member data, credentials, and auth secrets from public commits. Track ordered migrations and validate them against a separate empty project before using them for a new installation.
