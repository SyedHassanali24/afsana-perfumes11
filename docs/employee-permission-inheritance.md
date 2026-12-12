# Employee permission inheritance — implementation contract

## Goal

Allow an Owner-authorized administrator to select an employee's individual module/action toggles and supported record scope, while keeping the employee's assigned role as a hard upper bound.

## Data model

Add optional `Staff.permissionGrants: [grantSchema]`.

- `undefined` means legacy behavior: inherit the assigned role's grants unchanged.
- An explicit array means an employee-specific allow-list. An empty array means no module permissions (except immutable Owner behavior, which is never edited through staff management).
- Each entry uses the existing `grantSchema` shape: module, actions and scope. Do not introduce a second scope vocabulary.

## Effective-permission semantics

For non-Owner staff with an explicit `permissionGrants` array, resolve only actions present in both the role grants and the staff allow-list. The staff scope must be no broader than the corresponding role scope. Existing role scopes remain the ceiling.

- Role scope `all` may be narrowed to `assigned`, `createdByMe`, or supported explicit values.
- A staff scope of `all` must not widen a role scope that is narrower than `all`.
- For same-kind value scopes, the staff values must be a subset of role values.
- If a role is later downgraded or its grants/scopes change, any now-uncovered staff entries become ineffective automatically. Never preserve stale access by unioning the old per-user allow-list with the new role.
- Existing temporary overrides remain separate, time-limited, and subject to their current expiry rules. Explicit denies continue to take precedence.

## Write authorization

For create and update:
- Reject assignment of the unrestricted Owner role and all attempts to edit the Owner account.
- Reject self-edit of access.
- Require the existing password re-authentication.
- Require every requested staff grant to be held by the actor and covered by the target's selected role grant, using the same scope-aware rules.
- Validate modules/actions/scopes against the existing catalog and reject duplicate/ambiguous entries.
- A role change must revalidate the submitted employee allow-list against the new role in the same transaction. If the form does not submit a new allow-list, retain only entries still covered by the new role; record the resulting before/after values.
- Keep all changes transactional and append PermissionHistory plus the immutable audit event.

## Read/UI contract

- Return the explicit employee allow-list and whether it is inherited; do not expose another employee's sensitive effective permission map to unauthorized staff.
- Mount the existing PermissionMatrix in StaffFormDrawer. When role changes, refresh the role's grants and clamp the current selection to the new role ceiling.
- Save/reload acceptance must prove that toggles persist and that a later role downgrade removes now-uncovered access.
- The matrix must remain read-only for self and Owner records.

## Required tests and release gates

1. Legacy staff without `permissionGrants` retain role inheritance exactly.
2. Explicit empty allow-list grants no role actions.
3. Explicit subset grants only selected actions.
4. Role scope all -> staff assigned scope narrows records.
5. Staff all cannot widen a restricted role scope; incompatible values/kinds are rejected.
6. Role downgrade/removal makes stale staff entries ineffective immediately.
7. Temporary allows still expire; temporary denies still win.
8. Non-owner actor cannot grant permissions or scopes beyond their own.
9. Self-edit, Owner edit, Owner assignment and missing re-auth are rejected.
10. PermissionHistory and audit records are written atomically.
11. Browser acceptance covers create/edit, toggle save/reload, role change/downgrade, employee login and server-side denied routes.

This contract is documentation only. Do not treat it as implemented until schema, resolver, validation, service, UI, tests and isolated Preview acceptance are all merged and verified.
