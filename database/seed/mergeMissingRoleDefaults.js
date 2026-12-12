// Add only newly introduced module grants that are entirely absent from a system role.
// Existing module grants are preserved verbatim, including intentional restrictions and scopes.
function mergeMissingRoleDefaults(existingGrants = [], defaultGrants = [], allowedModules = []) {
  const allowed = new Set(allowedModules);
  const current = existingGrants.map((grant) =>
    grant && typeof grant.toObject === 'function' ? grant.toObject() : grant
  );
  const presentModules = new Set(current.map((grant) => grant.module));
  const additions = defaultGrants
    .filter((grant) => allowed.has(grant.module) && !presentModules.has(grant.module))
    .map((grant) => ({
      ...grant,
      actions: [...(grant.actions || [])],
      scope: {
        kind: grant.scope?.kind || 'all',
        values: [...(grant.scope?.values || [])],
      },
    }));
  return {
    grants: [...current, ...additions],
    addedModules: additions.map((grant) => grant.module),
  };
}

module.exports = { mergeMissingRoleDefaults };
